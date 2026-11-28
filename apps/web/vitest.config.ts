/**
 * Vitest config of @vip/web (picked up by the root `projects: ["apps/*"]` and by `npm test -w @vip/web`).
 * Default environment node; component tests opt into jsdom with `// @vitest-environment jsdom-web`
 * (see test/support/jsdom-environment.ts for why it is not the builtin "jsdom").
 */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { pinnedTestEnv } from "../../vitest.pin";

export default defineConfig({
  resolve: {
    alias: {
      "vitest-environment-jsdom-web": fileURLToPath(new URL("./test/support/jsdom-environment.ts", import.meta.url)),
    },
  },
  test: {
    name: "@vip/web",
    include: ["test/**/*.test.{ts,tsx}"],
    environment: "node",
    env: pinnedTestEnv(), // #81: free test env, see vitest.pin.ts
  },
});
