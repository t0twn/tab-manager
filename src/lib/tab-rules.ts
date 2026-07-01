import type { DuplicateGroup, ManagedTab } from "~/src/types";
import { canonicalizeUrl, isIgnoredUrl } from "./url";

function byRecentAccess(left: ManagedTab, right: ManagedTab): number {
  return right.lastAccessed - left.lastAccessed;
}

export function selectKeeper(tabs: readonly ManagedTab[]): ManagedTab | undefined {
  const pinned = tabs.filter((tab) => tab.pinned).sort(byRecentAccess);
  if (pinned[0]) {
    return pinned[0];
  }

  const active = tabs.filter((tab) => tab.active).sort(byRecentAccess);
  if (active[0]) {
    return active[0];
  }

  return [...tabs].sort(byRecentAccess)[0];
}

export function getSafeCloseIds(tabs: readonly ManagedTab[], keeperId: number): number[] {
  return tabs
    .filter((tab) => tab.id !== keeperId && !tab.pinned)
    .map((tab) => tab.id);
}

export function groupDuplicateTabs(
  tabs: readonly ManagedTab[],
  ignoredOrigins: readonly string[]
): DuplicateGroup[] {
  const groups = new Map<string, ManagedTab[]>();

  for (const tab of tabs) {
    if (isIgnoredUrl(tab.url, ignoredOrigins)) {
      continue;
    }
    const key = tab.canonicalUrl ?? canonicalizeUrl(tab.url);
    if (!key) {
      continue;
    }
    const group = groups.get(key) ?? [];
    group.push(tab);
    groups.set(key, group);
  }

  return [...groups.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([canonicalUrl, group]) => {
      const keeper = selectKeeper(group);
      if (!keeper) {
        throw new Error("重复标签组缺少保留项");
      }
      return {
        canonicalUrl,
        tabs: [...group].sort(byRecentAccess),
        keeperId: keeper.id,
        safeCloseIds: getSafeCloseIds(group, keeper.id)
      };
    })
    .sort((left, right) => right.tabs.length - left.tabs.length);
}

export function matchesTabSearch(tab: ManagedTab, query: string): boolean {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) {
    return true;
  }
  return [tab.customTitle, tab.title, tab.url]
    .filter((value): value is string => Boolean(value))
    .some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
}
