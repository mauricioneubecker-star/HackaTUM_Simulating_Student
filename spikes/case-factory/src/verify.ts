/**
 * `case verify` (#221 task 2): replay a generated case from its lock file (replay mode only, never a live call) and compare
 * the result with what is committed: sha256 of the output, the input hashes and the cache keys. A mismatch means the case,
 * a registry input or a prompt changed since the case was generated.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { findRepoRoot } from "../../../packages/engine/src/engine/config.js";
import { parseLieRule } from "./binding/lie.js";
import { createCachedLlm } from "./llm.js";
import { lintsFor } from "./lints.js";
import { type AssemblyVersion, ASSEMBLY_VERSIONS } from "./assembly.js";
import { loadAuthoredPerson } from "./persona/authored.js";
import type { EnrichVersion } from "./persona/enrich.js";
import { parseBehaviourMap } from "./persona/sample.js";
import { generate } from "./pipeline.js";
import { createRealStages } from "./stages-real.js";
import type { Lock } from "./types.js";
import { sha256 } from "./writer.js";

/** Result of {@link verifyLock}. */
export interface VerifyResult {
  ok: boolean;
  /** One readable line per difference (empty when ok). */
  diffs: string[];
}

/** Options of {@link verifyLock}. */
export interface VerifyOptions {
  /** Repo root (authored cases are read from `<root>/cases`); default: the repo this code lives in. */
  root?: string;
  /** Replay cache folder; default the spike's committed cache. */
  cacheDir?: string;
}

/**
 * Compare two lists of `{id, sha256}` entries by id.
 * @param locked Entries of the committed lock.
 * @param fresh Entries of the replayed lock.
 * @returns One line per missing, extra or changed entry.
 */
function diffInputs(locked: Lock["inputs"], fresh: Lock["inputs"]): string[] {
  const out: string[] = [];
  const f = new Map(fresh.map((i) => [i.id, i.sha256]));
  for (const i of locked) {
    const now = f.get(i.id);
    if (now === undefined) out.push(`input ${i.id}: in the lock, not used by the replay`);
    else if (now !== i.sha256) out.push(`input ${i.id}: hash changed (lock ${i.sha256.slice(0, 12)}, now ${now.slice(0, 12)})`);
    f.delete(i.id);
  }
  for (const id of f.keys()) out.push(`input ${id}: used by the replay, not in the lock`);
  return out;
}

/**
 * Replay a case from its lock (replay mode only) and compare output hash, input hashes and cache keys; also check that the
 * committed `.case.json` next to the lock still hashes to `lock.output`.
 * @param lockPath Path of `<caseId>.lock.json`.
 * @param opts Repo root and cache folder.
 * @returns `ok` and the differences; a failed replay (cache miss, rejected constraint) is a difference, not an exception.
 */
export async function verifyLock(lockPath: string, opts: VerifyOptions = {}): Promise<VerifyResult> {
  const lock = JSON.parse(readFileSync(lockPath, "utf8")) as Lock;
  const diffs: string[] = [];
  const casePath = join(dirname(lockPath), `${lock.caseId}.case.json`);
  try {
    const onDisk = sha256(readFileSync(casePath, "utf8"));
    if (onDisk !== lock.output) diffs.push(`case file ${basename(casePath)}: hash ${onDisk.slice(0, 12)} differs from lock.output ${lock.output.slice(0, 12)}`);
  } catch (e) {
    diffs.push(`case file ${basename(casePath)}: unreadable (${e instanceof Error ? e.message : String(e)})`);
  }

  const out = mkdtempSync(join(tmpdir(), "case-verify-"));
  try {
    const root = opts.root ?? findRepoRoot();
    const pv = lock.promptVersions;
    const authoredId = lock.inputs.find((i) => i.id.startsWith("authored-persona:"))?.id.slice("authored-persona:".length);
    const authored = authoredId ? loadAuthoredPerson(root, authoredId) : undefined;
    const assembly = (pv.assembly ?? "assembly@1") as AssemblyVersion;
    if (!ASSEMBLY_VERSIONS.includes(assembly)) throw new Error(`unknown assembly version ${assembly}`);
    const behaviourMap = pv["behaviour-map"] && pv["behaviour-map"] !== "authored" ? parseBehaviourMap(pv["behaviour-map"]) : undefined;
    const lieRule = pv["lie-rule"] ? parseLieRule(pv["lie-rule"]) : undefined;
    const stages = createRealStages({
      ...(authored ? { authored } : {}),
      ...(pv["persona-enrich"] ? { enrichVersion: pv["persona-enrich"] as EnrichVersion } : {}),
      assemblyVersion: assembly,
      ...(behaviourMap ? { behaviourMap } : {}),
      ...(lieRule ? { lieRule } : {}),
    });
    const llm = createCachedLlm({ mode: "replay", model: lock.model, ...(opts.cacheDir ? { cacheDir: opts.cacheDir } : {}) });
    const reasoning = lock.auditRounds?.[0]?.reasoning as "none" | "low" | "medium" | "high" | undefined;
    const r = await generate({
      disease: lock.disease, row: lock.row, seed: lock.seed, llm, stages, outDir: out, lints: lintsFor(authored),
      ...(lock.models.audit ? { auditModel: lock.models.audit } : {}), ...(reasoning ? { auditReasoning: reasoning } : {}),
    });
    const fresh = JSON.parse(readFileSync(r.lockPath, "utf8")) as Lock;
    if (fresh.output !== lock.output) diffs.push(`output: replay hash ${fresh.output.slice(0, 12)} differs from lock ${lock.output.slice(0, 12)}`);
    diffs.push(...diffInputs(lock.inputs, fresh.inputs));
    if (JSON.stringify(fresh.cacheKeys) !== JSON.stringify(lock.cacheKeys)) diffs.push(`cacheKeys: replay used ${fresh.cacheKeys.length} keys, lock lists ${lock.cacheKeys.length} (or in another order)`);
  } catch (e) {
    diffs.push(`replay failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  return { ok: diffs.length === 0, diffs };
}
