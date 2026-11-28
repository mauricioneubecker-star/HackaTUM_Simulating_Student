/**
 * Baseline run R1 (docs/build/latency-baseline.md): fake engine, text mode, free and offline.
 * Plays the RUNBOOK §4 demo questions #1-#14 for P-downplayer, then the **L** subset for P-worrier, and writes
 * `logs/<YYYY-MM-DD>/<sessionId>.jsonl`. Report with `npm run latency`.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createEncounter } from "@vip/engine";
import type { LlmClient, PersonaId, TurnLogLine, TurnLogger } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";

/** RUNBOOK §4 demo questions; `l` marks the short Linda run. */
const QUESTIONS: { n: number; l: boolean; text: string }[] = [
  { n: 1, l: true, text: "Hi, I'm Alex, one of the medical students. What brings you in today?" },
  { n: 2, l: false, text: "Does the pain spread anywhere?" },
  { n: 3, l: false, text: "When did this all start?" },
  { n: 4, l: false, text: "Does it ever come on when you're resting, or at night?" },
  { n: 5, l: true, text: "Do you smoke?" },
  { n: 6, l: false, text: "How many a day, roughly?" },
  { n: 7, l: true, text: "And how much alcohol do you drink in a typical week?" },
  { n: 8, l: true, text: "That sounds like a lot to carry on your own." },
  { n: 9, l: true, text: "Coming back to the drinking — it's okay to be honest with me, how much is it really?" },
  { n: 10, l: false, text: "Do you take any regular medication?" },
  { n: 11, l: false, text: "Could you list all your medications for me, with the names?" },
  { n: 12, l: false, text: "Any heart problems in your family?" },
  { n: 13, l: false, text: "Any fever or cough lately?" },
  { n: 14, l: true, text: "Thank you, that's all for now." },
];

/**
 * Minimal JSONL TurnLogger. The real `createTurnLogger` belongs to T-CM2 and does not exist yet; replace this
 * with it once it lands (same file layout: `<dir>/<YYYY-MM-DD>/<sessionId>.jsonl`).
 * @param dir Log root.
 * @param sessionId Session id (file name).
 * @returns Logger and the file path.
 */
function jsonlLogger(dir: string, sessionId: string): { logger: TurnLogger; path: string } {
  const day = new Date().toISOString().slice(0, 10);
  mkdirSync(join(dir, day), { recursive: true });
  const path = join(dir, day, `${sessionId}.jsonl`);
  writeFileSync(path, "");
  return {
    path,
    logger: {
      write: (line: TurnLogLine) => appendFileSync(path, JSON.stringify(line) + "\n"),
      close: async () => {},
    },
  };
}

/**
 * Play one session: opener, then the questions, each reply committed as fully heard.
 * @param personaId Persona to play.
 * @param questions Questions in order.
 * @param logDir Log root.
 * @returns Path of the log file.
 */
async function playSession(personaId: PersonaId, questions: { text: string }[], logDir: string): Promise<string> {
  const caseFile = loadRepoCase("angina-stable-001");
  const sessionId = `r1-${personaId}-${Date.now()}`;
  const engine = fakeEngineFactory.create({
    caseFile,
    personaId,
    llm: {} as LlmClient,
    config: { speakerModel: "none" },
    sessionId,
  });
  const { logger, path } = jsonlLogger(logDir, sessionId);
  const enc = createEncounter({
    engine,
    caseFile,
    logger,
    mode: "text",
    debug: false,
    allowDebug: false,
    models: { speaker: "fake" },
  });
  const hear = async (r: Awaited<ReturnType<typeof enc.open>>): Promise<void> => {
    let text = "";
    for await (const d of r.text) text += d;
    await enc.commit(r.replyId, { heardText: text, interrupted: false });
  };
  await hear(await enc.open());
  for (const q of questions) {
    if (enc.ended) break;
    await hear(await enc.turn(q.text));
  }
  await logger.close();
  return path;
}

/**
 * Entry point: run both sessions and print the log paths.
 * @returns Nothing.
 */
async function main(): Promise<void> {
  const logDir = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "logs");
  const paths = [
    await playSession("P-downplayer", QUESTIONS, logDir),
    await playSession("P-worrier", QUESTIONS.filter((q) => q.l), logDir),
  ];
  console.log("R1 logs:\n" + paths.join("\n"));
}

void main();
