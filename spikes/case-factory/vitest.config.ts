/** Vitest config of the case-factory spike (#128): pins the free test environment (root vitest.pin.ts, #81). */
import { defineConfig } from "vitest/config";
import { pinnedTestEnv } from "../../vitest.pin";

export default defineConfig({ test: { env: pinnedTestEnv(), passWithNoTests: true } });
