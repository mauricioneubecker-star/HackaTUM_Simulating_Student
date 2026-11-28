/**
 * Root test config: one vitest project per workspace package.
 * Default runs never call paid APIs. Live tests (real OpenAI/LiveKit) use
 * `describe.skipIf(!process.env.VIP_LIVE)` and run with `npm run test:live`.
 */
import { defineConfig } from "vitest/config";
import { pinnedTestEnv } from "./vitest.pin";

export default defineConfig({
  test: {
    projects: [
      "packages/*",
      "apps/*",
      // Case-factory spike (#128): spikes/case-factory has its own vitest.config.ts.
      "spikes/*",
      // Root scripts (preinstall guard etc., T-CM6): plain .mjs tests next to the script.
      { test: { name: "scripts", include: ["scripts/**/*.test.mjs", "scripts/**/*.test.ts"], env: pinnedTestEnv() } },
    ],
    passWithNoTests: true,
  },
});
