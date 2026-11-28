import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TURN_DETECTOR_REVISIONS, defaultModelDirs, ensureOfflineTokenizerProbe } from "../src/modelFiles.js";

/** The subset of the transformers.js 4.2.0 API this test drives. */
interface Transformers {
  env: { cacheDir: string; localModelPath: string; fetch: (url: string) => Promise<unknown> };
  AutoTokenizer: {
    from_pretrained(id: string, o: { revision: string; local_files_only: boolean }): Promise<{ encode(t: string): number[] }>;
  };
}

/** Tiny word-level tokenizer in HF `tokenizers` JSON format (stands in for the real ~3.5 MB file). */
const TOKENIZER_JSON = {
  version: "1.0",
  truncation: null,
  padding: null,
  added_tokens: [],
  normalizer: null,
  pre_tokenizer: { type: "Whitespace" },
  post_processor: null,
  decoder: null,
  model: { type: "WordLevel", vocab: { "[UNK]": 0, chest: 1, pain: 2 }, unk_token: "[UNK]" },
};
const TOKENIZER_CONFIG = { tokenizer_class: "PreTrainedTokenizer", unk_token: "[UNK]" };
const REVISION = TURN_DETECTOR_REVISIONS[0];
const OPTS = { revision: REVISION, local_files_only: true };

let tf: Transformers;
let cacheDir: string;
let saved: Pick<Transformers["env"], "cacheDir" | "localModelPath" | "fetch">;
const fetchCalls: string[] = [];

/**
 * Put a revision-keyed tokenizer into the temp cache, the layout `download-files` leaves
 * (`<cacheDir>/<repo>/<revision>/`).
 * @param repo Fake repo id (one per test: transformers memoizes the existence check per repo + file).
 */
function installTokenizer(repo: string): void {
  const dir = join(cacheDir, repo, REVISION);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "tokenizer.json"), JSON.stringify(TOKENIZER_JSON));
  writeFileSync(join(dir, "tokenizer_config.json"), JSON.stringify(TOKENIZER_CONFIG));
}

beforeAll(async () => {
  // The transformers.js copy (and ESM entry) the LiveKit plugin imports.
  const root = dirname(defaultModelDirs().transformersCacheDir);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    exports: { node: { import: { default: string } } };
  };
  tf = (await import(pathToFileURL(join(root, pkg.exports.node.import.default)).href)) as Transformers;
  saved = { cacheDir: tf.env.cacheDir, localModelPath: tf.env.localModelPath, fetch: tf.env.fetch };
  cacheDir = mkdtempSync(join(tmpdir(), "vip-t164-"));
  tf.env.cacheDir = cacheDir;
  tf.env.localModelPath = join(cacheDir, "no-local-models");
  // Offline: every request fails the way undici does without network.
  tf.env.fetch = (url: string) => {
    fetchCalls.push(String(url));
    return Promise.reject(new TypeError("fetch failed (offline test)"));
  };
});

afterAll(() => {
  Object.assign(tf.env, saved);
  rmSync(cacheDir, { recursive: true, force: true });
});

describe("tokenizer load without network (#164, real transformers.js 4.2.0, fake tokenizer files)", () => {
  /**
   * #164: documents the upstream behaviour the fix works around. With every tokenizer file cached under its revision,
   * the revision-less existence check still asks huggingface.co; offline it returns [] and the load crashes exactly
   * like the worker did. If this starts passing after an upgrade, the probe may be unnecessary.
   */
  it("crashes offline without the probe although the revision's files are cached", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    installTokenizer("test164/no-probe");
    fetchCalls.length = 0;
    await expect(tf.AutoTokenizer.from_pretrained("test164/no-probe", OPTS)).rejects.toThrow(/tokenizer_class/);
    expect(fetchCalls).toEqual(["https://huggingface.co/test164/no-probe/resolve/main/tokenizer_config.json"]);
  });

  /** #164: with the probe the worker writes at start, the tokenizer loads offline and nothing is requested. */
  it("loads offline with the probe and makes no request", async () => {
    installTokenizer("test164/probe");
    const dirs = () => ({ ...defaultModelDirs(), transformersCacheDir: cacheDir });
    expect(ensureOfflineTokenizerProbe(["n", "main.ts", "start"], {}, { dirs, repo: "test164/probe" })).toBe("created");
    fetchCalls.length = 0;
    const tok = await tf.AutoTokenizer.from_pretrained("test164/probe", OPTS);
    expect(tok.encode("chest pain")).toEqual([1, 2]);
    expect(fetchCalls).toEqual([]);
  });
});
