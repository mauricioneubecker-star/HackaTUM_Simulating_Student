/** Vitest config of the case-factory spike (#128): free, offline test environment (root vitest.pin.ts). */
import { defineConfig } from "vitest/config";
import { pinnedTestEnv } from "../../vitest.pin";

export default defineConfig({ test: { name: "case-factory", env: pinnedTestEnv(), passWithNoTests: true } });
