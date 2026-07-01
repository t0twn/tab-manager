import { useCallback, useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { sendCommand } from "~/src/lib/messaging";
import type { ExtensionSnapshot, Settings } from "~/src/types";

export default function App() {
  const [snapshot, setSnapshot] = useState<ExtensionSnapshot>();
  const [originDraft, setOriginDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setSnapshot(await sendCommand<ExtensionSnapshot>({ type: "GET_SNAPSHOT" }));
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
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
      (reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      }
    );
    return () => {
      active = false;
    };
  }, []);

  async function run(action: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  if (!snapshot) {
    return <main className="settings-shell loading">正在读取设置…</main>;
  }

  const aliases = Object.values(snapshot.aliases).sort((left, right) =>
    left.origin.localeCompare(right.origin)
  );

  return (
    <main className="settings-shell">
      <header className="settings-header">
        <div className="brand">
          <img src="/icon-48.png" alt="" />
          <div>
            <h1>Tab 管家设置</h1>
            <p>本地管理去重规则、网页标题和站点权限</p>
          </div>
        </div>
        <span className="version">v{browser.runtime.getManifest().version}</span>
      </header>

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      <section className="panel">
        <div className="setting-row">
          <div>
            <h2>自动避免重复网页</h2>
            <p>只检查新创建标签的首次网页导航，范围包括所有普通窗口。</p>
          </div>
          <button
            className="switch"
            role="switch"
            aria-label="自动避免重复网页"
            aria-checked={snapshot.settings.dedupeEnabled}
            disabled={busy}
            onClick={() =>
              void run(() =>
                sendCommand<Settings>({
                  type: "UPDATE_SETTINGS",
                  patch: { dedupeEnabled: !snapshot.settings.dedupeEnabled }
                })
              )
            }
          />
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>不参与去重的站点</h2>
            <p>规则精确到协议、域名和端口，不会自动包含子域名。</p>
          </div>
        </div>
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!originDraft.trim()) {
              return;
            }
            void run(async () => {
              await sendCommand({
                type: "ADD_IGNORED_ORIGIN",
                origin: originDraft
              });
              setOriginDraft("");
            });
          }}
        >
          <input
            className="input"
            value={originDraft}
            placeholder="例如：https://mail.example.com"
            aria-label="不参与去重的站点"
            onChange={(event) => setOriginDraft(event.target.value)}
          />
          <button className="button" disabled={busy || !originDraft.trim()}>
            添加站点
          </button>
        </form>
        <div className="item-list">
          {snapshot.settings.ignoredOrigins.map((origin) => (
            <div className="list-row" key={origin}>
              <code>{origin}</code>
              <button
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  void run(() => sendCommand({ type: "REMOVE_IGNORED_ORIGIN", origin }))
                }
              >
                移除
              </button>
            </div>
          ))}
          {snapshot.settings.ignoredOrigins.length === 0 && (
            <p className="empty">尚未添加例外站点</p>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>自定义网页标题</h2>
            <p>标题按规范化后的完整网址保存，数据只存放在当前浏览器。</p>
          </div>
          <span className="count">{aliases.length} 条</span>
        </div>
        <div className="item-list">
          {aliases.map((alias) => (
            <div className="list-row alias-row" key={alias.canonicalUrl}>
              <div>
                <strong>{alias.title}</strong>
                <a href={alias.sourceUrl} target="_blank" rel="noreferrer">
                  {alias.canonicalUrl}
                </a>
                {!snapshot.grantedOrigins.includes(alias.originPattern) && (
                  <span className="permission-warning">站点权限已被外部撤销</span>
                )}
              </div>
              <button
                className="button danger"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`删除“${alias.title}”并恢复网页原标题？`)) {
                    void run(() =>
                      sendCommand({
                        type: "REMOVE_ALIAS",
                        canonicalUrl: alias.canonicalUrl
                      })
                    );
                  }
                }}
              >
                删除
              </button>
            </div>
          ))}
          {aliases.length === 0 && <p className="empty">尚未设置自定义标题</p>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>已授权站点</h2>
            <p>只有这些站点允许插件注入标题脚本；撤销会同时删除该站点标题。</p>
          </div>
        </div>
        <div className="item-list">
          {snapshot.grantedOrigins.map((originPattern) => (
            <div className="list-row" key={originPattern}>
              <code>{originPattern}</code>
              <button
                className="button danger"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`撤销 ${originPattern} 的访问权限？`)) {
                    void run(() =>
                      sendCommand({
                        type: "REVOKE_ORIGIN",
                        originPattern
                      })
                    );
                  }
                }}
              >
                撤销权限
              </button>
            </div>
          ))}
          {snapshot.grantedOrigins.length === 0 && <p className="empty">没有额外站点权限</p>}
        </div>
      </section>

      <section className="panel explanation">
        <h2>匹配规则与限制</h2>
        <ul>
          <li>自动删除 utm_*、gclid、fbclid、msclkid 等跟踪参数。</li>
          <li>忽略普通页面锚点，保留 #/、#!/、#? 开头的单页应用路由。</li>
          <li>保留业务参数、参数顺序和路径尾斜杠，降低误判风险。</li>
          <li>固定标签不会自动关闭；Chrome 内部页、扩展商店和无痕窗口不处理。</li>
        </ul>
      </section>
    </main>
  );
}
