import { browser } from "wxt/browser";
import {
  type ExtensionSnapshot,
  type ManagedTab,
  type RuntimeRequest,
  type RuntimeResponse,
  type TitleAlias,
  type TitleAliasMap,
  type TitleScriptMessage
} from "~/src/types";
import { canonicalizeUrl, getHttpOrigin, isIgnoredUrl, normalizeOrigin, originPatternFromUrl } from "~/src/lib/url";
import { groupDuplicateTabs, selectKeeper } from "~/src/lib/tab-rules";
import {
  acquireDedupeLock,
  clearTabPending,
  getAliases,
  getSettings,
  isTabPending,
  markTabPending,
  releaseDedupeLock,
  removeAlias,
  removeAliasesForPattern,
  setAlias,
  updateSettings
} from "~/src/lib/storage";

const TITLE_SCRIPT_ID = "tab-manager-title-alias";
const TITLE_SCRIPT_FILE = "title-alias.js";
const observedNewTabs = new Set<number>();
const pendingTabWrites = new Map<number, Promise<void>>();
const processingPendingTabs = new Set<number>();
const queuedPendingUrls = new Map<number, string>();

function observeNewTab(tabId: number): void {
  if (observedNewTabs.has(tabId)) {
    return;
  }
  observedNewTabs.add(tabId);
  const write = markTabPending(tabId).finally(() => {
    pendingTabWrites.delete(tabId);
  });
  pendingTabWrites.set(tabId, write);
}

async function hasPendingTab(tabId: number): Promise<boolean> {
  return observedNewTabs.has(tabId) || (await isTabPending(tabId));
}

