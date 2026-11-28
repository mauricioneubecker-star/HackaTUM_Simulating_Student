import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  HUB_FILES,
  MODELS_HINT,
  TOKENIZER_FILES,
  TURN_DETECTOR_REPO,
  TURN_DETECTOR_REVISIONS,
  TOKENIZER_PROBE_FILE,
  defaultModelDirs,
  ensureOfflineTokenizerProbe,
  missingTurnDetectorFiles,
  needsModelCheck,
  tokenizerProbePath,
  turnDetectorModelError,
  type FileProbe,
  type ModelDirs,
} from "../src/modelFiles.js";

const DIRS: ModelDirs = {
  hubCache: "/home/u/.cache/huggingface/hub",
  transformersCacheDir: "/repo/node_modules/@huggingface/transformers/.cache",
  transformersLocalModelPath: "/repo/node_modules/@huggingface/transformers/models",
};
const STORAGE = join(DIRS.hubCache, "models--livekit--turn-detector");

/**
 * Fake filesystem: a set of existing files plus file contents.
 * @param files Existing paths, or path → content.
 * @returns A probe over that fake tree.
 */
function fakeFs(files: Record<string, string>): FileProbe {
  return { exists: (p) => p in files, readText: (p) => files[p] };
}

/**
 * A complete install the way `download-files` leaves it: hub files via refs → hash snapshots, tokenizer in the
 * transformers cache (layout seen on a dev machine, 2026-11-28).
 * @returns path → content.
 */
function fullInstall(): Record<string, string> {
  const files: Record<string, string> = {};
  TURN_DETECTOR_REVISIONS.forEach((rev, i) => {
    const hash = String(i).repeat(40);
    files[join(STORAGE, "refs", rev)] = `${hash}\n`;
    for (const f of HUB_FILES) files[join(STORAGE, "snapshots", hash, f)] = "x";
    for (const f of TOKENIZER_FILES) files[join(DIRS.transformersCacheDir, TURN_DETECTOR_REPO, rev, f)] = "{}";
  });
  return files;
}

describe("missingTurnDetectorFiles (#155)", () => {
  /** #155: a complete install reports nothing. */
  it("finds a complete install (hub refs → snapshot, tokenizer in the transformers cache)", () => {
    expect(missingTurnDetectorFiles(fakeFs(fullInstall()), DIRS)).toEqual([]);
  });

  /** #155: `npm ci` deletes node_modules (tokenizer) but not ~/.cache (ONNX): only the tokenizer is reported. */
  it("reports the tokenizer files after npm ci wiped node_modules", () => {
    const files = Object.fromEntries(
      Object.entries(fullInstall()).filter(([p]) => !p.startsWith(DIRS.transformersCacheDir)),
    );
    expect(missingTurnDetectorFiles(fakeFs(files), DIRS)).toEqual(
      TURN_DETECTOR_REVISIONS.flatMap((rev) => TOKENIZER_FILES.map((f) => `${rev}:${f}`)),
    );
  });

  it("reports hub files when the ref points to a missing snapshot, accepts a direct revision snapshot", () => {
    const files = fullInstall();
    const [en, intl] = TURN_DETECTOR_REVISIONS;
    files[join(STORAGE, "refs", en)] = "f".repeat(40);
    expect(missingTurnDetectorFiles(fakeFs(files), DIRS)).toEqual(HUB_FILES.map((f) => `${en}:${f}`));
    for (const f of HUB_FILES) files[join(STORAGE, "snapshots", en, f)] = "x";
    delete files[join(STORAGE, "refs", intl)];
    expect(missingTurnDetectorFiles(fakeFs(files), DIRS)).toEqual(HUB_FILES.map((f) => `${intl}:${f}`));
  });

  it("accepts the tokenizer from transformers' local model path", () => {
    const files = Object.fromEntries(
      Object.entries(fullInstall()).filter(([p]) => !p.startsWith(DIRS.transformersCacheDir)),
    );
    for (const f of TOKENIZER_FILES) files[join(DIRS.transformersLocalModelPath, TURN_DETECTOR_REPO, f)] = "{}";
    expect(missingTurnDetectorFiles(fakeFs(files), DIRS)).toEqual([]);
  });
});

describe("turnDetectorModelError (#155)", () => {
  const empty = fakeFs({});
  const dirs = (): ModelDirs => DIRS;

  /** #155: missing files give one line with the command, not a stack trace. */
  it("returns one line naming `npm run agent:models` for a worker command", () => {
    const msg = turnDetectorModelError(["node", "main.ts", "dev"], {}, { probe: empty, dirs });
    expect(msg?.startsWith(`${MODELS_HINT} (missing: `)).toBe(true);
    expect(msg).not.toContain("\n");
  });

  it("stays quiet when all files exist", () => {
    expect(turnDetectorModelError(["node", "main.ts", "start"], {}, { probe: fakeFs(fullInstall()), dirs })).toBeUndefined();
  });

  /** download-files must run on an empty cache; job processes import main.ts with other argv. */
  it("never blocks download-files, job processes or TURN_MODEL_CHECK=off", () => {
    expect(needsModelCheck(["node", "main.ts", "download-files"], {})).toBe(false);
    expect(needsModelCheck(["node", "job_proc_lazy_main.js", "/abs/main.ts"], {})).toBe(false);
    expect(needsModelCheck(["node", "main.ts", "dev"], { TURN_MODEL_CHECK: "off" })).toBe(false);
    for (const cmd of ["dev", "start", "connect", "console"]) expect(needsModelCheck(["n", "m", cmd], {})).toBe(true);
    expect(turnDetectorModelError(["node", "main.ts", "download-files"], {}, { probe: empty, dirs })).toBeUndefined();
  });

  /** A bug in the check itself must not stop a demo that would have worked. */
  it("skips (undefined) when the directories cannot be resolved", () => {
    const broken = (): ModelDirs => {
      throw new Error("cannot resolve");
    };
    expect(turnDetectorModelError(["node", "main.ts", "dev"], {}, { probe: empty, dirs: broken })).toBeUndefined();
  });
});

