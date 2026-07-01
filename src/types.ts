export const STORAGE_VERSION = 1 as const;

export interface Settings {
  version: typeof STORAGE_VERSION;
  dedupeEnabled: boolean;
  scope: "all-normal-windows";
  ignoredOrigins: string[];
}

export interface TitleAlias {
  canonicalUrl: string;
  sourceUrl: string;
  origin: string;
  originPattern: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export type TitleAliasMap = Record<string, TitleAlias>;

export interface ManagedTab {
  id: number;
  windowId: number;
  title: string;
  url: string;
  favIconUrl?: string;
  active: boolean;
  pinned: boolean;
  lastAccessed: number;
  canonicalUrl: string | null;
  customTitle?: string;
}

export interface DuplicateGroup {
  canonicalUrl: string;
  tabs: ManagedTab[];
  keeperId: number;
  safeCloseIds: number[];
}

export interface ExtensionSnapshot {
  currentTab?: ManagedTab;
  tabs: ManagedTab[];
  duplicateGroups: DuplicateGroup[];
  aliases: TitleAliasMap;
  settings: Settings;
  grantedOrigins: string[];
}

export type RuntimeRequest =
  | { type: "GET_SNAPSHOT" }
  | { type: "FOCUS_TAB"; tabId: number; windowId: number }
  | { type: "CLEAN_DUPLICATE_GROUP"; canonicalUrl: string }
  | { type: "CLEAN_ALL_DUPLICATES" }
  | { type: "SAVE_ALIAS"; url: string; title: string }
  | { type: "REMOVE_ALIAS"; canonicalUrl: string }
  | { type: "UPDATE_SETTINGS"; patch: Partial<Pick<Settings, "dedupeEnabled">> }
  | { type: "ADD_IGNORED_ORIGIN"; origin: string }
  | { type: "REMOVE_IGNORED_ORIGIN"; origin: string }
  | { type: "REVOKE_ORIGIN"; originPattern: string }
  | { type: "OPEN_OPTIONS" };

export interface RuntimeResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface TitleScriptMessage {
  type: "TITLE_ALIAS_REFRESH";
}
