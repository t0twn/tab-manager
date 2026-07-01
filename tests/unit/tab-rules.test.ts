import { describe, expect, it } from "vitest";
import type { ManagedTab } from "../../src/types";
import {
  getSafeCloseIds,
  groupDuplicateTabs,
  matchesTabSearch,
  selectKeeper
} from "../../src/lib/tab-rules";
import { canonicalizeUrl } from "../../src/lib/url";

function tab(overrides: Partial<ManagedTab> & Pick<ManagedTab, "id" | "url">): ManagedTab {
  return {
    id: overrides.id,
    windowId: overrides.windowId ?? 1,
    title: overrides.title ?? `Tab ${overrides.id}`,
    url: overrides.url,
    active: overrides.active ?? false,
    pinned: overrides.pinned ?? false,
    lastAccessed: overrides.lastAccessed ?? 0,
    canonicalUrl: overrides.canonicalUrl ?? canonicalizeUrl(overrides.url),
    ...(overrides.favIconUrl ? { favIconUrl: overrides.favIconUrl } : {}),
    ...(overrides.customTitle ? { customTitle: overrides.customTitle } : {})
  };
}

describe("selectKeeper", () => {
  it("prioritizes pinned, then active, then most recently accessed", () => {
    const tabs = [
      tab({ id: 1, url: "https://example.com", active: true, lastAccessed: 30 }),
      tab({ id: 2, url: "https://example.com", pinned: true, lastAccessed: 10 }),
      tab({ id: 3, url: "https://example.com", lastAccessed: 50 })
    ];
    expect(selectKeeper(tabs)?.id).toBe(2);
    expect(selectKeeper(tabs.filter((item) => !item.pinned))?.id).toBe(1);
    expect(selectKeeper(tabs.map((item) => ({ ...item, pinned: false, active: false })))?.id).toBe(3);
  });

  it("never marks another pinned duplicate as safe to close", () => {
    const tabs = [
      tab({ id: 1, url: "https://example.com", pinned: true }),
      tab({ id: 2, url: "https://example.com", pinned: true }),
      tab({ id: 3, url: "https://example.com" })
    ];
    expect(getSafeCloseIds(tabs, 1)).toEqual([3]);
  });
});

describe("groupDuplicateTabs", () => {
  it("groups tracking variants across windows", () => {
    const groups = groupDuplicateTabs(
      [
        tab({ id: 1, windowId: 1, url: "https://example.com/item?id=1" }),
        tab({
          id: 2,
          windowId: 2,
          url: "https://example.com/item?id=1&utm_source=test",
          active: true
        })
      ],
      []
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]?.keeperId).toBe(2);
    expect(groups[0]?.safeCloseIds).toEqual([1]);
  });

  it("does not group excluded origins or distinct business parameters", () => {
    const tabs = [
      tab({ id: 1, url: "https://example.com/item?id=1" }),
      tab({ id: 2, url: "https://example.com/item?id=2" })
    ];
    expect(groupDuplicateTabs(tabs, [])).toEqual([]);
    expect(
      groupDuplicateTabs(
        [...tabs, tab({ id: 3, url: "https://example.com/item?id=1&utm_source=x" })],
        ["https://example.com"]
      )
    ).toEqual([]);
  });
});

describe("matchesTabSearch", () => {
  it("matches custom title, page title, and URL case-insensitively", () => {
    const item = tab({
      id: 1,
      url: "https://example.com/inbox",
      title: "Mail",
      customTitle: "工作邮箱"
    });
    expect(matchesTabSearch(item, "工作")).toBe(true);
    expect(matchesTabSearch(item, "MAIL")).toBe(true);
    expect(matchesTabSearch(item, "inbox")).toBe(true);
    expect(matchesTabSearch(item, "calendar")).toBe(false);
  });
});
