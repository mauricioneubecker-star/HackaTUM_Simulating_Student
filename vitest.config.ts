/**
 * Root test config: one vitest project per workspace package.
 * Default runs never call paid APIs. Live tests (real OpenAI/LiveKit) use
 * `describe.skipIf(!process.env.VIP_LIVE)` and run with `npm run test:live`.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: ["packages/*", "apps/*"],
    passWithNoTests: true,
  },
});
