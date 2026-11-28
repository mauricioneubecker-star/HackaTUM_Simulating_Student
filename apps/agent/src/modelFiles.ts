/**
 * Turn-detector model files check (#155). The text EOU detector of `@livekit/agents-plugin-livekit` 1.11.0 loads,
 * in the worker's inference process, for BOTH registered runners (en + multilingual):
 * - `onnx/model_q8.onnx` + `languages.json` from the plugin's own HF hub cache, `~/.cache/huggingface/hub`
 *   (`hf_utils.ts` `getHFHubCachePath`: `homedir()` only, `HF_HOME` is ignored), via `snapshots/<rev>/` or
 *   `refs/<rev>` → `snapshots/<hash>/`;
 * - `tokenizer.json` + `tokenizer_config.json` through `@huggingface/transformers` 4.2.0: `env.cacheDir`
 *   (`<package>/.cache/<repo>/<rev>/`) or `env.localModelPath` (`<package>/models/<repo>/`). Both sit INSIDE
 *   `node_modules`, so `npm ci` wipes the tokenizer and the worker dies with a stack trace.
 * This module mirrors that lookup (no network, no library import) so `main.ts` can print one line instead.
 * Constants are pinned to plugin 1.11.0; `test/modelFiles.test.ts` compares them with the installed plugin.
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** HF repo of the text EOU model (plugin `HG_MODEL_REPO`). */
export const TURN_DETECTOR_REPO = "livekit/turn-detector";
/** Revisions the worker loads at start: every registered runner is initialised (plugin `MODEL_REVISIONS`). */
export const TURN_DETECTOR_REVISIONS = ["v1.2.2-en", "v0.4.1-intl"] as const;
/** Files the plugin reads from its HF hub cache (`ONNX_FILEPATH` + the language thresholds). */
export const HUB_FILES = ["onnx/model_q8.onnx", "languages.json"] as const;
/** Files transformers.js needs for the tokenizer (`get_tokenizer_files`). */
export const TOKENIZER_FILES = ["tokenizer.json", "tokenizer_config.json"] as const;
/** The one line printed when files are missing. */
export const MODELS_HINT = "turn-detector model missing: run `npm run agent:models`";

/** CLI subcommands that start a worker (and its inference process); `download-files` must never be blocked. */
const WORKER_COMMANDS = new Set(["dev", "start", "connect", "console"]);

/** Read-only file access, injectable for tests. */
export interface FileProbe {
  /** Whether a file exists (symlinks followed, like the plugin's `stat`). */
  exists(path: string): boolean;
  /** File content, or undefined if it cannot be read. */
  readText(path: string): string | undefined;
}

/** Where the library looks for the model files. */
export interface ModelDirs {
  /** Plugin HF hub cache (`~/.cache/huggingface/hub`). */
  hubCache: string;
  /** transformers.js `env.cacheDir` default (`<package>/.cache/`). */
  transformersCacheDir: string;
  /** transformers.js `env.localModelPath` default (`<package>/models/`). */
  transformersLocalModelPath: string;
}

/** Real filesystem probe. */
export const nodeFileProbe: FileProbe = {
  exists: (path) => existsSync(path),
  readText: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return undefined;
    }
  },
};

/**
 * Resolve the directories the pinned libraries use, the way they do: transformers.js resolved from the plugin's
 * location (it is the plugin's dependency, not ours), package root = parent of its `dist/`.
 * @param home Home directory (default `os.homedir()`, as in the plugin).
 * @returns The three lookup directories.
 * @throws If the plugin or transformers.js cannot be resolved.
 */
export function defaultModelDirs(home: string = homedir()): ModelDirs {
  const pluginEntry = createRequire(import.meta.url).resolve("@livekit/agents-plugin-livekit");
  const transformersEntry = createRequire(pluginEntry).resolve("@huggingface/transformers");
  const transformersRoot = dirname(dirname(transformersEntry));
  return {
    hubCache: join(home, ".cache", "huggingface", "hub"),
    transformersCacheDir: join(transformersRoot, ".cache"),
    transformersLocalModelPath: join(transformersRoot, "models"),
  };
}

