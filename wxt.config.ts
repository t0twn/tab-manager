import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Tab 管家",
    short_name: "Tab 管家",
    description: "自动避免重复网页，搜索和整理标签，并为常用网页设置自定义标题。",
    version: "0.1.0",
    minimum_chrome_version: "102",
    permissions: ["tabs", "storage", "scripting", "webNavigation"],
    optional_host_permissions: ["http://*/*", "https://*/*"],
    icons: {
      16: "icon-16.png",
      32: "icon-32.png",
      48: "icon-48.png",
      128: "icon-128.png"
    },
    action: {
      default_icon: {
        16: "icon-16.png",
        32: "icon-32.png"
      }
    }
  }
});
