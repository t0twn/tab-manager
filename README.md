# Tab 管家

一个本地运行的 Chrome Manifest V3 插件，用于避免重复打开同一网页、搜索和切换标签、清理既有重复项，并为具体网页设置持久的自定义标题。

## 功能

- 新标签首次访问网页时，在所有普通窗口中检查重复项。
- 发现重复项后先切换到已有标签，再关闭新标签。
- 忽略常见跟踪参数和普通页面锚点，保留业务参数与 SPA 路由。
- 搜索所有窗口中的标签，并手动安全清理重复组。
- 按具体网页保存标题；网站反复修改标题时会自动重新应用。
- 按 Origin 管理去重例外和标题脚本权限。
- 所有配置均保存在 `chrome.storage.local`，无服务器、遥测或云端同步。

## 本地开发

要求 Node.js 20 或更高版本，推荐使用 pnpm。

```bash
pnpm install
pnpm dev
```

生产构建：

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

构建输出位于 `.output/chrome-mv3/`。也可使用 `pnpm zip` 生成用于分发的 ZIP。

## 在 Chrome 中加载

1. 执行 `pnpm build`。
2. 打开 `chrome://extensions`。
3. 开启右上角“开发者模式”。
4. 点击“加载已解压的扩展程序”。
5. 选择本仓库的 `.output/chrome-mv3/` 目录。

修改代码后重新构建，并在扩展管理页点击刷新。

## 权限说明

- `tabs`：读取标签 URL 和标题，以查找重复项和提供搜索。
- `webNavigation`：在主框架导航和新导航目标创建时尽早执行重复检查，减少标签闪烁。
- `storage`：在本地保存设置、标题和短期去重状态。
- `scripting`：在获得站点授权后应用自定义标题。
- HTTP/HTTPS 主机权限是可选权限。只有首次为某个站点保存标题时，Chrome 才会请求对应协议和主机名的访问权限；Chrome 的权限匹配不区分端口。

插件不处理 Chrome 内部页、扩展商店、非 HTTP(S) 页面和无痕窗口。删除某站点最后一个自定义标题时，会自动撤销该站点权限。

## URL 匹配规则

- 删除名称不区分大小写的 `utm_*`、`gclid`、`fbclid`、`msclkid`。
- 删除普通 `#anchor`，保留 `#/`、`#!/`、`#?` 开头的路由。
- 保留路径尾斜杠、其他查询参数、参数顺序和值。
- 例外规则精确到 `scheme://host:port`。

## 测试

```bash
pnpm test
pnpm test:e2e
```

端到端测试会启动带插件的 Chromium 持久上下文，需要先安装 Playwright Chromium：

```bash
pnpm exec playwright install chromium
```

发布前还应手工验证：

- 保存标题时接受、拒绝及稍后撤销站点权限。
- 网页刷新和同源 SPA 导航后的标题恢复行为。
- 跨窗口自动去重及固定标签保护。
- `chrome://` 和 Chrome Web Store 等受保护页面的限制提示。
