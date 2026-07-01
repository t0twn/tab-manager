import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  },
  test: {
    coverage: {
      include: ["src/**/*.ts"]
    },
    include: ["tests/unit/**/*.test.{ts,tsx}"]
  }
});
