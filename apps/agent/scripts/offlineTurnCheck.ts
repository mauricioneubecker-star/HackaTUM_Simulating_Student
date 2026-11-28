/**
 * Offline turn-detector check (#164): start the real LiveKit inference process (the one the worker forks) with every
 * network request blocked, initialise the text EOU runners and run one English EOU inference. Proves the worker can
 * start on venue Wi-Fi that drops or blocks huggingface.co. No LiveKit server, no OpenAI, no paid calls.
 *
 *   npm run offline-check -w @vip/agent                 # as the worker does it (writes the probe into node_modules)
 *   npm run offline-check -w @vip/agent -- --isolated   # on a copy of the tokenizer cache (shared dev machines)
 *   ... -- --all-runners                                # keep the multilingual runner (reproduces the upstream race)
 *   TURN_MODEL_OFFLINE=off ... -- --isolated            # no probe (reproduces the offline crash)
 *
 * Exit code 0 = OK. Uses the same functions as `main.ts` (`ensureOfflineTokenizerProbe`, `dropUnusedTurnRunners`).
 * Pinned to @livekit/agents 1.11.0: `InferenceProcExecutor` is not exported, so it is imported by file path.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { InferenceRunner, initializeLogger } from "@livekit/agents";
import * as livekit from "@livekit/agents-plugin-livekit";
import {
  defaultModelDirs,
  ensureOfflineTokenizerProbe,
  turnDetectorModelError,
  type ModelDirs,
} from "../src/modelFiles.js";
import { dropUnusedTurnRunners } from "../src/turnHandling.js";

/** Minimal surface of the (unexported) `InferenceProcExecutor` this check uses. */
interface Executor {
  start(): Promise<void>;
  initialize(): Promise<void>;
  doInference(method: string, data: unknown): Promise<unknown>;
  close(): Promise<void>;
}

/**
 * ESM entry of the transformers.js copy the plugin imports (same URL = same module instance in the child).
 * @param transformersRoot Package root.
 * @returns file URL of `exports.node.import.default`.
 */
function transformersEsmUrl(transformersRoot: string): string {
  const pkg = JSON.parse(readFileSync(join(transformersRoot, "package.json"), "utf8")) as {
    exports: { node: { import: { default: string } } };
  };
  return pathToFileURL(join(transformersRoot, pkg.exports.node.import.default)).href;
}

/**
 * Run the check.
 * @returns Process exit code (0 = the en runner initialised and answered offline).
 */
async function main(): Promise<number> {
  const args = new Set(process.argv.slice(2));
  initializeLogger({ pretty: true, level: "warn" });
  const argv = ["node", "main.ts", "start"]; // what the worker sees
  const real = defaultModelDirs();
  let dirs: ModelDirs = real;
  let tmp: string | undefined;
  if (args.has("--isolated")) {
    tmp = mkdtempSync(join(tmpdir(), "vip-offline-check-"));
    cpSync(real.transformersCacheDir, tmp, { recursive: true, filter: (src) => !src.endsWith(join("livekit", "turn-detector", "tokenizer_config.json")) });
    dirs = { ...real, transformersCacheDir: tmp };
    process.env.OFFLINE_CHECK_CACHE_DIR = tmp;
    process.env.OFFLINE_CHECK_TRANSFORMERS_URL = transformersEsmUrl(dirname(real.transformersCacheDir));
  }
  try {
    const missing = turnDetectorModelError(argv, {}, { dirs: () => dirs });
    if (missing) {
      console.error(`[offline-check] FAIL: ${missing}`);
      return 1;
    }
    const probe = ensureOfflineTokenizerProbe(argv, process.env, { dirs: () => dirs });
    const dropped = args.has("--all-runners") ? [] : dropUnusedTurnRunners();
    console.log(`[offline-check] tokenizer probe: ${probe}; dropped runners: ${dropped.join(", ") || "none"}; runners: ${Object.keys(InferenceRunner.registeredRunners).join(", ")}`);

    const preload = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "offlinePreload.mjs")).href;
    process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --import "${preload}"`.trim();
    const agentsEntry = createRequire(import.meta.url).resolve("@livekit/agents");
    const { InferenceProcExecutor } = (await import(
      pathToFileURL(join(dirname(agentsEntry), "ipc", "inference_proc_executor.js")).href
    )) as { InferenceProcExecutor: { createIfNeeded(): Executor | undefined } };
    const executor = InferenceProcExecutor.createIfNeeded();
    if (!executor) throw new Error("no inference runner registered");
    const started = Date.now();
    try {
      await executor.start();
      await executor.initialize();
      const method = livekit.turnDetector.EnglishModel.prototype.inferenceMethod();
      const out = (await executor.doInference(method, [
        { role: "assistant", content: "What brings you in today?" },
        { role: "user", content: "I have had this pressure in my chest since this morning" },
      ])) as { eouProbability: number };
      console.log(`[offline-check] OK: inference process up in ${Date.now() - started} ms without network; en eou=${out.eouProbability.toFixed(3)}`);
      return 0;
    } finally {
      await executor.close().catch(() => undefined);
    }
  } catch (e) {
    console.error(`[offline-check] FAIL: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

process.exit(await main());