async function consumePendingTab(tabId: number): Promise<void> {
  await pendingTabWrites.get(tabId);
  observedNewTabs.delete(tabId);
  await clearTabPending(tabId);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toManagedTab(tab: Browser.tabs.Tab, aliases: TitleAliasMap): ManagedTab | null {
  if (tab.id === undefined || !tab.url) {
    return null;
  }
  const canonicalUrl = canonicalizeUrl(tab.url);
  const alias = canonicalUrl ? aliases[canonicalUrl] : undefined;
  return {
    id: tab.id,
    windowId: tab.windowId,
    title: tab.title || tab.url,
    url: tab.url,
    ...(tab.favIconUrl ? { favIconUrl: tab.favIconUrl } : {}),
    active: tab.active,
    pinned: tab.pinned,
    lastAccessed: tab.lastAccessed ?? 0,
    canonicalUrl,
    ...(alias ? { customTitle: alias.title } : {})
  };
}

async function getNormalBrowserTabs(): Promise<Browser.tabs.Tab[]> {
  const windows = await browser.windows.getAll({
    populate: true,
    windowTypes: ["normal"]
  });
  return windows.flatMap((window) => {
    if (window.incognito || window.type !== "normal") {
      return [];
    }
    return window.tabs ?? [];
  });
}

async function getManagedTabs(aliases: TitleAliasMap): Promise<ManagedTab[]> {
  return (await getNormalBrowserTabs())
    .map((tab) => toManagedTab(tab, aliases))
    .filter((tab): tab is ManagedTab => tab !== null);
}

async function buildSnapshot(): Promise<ExtensionSnapshot> {
  const [settings, aliases, permissions, browserTabs] = await Promise.all([
    getSettings(),
    getAliases(),
    browser.permissions.getAll(),
    getNormalBrowserTabs()
  ]);
  const tabs = browserTabs
    .map((tab) => toManagedTab(tab, aliases))
    .filter((tab): tab is ManagedTab => tab !== null);

  let currentTab: ManagedTab | undefined;
  try {
    const [active] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    if (active && !active.incognito) {
      currentTab = toManagedTab(active, aliases) ?? undefined;
    }
  } catch {
    currentTab = tabs.find((tab) => tab.active);
  }

  return {
    ...(currentTab ? { currentTab } : {}),
    tabs,
    duplicateGroups: groupDuplicateTabs(tabs, settings.ignoredOrigins),
    aliases,
    settings,
    grantedOrigins: (permissions.origins ?? [])
      .filter((origin) => origin.startsWith("http://") || origin.startsWith("https://"))
      .sort()
  };
}

async function reconcileTitleScriptRegistration(providedAliases?: TitleAliasMap): Promise<void> {
  const aliases = providedAliases ?? (await getAliases());
  const patterns = [
    ...new Set(
      (
        await Promise.all(
          Object.values(aliases).map(async (alias) =>
            (await browser.permissions.contains({ origins: [alias.originPattern] }))
              ? alias.originPattern
              : null
          )
        )
      ).filter((value): value is string => value !== null)
    )
  ].sort();

  const existing = await browser.scripting.getRegisteredContentScripts({
    ids: [TITLE_SCRIPT_ID]
  });
  if (existing.length > 0) {
    await browser.scripting.unregisterContentScripts({ ids: [TITLE_SCRIPT_ID] });
  }

  if (patterns.length > 0) {
    await browser.scripting.registerContentScripts([
      {
        id: TITLE_SCRIPT_ID,
        matches: patterns,
        js: [TITLE_SCRIPT_FILE],
        runAt: "document_start",
        persistAcrossSessions: true
      }
    ]);
  }
}

async function refreshTitleScripts(origin?: string): Promise<void> {
  const tabs = await getNormalBrowserTabs();
  await Promise.all(
    tabs
      .filter((tab) => tab.id !== undefined && tab.url && (!origin || getHttpOrigin(tab.url) === origin))
      .map(async (tab) => {
        try {
          await browser.tabs.sendMessage(tab.id!, {
            type: "TITLE_ALIAS_REFRESH"
          } satisfies TitleScriptMessage);
        } catch {
          // The script is optional and may not be present on this tab.
        }
      })
  );
}

async function injectTitleScriptForUrl(url: string): Promise<void> {
  const canonicalUrl = canonicalizeUrl(url);
  if (!canonicalUrl) {
    return;
  }
  const tabs = await getNormalBrowserTabs();
  await Promise.all(
    tabs
      .filter(
        (tab) =>
          tab.id !== undefined && tab.url !== undefined && canonicalizeUrl(tab.url) === canonicalUrl
      )
      .map(async (tab) => {
        try {
          await browser.scripting.executeScript({
            target: { tabId: tab.id! },
            files: [TITLE_SCRIPT_FILE as ScriptPublicPath]
          });
        } catch {
          // A tab can disappear or become restricted between query and injection.
        }
      })
  );
}

async function focusTab(tabId: number, windowId: number): Promise<void> {
  await browser.windows.update(windowId, { focused: true });
  await browser.tabs.update(tabId, { active: true });
}

async function processPendingTab(tabId: number, possibleUrl?: string): Promise<void> {
  if (!(await hasPendingTab(tabId))) {
    return;
  }
  if (processingPendingTabs.has(tabId)) {
    if (possibleUrl) {
      queuedPendingUrls.set(tabId, possibleUrl);
    }
    return;
  }
  processingPendingTabs.add(tabId);

  try {
    let tab: Browser.tabs.Tab;
    try {
      tab = await browser.tabs.get(tabId);
    } catch {
      await consumePendingTab(tabId);
      return;
    }

    const url = possibleUrl ?? tab.pendingUrl ?? tab.url;
    const canonicalUrl = url ? canonicalizeUrl(url) : null;
    if (!canonicalUrl) {
      // No usable URL yet — keep pending state so a redirect can re-trigger.
      return;
    }

    if (tab.incognito || tab.pinned) {
      await consumePendingTab(tabId);
      return;
    }

    const window = await browser.windows.get(tab.windowId);
    if (window.type !== "normal" || window.incognito) {
      await consumePendingTab(tabId);
      return;
    }

    const settings = await getSettings();
    if (!settings.dedupeEnabled || isIgnoredUrl(url!, settings.ignoredOrigins)) {
      await consumePendingTab(tabId);
      return;
    }

    if (!(await acquireDedupeLock(canonicalUrl, tabId))) {
      return;
    }

    try {
      const aliases = await getAliases();
      const existingTabs = (await getManagedTabs(aliases)).filter(
        (candidate) =>
          candidate.id !== tabId &&
          candidate.canonicalUrl === canonicalUrl &&
          !isIgnoredUrl(candidate.url, settings.ignoredOrigins)
      );
      const keeper = selectKeeper(existingTabs);
      if (!keeper) {
        // No match yet — keep pending state so a redirect can re-trigger.
        return;
      }

      await focusTab(keeper.id, keeper.windowId);

      const latest = await browser.tabs.get(tabId);
      const latestUrl = latest.pendingUrl ?? latest.url;
      if (!latest.pinned && latestUrl && canonicalizeUrl(latestUrl) === canonicalUrl) {
        await browser.tabs.remove(tabId);
        await consumePendingTab(tabId);
      }
    } catch {
      // Do not close the incoming tab unless focusing and revalidation both succeed.
    } finally {
      await releaseDedupeLock(canonicalUrl, tabId);
    }
  } finally {
    processingPendingTabs.delete(tabId);
    const queuedUrl = queuedPendingUrls.get(tabId);
    if (queuedUrl) {
      queuedPendingUrls.delete(tabId);
      void processPendingTab(tabId, queuedUrl);
    }
  }
}

async function cleanDuplicateGroup(canonicalUrl: string): Promise<number> {
  const snapshot = await buildSnapshot();
  const group = snapshot.duplicateGroups.find((item) => item.canonicalUrl === canonicalUrl);
  if (!group || group.safeCloseIds.length === 0) {
    return 0;
  }
  await browser.tabs.remove(group.safeCloseIds);
  return group.safeCloseIds.length;
}

async function cleanAllDuplicateGroups(): Promise<number> {
  const snapshot = await buildSnapshot();
  const ids = [...new Set(snapshot.duplicateGroups.flatMap((group) => group.safeCloseIds))];
  if (ids.length > 0) {
    await browser.tabs.remove(ids);
  }
  return ids.length;
}

async function saveTitleAlias(url: string, rawTitle: string): Promise<TitleAlias> {
  const title = rawTitle.trim();
  if (!title || title.length > 120) {
    throw new Error("标题长度必须为 1–120 个字符");
  }
  const canonicalUrl = canonicalizeUrl(url);
  const origin = getHttpOrigin(url);
  const originPattern = originPatternFromUrl(url);
  if (!canonicalUrl || !origin || !originPattern) {
    throw new Error("当前页面不支持自定义标题");
  }
  if (!(await browser.permissions.contains({ origins: [originPattern] }))) {
    throw new Error("尚未获得当前站点的访问权限");
  }

  const aliases = await getAliases();
  const now = Date.now();
  const alias: TitleAlias = {
    canonicalUrl,
    sourceUrl: url,
    origin,
    originPattern,
    title,
    createdAt: aliases[canonicalUrl]?.createdAt ?? now,
    updatedAt: now
  };
  const nextAliases = await setAlias(alias);
  await reconcileTitleScriptRegistration(nextAliases);
  await injectTitleScriptForUrl(url);
  return alias;
}

async function deleteTitleAlias(canonicalUrl: string): Promise<void> {
  const aliases = await getAliases();
  const removed = aliases[canonicalUrl];
  if (!removed) {
    return;
  }

  const nextAliases = await removeAlias(canonicalUrl);
  await reconcileTitleScriptRegistration(nextAliases);
  await refreshTitleScripts(removed.origin);

  if (!Object.values(nextAliases).some((alias) => alias.originPattern === removed.originPattern)) {
    await browser.permissions.remove({ origins: [removed.originPattern] });
  }
}

async function revokeOrigin(originPattern: string): Promise<void> {
  if (!originPattern.startsWith("http://") && !originPattern.startsWith("https://")) {
    throw new Error("无效的站点权限");
  }
  const currentAliases = await getAliases();
  const affectedOrigins = [
    ...new Set(
      Object.values(currentAliases)
        .filter((alias) => alias.originPattern === originPattern)
        .map((alias) => alias.origin)
    )
  ];
  const aliases = await removeAliasesForPattern(originPattern);
  await reconcileTitleScriptRegistration(aliases);
  await Promise.all(affectedOrigins.map((origin) => refreshTitleScripts(origin)));
  await browser.permissions.remove({ origins: [originPattern] });
}

async function handleRequest(message: RuntimeRequest): Promise<unknown> {
  switch (message.type) {
    case "GET_SNAPSHOT":
      return buildSnapshot();
    case "FOCUS_TAB":
      await focusTab(message.tabId, message.windowId);
      return true;
    case "CLEAN_DUPLICATE_GROUP":
      return cleanDuplicateGroup(message.canonicalUrl);
    case "CLEAN_ALL_DUPLICATES":
      return cleanAllDuplicateGroups();
    case "SAVE_ALIAS":
      return saveTitleAlias(message.url, message.title);
    case "REMOVE_ALIAS":
      await deleteTitleAlias(message.canonicalUrl);
      return true;
    case "UPDATE_SETTINGS":
      return updateSettings({
        ...(typeof message.patch.dedupeEnabled === "boolean"
          ? { dedupeEnabled: message.patch.dedupeEnabled }
          : {})
      });
    case "ADD_IGNORED_ORIGIN": {
      const origin = normalizeOrigin(message.origin);
      if (!origin) {
        throw new Error("请输入有效的 HTTP 或 HTTPS 站点");
      }
      const settings = await getSettings();
      return updateSettings({
        ignoredOrigins: [...new Set([...settings.ignoredOrigins, origin])].sort()
      });
    }
    case "REMOVE_IGNORED_ORIGIN": {
      const settings = await getSettings();
      return updateSettings({
        ignoredOrigins: settings.ignoredOrigins.filter((origin) => origin !== message.origin)
      });
    }
    case "REVOKE_ORIGIN":
      await revokeOrigin(message.originPattern);
      return true;
    case "OPEN_OPTIONS":
      await browser.runtime.openOptionsPage();
      return true;
  }
}

export default defineBackground(() => {
  browser.tabs.onCreated.addListener((tab) => {
    if (tab.id === undefined || tab.incognito) {
      return;
    }
    observeNewTab(tab.id);
    void processPendingTab(tab.id);
  });

  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url) {
      void browser.tabs
        .sendMessage(tabId, {
          type: "TITLE_ALIAS_REFRESH"
        } satisfies TitleScriptMessage)
        .catch(() => undefined);
    }
    void processPendingTab(tabId, changeInfo.url ?? tab.pendingUrl ?? tab.url);
  });

  browser.webNavigation.onCreatedNavigationTarget.addListener((details) => {
    observeNewTab(details.tabId);
    void processPendingTab(details.tabId, details.url);
  });

  browser.webNavigation.onBeforeNavigate.addListener((details) => {
    if (details.frameId === 0) {
      void processPendingTab(details.tabId, details.url);
    }
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void consumePendingTab(tabId);
    queuedPendingUrls.delete(tabId);
  });

  browser.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
    void (async () => {
      if (await hasPendingTab(removedTabId)) {
        await consumePendingTab(removedTabId);
        observeNewTab(addedTabId);
        await processPendingTab(addedTabId);
      }
    })();
  });

  browser.permissions.onRemoved.addListener(() => {
    void reconcileTitleScriptRegistration();
  });

  browser.runtime.onInstalled.addListener(() => {
    void updateSettings({});
    void reconcileTitleScriptRegistration();
  });

  browser.runtime.onStartup.addListener(() => {
    void reconcileTitleScriptRegistration();
  });

  browser.runtime.onMessage.addListener((rawMessage: unknown) => {
    const message = rawMessage as RuntimeRequest;
    if (!message || typeof message !== "object" || typeof message.type !== "string") {
      return undefined;
    }
    return handleRequest(message)
      .then(
        (data): RuntimeResponse => ({ ok: true, data }),
        (error): RuntimeResponse => ({ ok: false, error: errorMessage(error) })
      );
  });

  void reconcileTitleScriptRegistration();
});
