/**
 * Playwright config for the T-CM5 UI iteration loop (docs/build/T-CM5-frontend.md §7.1).
 * Try-out specs are named *.e2e.ts so vitest (default *.test/*.spec) never picks them up.
 * Run with server (ENGINE=fake) + Vite running: `npm run tryout -w @vip/web`.
 * Outputs (screenshots, traces) go to gitignored folders.
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  outputDir: "../../logs/ui-loop/test-results",
  reporter: [["list"]],
  use: {
    baseURL: process.env.WEB_URL ?? "http://localhost:5173",
    screenshot: "on",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "projector", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 720 } } },
  ],
});
