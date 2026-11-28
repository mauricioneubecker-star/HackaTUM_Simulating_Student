/**
 * Playwright config for the T-CM5 UI iteration loop (docs/build/T-CM5-frontend.md §7.1).
 * Try-out specs are named *.e2e.ts so vitest (default *.test/*.spec) never picks them up.
 * `npm run tryout -w @vip/web` starts what is not running yet: the server (ENGINE=fake,
 * ALLOW_DEBUG=true) and Vite. With TRYOUT_MOCK_API=1 the spec answers /api/health and /api/cases
 * itself and only Vite is started.
 * Outputs (screenshots, traces) go to gitignored folders.
 */
import { defineConfig, devices } from "@playwright/test";

const mockApi = process.env.TRYOUT_MOCK_API === "1";
const webUrl = process.env.WEB_URL ?? "http://localhost:5173";

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  outputDir: "../../logs/ui-loop/test-results",
  reporter: [["list"]],
  use: {
    baseURL: webUrl,
    screenshot: "on",
    trace: "retain-on-failure",
  },
  webServer: [
    ...(mockApi
      ? []
      : [
          {
            name: "server",
            command: "npm run dev -w @vip/server",
            cwd: "../..",
            env: { ...process.env, ENGINE: "fake", SPEAKER: "template", LLM_MODE: "replay", DIRECTOR: "rules", OPENAI_API_KEY: "", ALLOW_DEBUG: "true" } as Record<string, string>,
            url: "http://localhost:8787/api/health",
            reuseExistingServer: true,
            timeout: 30_000,
          },
        ]),
    {
      name: "web",
      command: "npm run dev",
      url: webUrl,
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "projector", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 720 } } },
  ],
});
