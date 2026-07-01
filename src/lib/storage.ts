import { browser } from "wxt/browser";
import {
  STORAGE_VERSION,
  type Settings,
  type TitleAlias,
  type TitleAliasMap
} from "~/src/types";

export const SETTINGS_KEY = "settingsV1";
export const ALIASES_KEY = "titleAliasesV1";
const PENDING_PREFIX = "pendingTab:";
const LOCK_PREFIX = "dedupeLock:";

export const DEFAULT_SETTINGS: Settings = {
  version: STORAGE_VERSION,
  dedupeEnabled: true,
  scope: "all-normal-windows",
  ignoredOrigins: []
};

export async function getSettings(): Promise<Settings> {
  const stored = (await browser.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] as
    | Partial<Settings>
    | undefined;
  if (!stored || stored.version !== STORAGE_VERSION) {
    return DEFAULT_SETTINGS;
  }
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    ignoredOrigins: Array.isArray(stored.ignoredOrigins)
      ? [...new Set(stored.ignoredOrigins.filter((value): value is string => typeof value === "string"))]
      : []
  };
}

export async function updateSettings(
  patch: Partial<Pick<Settings, "dedupeEnabled" | "ignoredOrigins">>
): Promise<Settings> {
  const current = await getSettings();
  const next: Settings = {
    ...current,
    ...patch,
    version: STORAGE_VERSION,
    scope: "all-normal-windows"
  };
  await browser.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function getAliases(): Promise<TitleAliasMap> {
  const value = (await browser.storage.local.get(ALIASES_KEY))[ALIASES_KEY];
  return value && typeof value === "object" ? (value as TitleAliasMap) : {};
}

export async function setAlias(alias: TitleAlias): Promise<TitleAliasMap> {
  const aliases = await getAliases();
  aliases[alias.canonicalUrl] = alias;
  await browser.storage.local.set({ [ALIASES_KEY]: aliases });
  return aliases;
}

export async function removeAlias(canonicalUrl: string): Promise<TitleAliasMap> {
  const aliases = await getAliases();
  delete aliases[canonicalUrl];
  await browser.storage.local.set({ [ALIASES_KEY]: aliases });
  return aliases;
}

export async function removeAliasesForPattern(originPattern: string): Promise<TitleAliasMap> {
  const aliases = await getAliases();
  for (const [key, alias] of Object.entries(aliases)) {
    if (alias.originPattern === originPattern) {
      delete aliases[key];
    }
  }
  await browser.storage.local.set({ [ALIASES_KEY]: aliases });
  return aliases;
}

function pendingKey(tabId: number): string {
  return `${PENDING_PREFIX}${tabId}`;
}

export async function markTabPending(tabId: number): Promise<void> {
  await browser.storage.session.set({ [pendingKey(tabId)]: Date.now() });
}

export async function isTabPending(tabId: number): Promise<boolean> {
  return Boolean((await browser.storage.session.get(pendingKey(tabId)))[pendingKey(tabId)]);
}

export async function clearTabPending(tabId: number): Promise<void> {
  await browser.storage.session.remove(pendingKey(tabId));
}

function lockKey(canonicalUrl: string): string {
  return `${LOCK_PREFIX}${canonicalUrl}`;
}

export async function acquireDedupeLock(canonicalUrl: string, ownerTabId: number): Promise<boolean> {
  const key = lockKey(canonicalUrl);
  const now = Date.now();
  const current = (await browser.storage.session.get(key))[key] as
    | { ownerTabId: number; createdAt: number }
    | undefined;

  if (current && now - current.createdAt < 10_000 && current.ownerTabId !== ownerTabId) {
    return false;
  }

  await browser.storage.session.set({ [key]: { ownerTabId, createdAt: now } });
  const verified = (await browser.storage.session.get(key))[key] as
    | { ownerTabId: number }
    | undefined;
  return verified?.ownerTabId === ownerTabId;
}

export async function releaseDedupeLock(
  canonicalUrl: string,
  ownerTabId: number
): Promise<void> {
  const key = lockKey(canonicalUrl);
  const current = (await browser.storage.session.get(key))[key] as
    | { ownerTabId: number }
    | undefined;
  if (current?.ownerTabId === ownerTabId) {
    await browser.storage.session.remove(key);
  }
}