/**
 * Whether a hub-cache file is present, mirroring the plugin's `downloadFileToCacheDir({ localFileOnly: true })`:
 * `snapshots/<revision>/<file>`, else `refs/<revision>` → `snapshots/<hash>/<file>`.
 * @param probe File access.
 * @param hubCache Plugin HF hub cache directory.
 * @param revision Model revision (tag).
 * @param file Path inside the repo.
 * @returns True if the library would find it offline.
 */
export function hasHubFile(probe: FileProbe, hubCache: string, revision: string, file: string): boolean {
  const storage = join(hubCache, `models--${TURN_DETECTOR_REPO.replace(/\//g, "--")}`);
  if (probe.exists(join(storage, "snapshots", revision, file))) return true;
  const hash = probe.readText(join(storage, "refs", revision))?.trim();
  return !!hash && probe.exists(join(storage, "snapshots", hash, file));
}

/**
 * Whether a tokenizer file is present in transformers.js' file cache (revision-keyed) or local model path.
 * @param probe File access.
 * @param dirs Lookup directories.
 * @param revision Model revision (tag).
 * @param file Tokenizer file name.
 * @returns True if transformers.js would find it with `local_files_only`.
 */
export function hasTokenizerFile(probe: FileProbe, dirs: ModelDirs, revision: string, file: string): boolean {
  return (
    probe.exists(join(dirs.transformersCacheDir, TURN_DETECTOR_REPO, revision, file)) ||
    probe.exists(join(dirs.transformersLocalModelPath, TURN_DETECTOR_REPO, file))
  );
}

/**
 * List the turn-detector files the worker would fail to load.
 * @param probe File access.
 * @param dirs Lookup directories.
 * @returns Missing files as `<revision>:<file>` (empty = all present).
 */
export function missingTurnDetectorFiles(probe: FileProbe, dirs: ModelDirs): string[] {
  const missing: string[] = [];
  for (const rev of TURN_DETECTOR_REVISIONS) {
    for (const f of HUB_FILES) if (!hasHubFile(probe, dirs.hubCache, rev, f)) missing.push(`${rev}:${f}`);
    for (const f of TOKENIZER_FILES) if (!hasTokenizerFile(probe, dirs, rev, f)) missing.push(`${rev}:${f}`);
  }
  return missing;
}

/**
 * Whether this invocation starts a worker and so needs the files (`tsx src/main.ts dev|start|connect|console`).
 * Job processes import main.ts with other argv and are skipped; `TURN_MODEL_CHECK=off` skips it too.
 * @param argv Process arguments.
 * @param env Environment.
 * @returns True if the check should run.
 */
export function needsModelCheck(argv: readonly string[], env: Record<string, string | undefined>): boolean {
  if (env.TURN_MODEL_CHECK?.trim().toLowerCase() === "off") return false;
  return WORKER_COMMANDS.has(argv[2] ?? "");
}

/**
 * Check the model files before the worker starts.
 * @param argv Process arguments.
 * @param env Environment.
 * @param deps Injectable probe and directory resolver (tests).
 * @returns The one-line error to print and exit on, or undefined (present, not needed, or the check itself
 *   could not run: then the library reports as before, so a check bug never blocks a working demo).
 */
export function turnDetectorModelError(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  deps: { probe?: FileProbe; dirs?: () => ModelDirs } = {},
): string | undefined {
  if (!needsModelCheck(argv, env)) return undefined;
  let missing: string[];
  try {
    missing = missingTurnDetectorFiles(deps.probe ?? nodeFileProbe, (deps.dirs ?? defaultModelDirs)());
  } catch (e) {
    console.warn(`[vip] turn-detector model check skipped: ${e instanceof Error ? e.message : String(e)}`);
    return undefined;
  }
  return missing.length ? `${MODELS_HINT} (missing: ${missing.join(", ")})` : undefined;
}