describe("pinned constants match the installed plugin (#155)", () => {
  /** If the plugin is upgraded, this fails and the probe gets updated with it. Reads the installed files only. */
  it("repo, revisions and ONNX path equal @livekit/agents-plugin-livekit's constants", async () => {
    const pluginEntry = createRequire(import.meta.url).resolve("@livekit/agents-plugin-livekit");
    const c = (await import(pathToFileURL(join(dirname(pluginEntry), "turn_detector", "constants.js")).href)) as {
      HG_MODEL_REPO: string;
      MODEL_REVISIONS: Record<string, string>;
      ONNX_FILEPATH: string;
    };
    expect(c.HG_MODEL_REPO).toBe(TURN_DETECTOR_REPO);
    expect([...TURN_DETECTOR_REVISIONS].sort()).toEqual(Object.values(c.MODEL_REVISIONS).sort());
    expect(HUB_FILES[0]).toBe(c.ONNX_FILEPATH);
  });

  it("resolves the transformers.js package root (cache dir and local model path inside it)", () => {
    const d = defaultModelDirs("/home/u");
    expect(d.hubCache).toBe(join("/home/u", ".cache", "huggingface", "hub"));
    expect(d.transformersCacheDir).toMatch(/@huggingface[/\\]transformers[/\\]\.cache$/);
    expect(d.transformersLocalModelPath).toMatch(/@huggingface[/\\]transformers[/\\]models$/);
  });
});

describe("ensureOfflineTokenizerProbe (#164)", () => {
  const dirs = (): ModelDirs => DIRS;
  const probePath = join(DIRS.transformersCacheDir, TURN_DETECTOR_REPO, TOKENIZER_PROBE_FILE);

  /**
   * Fake filesystem that records copies.
   * @param files Existing paths → content.
   * @returns probe + copy fake + the list of copies made.
   */
  function recordingFs(files: Record<string, string>) {
    const copies: Array<[string, string]> = [];
    return {
      probe: fakeFs(files),
      copy: (from: string, to: string) => {
        copies.push([from, to]);
        files[to] = files[from]!;
      },
      copies,
    };
  }

  /** #164: transformers' revision-less check looks for `<cacheDir>/<repo>/tokenizer_config.json`. */
  it("puts the probe at the revision-less cache key", () => {
    expect(tokenizerProbePath(DIRS)).toBe(probePath);
  });

  /** #164: a worker start with all files present creates the probe from a revision's config, once. */
  it("creates the probe from a revision's tokenizer_config.json, then reports it present", () => {
    const fs = recordingFs(fullInstall());
    expect(ensureOfflineTokenizerProbe(["n", "main.ts", "dev"], {}, { ...fs, dirs })).toBe("created");
    expect(fs.copies).toEqual([
      [join(DIRS.transformersCacheDir, TURN_DETECTOR_REPO, TURN_DETECTOR_REVISIONS[0], TOKENIZER_PROBE_FILE), probePath],
    ]);
    expect(ensureOfflineTokenizerProbe(["n", "main.ts", "dev"], {}, { ...fs, dirs })).toBe("present");
    expect(fs.copies).toHaveLength(1);
  });

  /** #164: opt-out, TURN_MODEL_CHECK=off, non-worker commands and a missing tokenizer write nothing. */
  it("skips without writing: TURN_MODEL_OFFLINE=off, TURN_MODEL_CHECK=off, download-files, no tokenizer", () => {
    const fs = recordingFs(fullInstall());
    const dev = ["n", "main.ts", "dev"];
    expect(ensureOfflineTokenizerProbe(dev, { TURN_MODEL_OFFLINE: "off" }, { ...fs, dirs })).toBe("skipped");
    expect(ensureOfflineTokenizerProbe(dev, { TURN_MODEL_CHECK: "off" }, { ...fs, dirs })).toBe("skipped");
    expect(ensureOfflineTokenizerProbe(["n", "main.ts", "download-files"], {}, { ...fs, dirs })).toBe("skipped");
    const empty = recordingFs({});
    expect(ensureOfflineTokenizerProbe(dev, {}, { ...empty, dirs })).toBe("skipped");
    expect([...fs.copies, ...empty.copies]).toEqual([]);
  });

  /** #164: a failed write (read-only node_modules) warns and never blocks the start. */
  it("warns and returns skipped when the copy fails", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const copy = () => {
      throw new Error("EACCES");
    };
    expect(ensureOfflineTokenizerProbe(["n", "main.ts", "start"], {}, { probe: fakeFs(fullInstall()), dirs, copy })).toBe(
      "skipped",
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("EACCES"));
    warn.mockRestore();
  });
});
