// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { TitleAliasController } from "../../src/lib/title-controller";

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("TitleAliasController", () => {
  let controller: TitleAliasController | undefined;

  afterEach(() => {
    controller?.destroy();
    controller = undefined;
    document.title = "";
    window.history.replaceState({}, "", "/");
  });

  it("applies an alias and restores the latest native title", async () => {
    document.title = "Inbox";
    const aliases = new Map([[window.location.href, "工作邮箱"]]);
    controller = new TitleAliasController(async (url) => aliases.get(url));
    controller.start();
    await settle();
    expect(document.title).toBe("工作邮箱");

    document.title = "Inbox (2)";
    await settle();
    expect(document.title).toBe("工作邮箱");

    aliases.clear();
    await controller.refresh();
    expect(document.title).toBe("Inbox (2)");
  });

  it("changes aliases on same-origin SPA navigation", async () => {
    window.history.replaceState({}, "", "/one");
    document.title = "Page one";
    const aliases = new Map<string, string>([
      [window.location.href, "项目一"],
      [new URL("/two", window.location.href).href, "项目二"]
    ]);
    controller = new TitleAliasController(async (url) => aliases.get(url));
    controller.start();
    await settle();
    expect(document.title).toBe("项目一");

    document.title = "Page two";
    window.history.pushState({}, "", "/two");
    await controller.refresh();
    expect(document.title).toBe("项目二");
  });

  it("ignores a stale asynchronous lookup", async () => {
    const resolvers: Array<(value: string | undefined) => void> = [];
    controller = new TitleAliasController(
      (url) =>
        new Promise((resolve) => {
          void url;
          resolvers.push(resolve);
        })
    );
    controller.start();
    window.history.pushState({}, "", "/new");
    const secondRefresh = controller.refresh();
    resolvers[1]?.("新页面");
    await secondRefresh;
    resolvers[0]?.("旧页面");
    await settle();
    expect(document.title).toBe("新页面");
  });
});
