import { browser } from "wxt/browser";
import type { RuntimeRequest, RuntimeResponse } from "~/src/types";

export async function sendCommand<T>(request: RuntimeRequest): Promise<T> {
  const response = (await browser.runtime.sendMessage(request)) as RuntimeResponse<T> | undefined;
  if (!response?.ok) {
    throw new Error(response?.error ?? "插件后台没有返回结果");
  }
  return response.data as T;
}
