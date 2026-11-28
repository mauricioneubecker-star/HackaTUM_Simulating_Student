/** Vitest config for the case-factory spike (run: `npx vitest run --root spikes/case-factory`). */
import { defineConfig } from "vitest/config";

export default defineConfig({ test: { name: "case-factory-spike", include: ["src/**/*.test.ts"] } });
