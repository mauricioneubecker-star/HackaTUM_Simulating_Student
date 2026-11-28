/**
 * #83 lever 4 (free, offline): how large is the cacheable stable prefix of the brain and speaker prompts?
 * Runs the real engine (`DIRECTOR=llm`, `SPEAKER=llm`) on the replay client (no network, no key) through the RUNBOOK
 * demo questions for every case and persona, records every LLM request, and prints per kind: system-message size and
 * the common prefix of consecutive requests (what OpenAI's prompt cache can match; it needs >= 1024 tokens).
 * Tokens are estimated as chars / 4 (no tokenizer dependency for OpenAI's o200k encoding in the repo).
 * Usage: `npx tsx scripts/latency-probe/prefix-size.ts`
 */
import { join } from "node:path";
import { createEngineFactory, createLlmClientFor, defaultDeps, findRepoRoot } from "@vip/engine";
import type { EngineConfig, LlmClient, LlmRequest, PersonaId } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";

/** OpenAI prompt caching minimum (tokens). */
const CACHE_MIN_TOKENS = 1024;
/** Demo questions (RUNBOOK §4, as in `scripts/latency-r1.ts`), asked in every case. */
const QUESTIONS = [
  "Hi, I'm Alex, one of the medical students. What brings you in today?",
  "When did this all start?",
  "Do you smoke?",
  "How many a day, roughly?",
  "And how much alcohol do you drink in a typical week?",
  "Do you take any regular medication?",
  "Any heart problems in your family?",
  "Any fever or cough lately?",
];
const CASES = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"];

/**
 * @param chars Character count.
 * @returns Estimated tokens (chars / 4).
 */
const tokens = (chars: number): number => Math.round(chars / 4);

/**
 * Serialises a request's messages the way the cache sees them (in order, role + content).
 * @param req Request.
 * @returns One string.
 */
function serialise(req: LlmRequest): string {
  return req.messages.map((m) => `<${m.role}>${m.content}`).join("");
}

/**
 * @param a First string.
 * @param b Second string.
 * @returns Length of the common prefix.
 */
function commonPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i += 1;
  return i;
}

/**
 * @param xs Numbers.
 * @returns `min / median / max`.
 */
function stats(xs: number[]): string {
  if (!xs.length) return "-";
  const s = [...xs].sort((a, b) => a - b);
  return `${s[0]} / ${s[Math.floor(s.length / 2)]} / ${s[s.length - 1]}`;
}

/**
 * Plays the questions on one case + persona and returns the recorded requests.
 * @param caseId Case id.
 * @param personaId Persona id.
 * @returns Requests in order.
 */
async function play(caseId: string, personaId: PersonaId): Promise<LlmRequest[]> {
  const root = findRepoRoot(import.meta.dirname);
  const inner = createLlmClientFor("replay", { replay: { casesDir: join(root, "cases") } });
  const seen: LlmRequest[] = [];
  const llm: LlmClient = { stream: (req) => (seen.push(req), inner.stream(req)) };
  const config: EngineConfig = { speaker: "llm", speakerModel: "replay", director: "llm", brainModel: "replay", llmMode: "replay" };
  const e = createEngineFactory(defaultDeps()).create({ caseFile: loadRepoCase(caseId), personaId, llm, config, sessionId: "prefix" });
  const opener = await e.open();
  e.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
  for (const q of QUESTIONS) {
    const r = await e.respond(q);
    const heard = await collectText(r);
    await r.done;
    e.commit(r.replyId, { heardText: heard, interrupted: false });
  }
  return seen;
}

/** Prints the table. */
async function main(): Promise<void> {
  const rows: string[] = [];
  for (const caseId of CASES) {
    for (const p of loadRepoCase(caseId).personas) {
      const reqs = await play(caseId, p.id as PersonaId);
      for (const kind of ["brain", "actor"] as const) {
        const own = reqs.filter((r) => (kind === "brain" ? r.meta?.kind === "brain" : r.meta?.kind !== "brain"));
        const system = own.map((r) => tokens(r.messages[0]?.content.length ?? 0));
        const total = own.map((r) => tokens(serialise(r).length));
        const shared = own.slice(1).map((r, i) => tokens(commonPrefix(serialise(own[i]!), serialise(r))));
        const hits = shared.filter((t) => t >= CACHE_MIN_TOKENS).length;
        rows.push(
          `| ${caseId} | ${p.id} | ${kind} | ${own.length} | ${stats(system)} | ${stats(total)} | ${stats(shared)} | ${hits}/${shared.length} |`,
        );
      }
    }
  }
  console.log("Token estimates = chars / 4; min / median / max. 'shared' = common prefix with the previous request of the same kind.");
  console.log("| case | persona | kind | requests | system msg | whole prompt | shared prefix | shared >= 1024 |");
  console.log("|---|---|---|---|---|---|---|---|");
  for (const r of rows) console.log(r);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
