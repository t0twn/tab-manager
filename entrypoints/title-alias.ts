import { browser } from "wxt/browser";
import { canonicalizeUrl } from "~/src/lib/url";
import { ALIASES_KEY, getAliases } from "~/src/lib/storage";
import { TitleAliasController } from "~/src/lib/title-controller";
import type { TitleScriptMessage } from "~/src/types";

interface InstalledTitleScript {
  version: number;
  refresh(): void;
  destroy(): void;
}

const GLOBAL_KEY = "__TAB_MANAGER_TITLE_SCRIPT__";

export default defineUnlistedScript(() => {
  const scope = globalThis as typeof globalThis & {
    [GLOBAL_KEY]?: InstalledTitleScript;
  };
  const existing = scope[GLOBAL_KEY];
  if (existing?.version === 1) {
    existing.refresh();
    return;
  }
  existing?.destroy();

  const controller = new TitleAliasController(async (url) => {
    const canonicalUrl = canonicalizeUrl(url);
    if (!canonicalUrl) {
      return undefined;
    }
    return (await getAliases())[canonicalUrl]?.title;
  });

  const storageListener = (
    changes: Record<string, Browser.storage.StorageChange>,
    areaName: string
  ): void => {
    if (areaName === "local" && changes[ALIASES_KEY]) {
      void controller.refresh();
    }
  };
  const messageListener = (message: unknown): void => {
    if ((message as TitleScriptMessage | undefined)?.type === "TITLE_ALIAS_REFRESH") {
      void controller.refresh();
    }
  };

  browser.storage.onChanged.addListener(storageListener);
  browser.runtime.onMessage.addListener(messageListener);
  controller.start();

  scope[GLOBAL_KEY] = {
    version: 1,
    refresh: () => {
      void controller.refresh();
    },
    destroy: () => {
      browser.storage.onChanged.removeListener(storageListener);
      browser.runtime.onMessage.removeListener(messageListener);
      controller.destroy();
      delete scope[GLOBAL_KEY];
    }
  };
});
