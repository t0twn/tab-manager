import { useCallback, useEffect, useMemo, useState } from "react";
import { browser } from "wxt/browser";
import { sendCommand } from "~/src/lib/messaging";
import { matchesTabSearch } from "~/src/lib/tab-rules";
import { originPatternFromUrl } from "~/src/lib/url";
import type { ExtensionSnapshot, ManagedTab, Settings, TitleAlias } from "~/src/types";

function compactUrl(input: string): string {
  try {
    const url = new URL(input);
    return `${url.hostname}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    return input;
  }
}

function TabFavicon({ tab }: { tab: ManagedTab }) {
  if (!tab.favIconUrl) {
    return <span className="favicon fallback" aria-hidden="true" />;
  }
  return (
    <img
      className="favicon"
      src={tab.favIconUrl}
      alt=""
      referrerPolicy="no-referrer"
      onError={(event) => {
        event.currentTarget.style.visibility = "hidden";
      }}
    />
  );
}

export default function App() {
  const [snapshot, setSnapshot] = useState<ExtensionSnapshot>();
  const [query, setQuery] = useState("");
  const [aliasDraftState, setAliasDraftState] = useState({ key: "", value: "" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string }>();

  const load = useCallback(async () => {
    try {
      const next = await sendCommand<ExtensionSnapshot>({ type: "GET_SNAPSHOT" });
      setSnapshot(next);
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : String(error)
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    void sendCommand<ExtensionSnapshot>({ type: "GET_SNAPSHOT" }).then(
      (next) => {
        if (active) {
          setSnapshot(next);
        }
      },
      (error: unknown) => {
        if (active) {
          setNotice({
            kind: "error",
            text: error instanceof Error ? error.message : String(error)
          });
        }
      }
    );
    return () => {
      active = false;
    };
  }, []);

  const currentAliasKey = snapshot?.currentTab?.canonicalUrl ?? "";
  const aliasDraft =
    aliasDraftState.key === currentAliasKey
      ? aliasDraftState.value
      : (snapshot?.currentTab?.customTitle ?? "");

  const filteredTabs = useMemo(
    () =>
      (snapshot?.tabs ?? [])
        .filter((tab) => matchesTabSearch(tab, query))
        .sort((left, right) => {
          if (left.active !== right.active) {
            return left.active ? -1 : 1;
          }
          return right.lastAccessed - left.lastAccessed;
        })
        .slice(0, 40),
    [query, snapshot?.tabs]
  );

  async function run(action: () => Promise<void>, success?: string): Promise<void> {
    setBusy(true);
    setNotice(undefined);
    try {
      await action();
      if (success) {
        setNotice({ kind: "success", text: success });
      }
      await load();
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setBusy(false);
    }
  }

  async function saveAlias(): Promise<void> {
    const currentTab = snapshot?.currentTab;
    if (!currentTab?.canonicalUrl) {
      setNotice({ kind: "error", text: "当前页面不支持自定义标题" });
      return;
    }
    const title = aliasDraft.trim();
    if (!title) {
      if (currentTab.customTitle) {
        await run(
          async () => {
            await sendCommand({ type: "REMOVE_ALIAS", canonicalUrl: currentTab.canonicalUrl! });
          },
          "已恢复网页原始标题"
        );
      }
      return;
    }

    const originPattern = originPatternFromUrl(currentTab.url);
    if (!originPattern) {
      setNotice({ kind: "error", text: "当前页面不支持自定义标题" });
      return;
    }

    setBusy(true);
    setNotice(undefined);
    try {
      const granted = await browser.permissions.request({ origins: [originPattern] });
      if (!granted) {
        throw new Error("未获得站点权限，标题未保存");
      }
      await sendCommand<TitleAlias>({
        type: "SAVE_ALIAS",
        url: currentTab.url,
        title
      });
      setNotice({ kind: "success", text: "标题已保存，刷新后仍会生效" });
      await load();
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setBusy(false);
    }
  }

  async function toggleDedupe(): Promise<void> {
    if (!snapshot) {
      return;
    }
    await run(async () => {
      await sendCommand<Settings>({
        type: "UPDATE_SETTINGS",
        patch: { dedupeEnabled: !snapshot.settings.dedupeEnabled }
      });
    });
  }

  async function focus(tab: ManagedTab): Promise<void> {
    try {
      await sendCommand({ type: "FOCUS_TAB", tabId: tab.id, windowId: tab.windowId });
      window.close();
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : String(error)
      });
    }
  }

  if (!snapshot) {
    return <main className="popup-shell loading">正在读取标签页…</main>;
  }

  const current = snapshot.currentTab;
  const duplicateCount = snapshot.duplicateGroups.reduce(
    (total, group) => total + group.safeCloseIds.length,
    0
  );

  return (
    <main className="popup-shell">
      <header className="topbar">
        <div className="brand">
          <img src="/icon-32.png" alt="" />
          <div>
            <strong>Tab 管家</strong>
            <span>{snapshot.settings.dedupeEnabled ? "自动去重已开启" : "自动去重已暂停"}</span>
          </div>
        </div>
        <button
          className="switch"
          role="switch"
          aria-label="自动去重"
          aria-checked={snapshot.settings.dedupeEnabled}
          disabled={busy}
          onClick={() => void toggleDedupe()}
        />
      </header>

      {notice && (
        <div className={`notice ${notice.kind}`} role="status">
          {notice.text}
        </div>
      )}

      <section className="card current-card">
        <div className="section-heading">
          <div>
            <h2>当前网页标题</h2>
            <p>{current ? compactUrl(current.url) : "没有可用的网页标签"}</p>
          </div>
          {current?.customTitle && <span className="tag">已命名</span>}
        </div>
        {current?.canonicalUrl ? (
          <div className="alias-form">
            <input
              className="input"
              value={aliasDraft}
              maxLength={120}
              aria-label="自定义网页标题"
              placeholder={current.title || "输入自定义标题"}
              onChange={(event) =>
                setAliasDraftState({ key: currentAliasKey, value: event.target.value })
              }
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  void saveAlias();
                }
              }}
            />
            <button
              className="button"
              disabled={busy || (!aliasDraft.trim() && !current.customTitle)}
              onClick={() => void saveAlias()}
            >
              {aliasDraft.trim() ? "保存" : "恢复"}
            </button>
          </div>
        ) : (
          <p className="unsupported">Chrome 内部页、扩展商店及非 HTTP 网页不能修改标题。</p>
        )}
      </section>

      <section className="card">
        <div className="section-heading inline">
          <div>
            <h2>重复标签</h2>
            <p>
              {snapshot.duplicateGroups.length
                ? `${snapshot.duplicateGroups.length} 组，可安全关闭 ${duplicateCount} 个`
                : "当前没有重复网页"}
            </p>
          </div>
          {duplicateCount > 0 && (
            <button
              className="text-button danger-text"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`确认关闭 ${duplicateCount} 个非固定重复标签？`)) {
                  void run(
                    async () => {
                      await sendCommand<number>({ type: "CLEAN_ALL_DUPLICATES" });
                    },
                    "重复标签已清理"
                  );
                }
              }}
            >
              全部清理
            </button>
          )}
        </div>
        {snapshot.duplicateGroups.slice(0, 3).map((group) => (
          <div className="duplicate-row" key={group.canonicalUrl}>
            <div>
              <strong>{compactUrl(group.canonicalUrl)}</strong>
              <span>
                {group.tabs.length} 个标签
                {group.tabs.filter((tab) => tab.pinned).length > 1 ? " · 多个固定标签会保留" : ""}
              </span>
            </div>
            <button
              className="button secondary compact"
              disabled={busy || group.safeCloseIds.length === 0}
              onClick={() =>
                void run(
                  async () => {
                    await sendCommand<number>({
                      type: "CLEAN_DUPLICATE_GROUP",
                      canonicalUrl: group.canonicalUrl
                    });
                  },
                  "该组已清理"
                )
              }
            >
              清理 {group.safeCloseIds.length}
            </button>
          </div>
        ))}
      </section>

      <section className="tabs-section">
        <div className="section-heading">
          <div>
            <h2>查找标签</h2>
            <p>搜索所有普通窗口中的标题和网址</p>
          </div>
        </div>
        <input
          className="input search"
          type="search"
          value={query}
          autoFocus={false}
          placeholder="搜索标题或网址…"
          aria-label="搜索标签"
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="tab-list">
          {filteredTabs.map((tab) => (
            <button className="tab-row" key={tab.id} onClick={() => void focus(tab)}>
              <TabFavicon tab={tab} />
              <span className="tab-copy">
                <strong>{tab.customTitle || tab.title}</strong>
                <small>
                  {tab.pinned ? "固定 · " : ""}
                  窗口 {tab.windowId} · {compactUrl(tab.url)}
                </small>
              </span>
              {tab.active && <span className="active-dot" title="当前活动标签" />}
            </button>
          ))}
          {filteredTabs.length === 0 && <p className="empty">没有匹配的标签</p>}
        </div>
      </section>

      <footer>
        <span>{snapshot.tabs.length} 个标签</span>
        <button
          className="text-button"
          onClick={() => void sendCommand({ type: "OPEN_OPTIONS" }).then(() => window.close())}
        >
          设置与站点规则
        </button>
      </footer>
    </main>
  );
}
