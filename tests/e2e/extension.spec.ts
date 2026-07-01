import { expect, test, chromium, type BrowserContext } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let context: BrowserContext;
let server: Server;
let userDataDir: string;
let baseUrl: string;
let extensionId: string;

test.beforeAll(async () => {
  server = createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(
      `<!doctype html><title>测试页面</title><h1>${request.url}</h1>` +
        `<a id="duplicate-link" href="/link-item?utm_source=link" target="_blank">打开重复页</a>`
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("测试服务器未启动");
  }
  baseUrl = `http://127.0.0.1:${address.port}`;

  userDataDir = await mkdtemp(path.join(tmpdir(), "tab-manager-e2e-"));
  const extensionPath = path.resolve(".output/chrome-mv3");
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: false,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      "--no-first-run"
    ]
  });
  await expect
    .poll(() => context.serviceWorkers().length, { timeout: 10_000 })
    .toBeGreaterThan(0);
  extensionId = new URL(context.serviceWorkers()[0]!.url()).host;
});

test.afterAll(async () => {
  await context?.close();
  await new Promise<void>((resolve, reject) =>
    server?.close((error) => (error ? reject(error) : resolve()))
  );
  if (userDataDir) {
    await rm(userDataDir, { recursive: true, force: true });
  }
});

test("focuses the existing page and closes a newly opened tracking variant", async () => {
  const first = await context.newPage();
  await first.goto(`${baseUrl}/item?id=42`);
  await first.bringToFront();

  const duplicate = await context.newPage();
  await duplicate.goto(`${baseUrl}/item?id=42&utm_source=e2e`).catch(() => undefined);

  await expect.poll(() => duplicate.isClosed()).toBe(true);
  await expect(first).toHaveURL(`${baseUrl}/item?id=42`);
  await expect(first.locator("h1")).toContainText("/item?id=42");
});

test("handles a target-blank navigation target before it renders", async () => {
  const existing = await context.newPage();
  await existing.goto(`${baseUrl}/link-item`);
  const source = await context.newPage();
  await source.goto(`${baseUrl}/source`);

  const newPagePromise = context.waitForEvent("page");
  await source.locator("#duplicate-link").click();
  const duplicate = await newPagePromise;

  await expect.poll(() => duplicate.isClosed()).toBe(true);
  await expect(existing).toHaveURL(`${baseUrl}/link-item`);
});

test("renders the popup and settings pages against live extension state", async () => {
  const contentPage = await context.newPage();
  await contentPage.goto(`${baseUrl}/ui-check`);

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByText("自动去重已开启")).toBeVisible();
  await expect(popup.getByRole("heading", { name: "查找标签" })).toBeVisible();
  await expect(popup.getByRole("button", { name: /测试页面.*ui-check/ })).toBeVisible();

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(options.getByRole("heading", { name: "Tab 管家设置" })).toBeVisible();
  await expect(options.getByRole("heading", { name: "匹配规则与限制" })).toBeVisible();
});
