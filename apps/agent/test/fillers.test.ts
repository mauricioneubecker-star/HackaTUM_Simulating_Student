/** #85 reaction-first thinking sounds: the bank (fillers.ts) and the PatientAgent hook, with fakes only. */
import type { tts as lkTts } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILLERS,
  FILLER_CATEGORIES,
  FILLER_PREPARE_CONCURRENCY,
  type FillerSet,
  FILLER_PHRASES,
  FillerBank,
  fillerPhrases,
  fillersEnabled,
  framesStream,
} from "../src/pipelines/cascade/fillers.js";

/** A fake TTS whose synthesize yields two frames per phrase, or throws for one phrase. */
function fakeTts(fail?: string): { tts: lkTts.TTS; calls: string[] } {
  const calls: string[] = [];
  const tts = {
    synthesize(text: string) {
      calls.push(text);
      return (async function* () {
        if (text === fail) throw new Error("boom");
        yield { frame: { id: `${text}-1` } as unknown as AudioFrame };
        yield { frame: { id: `${text}-2` } as unknown as AudioFrame };
      })();
    },
  } as unknown as lkTts.TTS;
  return { tts, calls };
}

/** A deterministic random sequence. */
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length]!;
};

/** A small set with distinct phrases per category. */
const SET: FillerSet = { hesitant: ["H1", "H2"], thinking: ["T1", "T2", "T3", "T4", "T5"], quick: ["Q1", "Q2"], emotional: ["E1", "E2"] };

describe("fillers (#85, #213)", () => {
  it("phrases per style, a default for unknown styles; every style has at least 4 phrases per category", () => {
    expect(fillerPhrases("anxious")).toBe(FILLER_PHRASES.anxious);
    expect(fillerPhrases("nope")).toBe(DEFAULT_FILLERS);
    expect(fillerPhrases(undefined)).toBe(DEFAULT_FILLERS);
    for (const set of [...Object.values(FILLER_PHRASES), DEFAULT_FILLERS])
      for (const c of FILLER_CATEGORIES) expect(set[c].length).toBeGreaterThanOrEqual(4);
  });

  it("phrases are short and content-free (no medical words)", () => {
    const medical = /pain|ache|chest|head|drink|smok|pill|tablet|blood|breath|doctor/i;
    for (const set of [...Object.values(FILLER_PHRASES), DEFAULT_FILLERS])
      for (const c of FILLER_CATEGORIES)
        for (const p of set[c]) {
          expect(p.length).toBeLessThanOrEqual(30);
          expect(p).not.toMatch(medical);
        }
  });

  it("phrase bank rules (D-CM105): no stutter / question-back openers, no trailing dashes, no agreement before a possible no", () => {
    const banned = new Set(["I… I…", "Hm. Why…", "Oh, now that you ask…"]);
    for (const set of [...Object.values(FILLER_PHRASES), DEFAULT_FILLERS])
      for (const c of FILLER_CATEGORIES)
        for (const p of set[c]) {
          expect(banned.has(p)).toBe(false);
          expect(p).not.toMatch(/[—–-]\s*$/);
          if (c === "hesitant" || c === "quick") expect(p).not.toMatch(/^(okay|right|yeah|sure)\b/i);
        }
  });

  it("on by default; REACTION_FILLERS=off / 0 / false turns it off", () => {
    expect(fillersEnabled({})).toBe(true);
    expect(fillersEnabled({ REACTION_FILLERS: "1" })).toBe(true);
    for (const v of ["off", "0", "false", " OFF "]) expect(fillersEnabled({ REACTION_FILLERS: v })).toBe(false);
  });

  it("prepare synthesises each distinct phrase once; a failed phrase is skipped and logged", async () => {
    const logs: string[] = [];
    const bank = new FillerBank({ ...SET, quick: ["H1", "Q2"] }, { log: (l) => logs.push(l) });
    const { tts, calls } = fakeTts("Q2");
    await bank.prepare(tts);
    expect(calls.filter((c) => c === "H1")).toHaveLength(1); // shared by two categories
    expect(bank.ready).toBe(9); // 10 distinct phrases, one failed
    expect(logs.some((l) => l.includes('"Q2"'))).toBe(true);
  });

  it("prepare runs in parallel, at most FILLER_PREPARE_CONCURRENCY at a time", async () => {
    let running = 0;
    let peak = 0;
    const tts = {
      synthesize() {
        return (async function* () {
          running++;
          peak = Math.max(peak, running);
          await new Promise((r) => setTimeout(r, 5));
          running--;
          yield { frame: {} as unknown as AudioFrame };
        })();
      },
    } as unknown as lkTts.TTS;
    const bank = new FillerBank(SET);
    await bank.prepare(tts);
    expect(bank.ready).toBe(11);
    expect(peak).toBe(FILLER_PREPARE_CONCURRENCY);
    expect(FILLER_PREPARE_CONCURRENCY).toBeGreaterThan(1);
  });

  it("next: nothing before prepare; only phrases of the asked category", async () => {
    const bank = new FillerBank(SET, { random: () => 0 });
    expect(bank.next("hesitant")).toBeUndefined(); // not prepared
    await bank.prepare(fakeTts().tts);
    const clip = bank.next("hesitant")!;
    expect(SET.hesitant).toContain(clip.text);
    expect(clip.category).toBe("hesitant");
    expect(clip.frames).toHaveLength(2);
  });

  it("next: a category whose clips failed to synthesise gives none", async () => {
    const bank = new FillerBank({ ...SET, quick: ["Q1", "Q2"] });
    const { tts } = fakeTts();
    const failing = { synthesize: (t: string) => (t.startsWith("Q") ? fakeTts(t).tts.synthesize(t) : tts.synthesize(t)) } as unknown as lkTts.TTS;
    await bank.prepare(failing);
    expect(bank.next("quick")).toBeUndefined();
    expect(bank.next("thinking")).toBeDefined();
  });

  it("no-repeat: none of the last three sounds comes back while others are ready", async () => {
    const bank = new FillerBank(SET, { random: () => 0 });
    await bank.prepare(fakeTts().tts);
    const picked = Array.from({ length: 10 }, () => bank.next("thinking")!.text);
    for (let i = 3; i < picked.length; i++) expect(picked.slice(i - 3, i)).not.toContain(picked[i]);
  });

  it("never the same sound twice in a row when the category has two", async () => {
    const bank = new FillerBank(SET, { random: () => 0 });
    await bank.prepare(fakeTts().tts);
    const picked = Array.from({ length: 6 }, () => bank.next("hesitant")!.text);
    for (let i = 1; i < picked.length; i++) expect(picked[i]).not.toBe(picked[i - 1]);
  });

  it("a single sound may repeat (no choice)", async () => {
    const bank = new FillerBank({ ...SET, quick: ["Hm."] }, { random: () => 0 });
    await bank.prepare(fakeTts().tts);
    expect(bank.next("quick")?.text).toBe("Hm.");
    expect(bank.next("quick")?.text).toBe("Hm.");
  });

  it("the random gate is only a fallback: passesGate follows the rate", () => {
    expect(new FillerBank(SET, { rate: 0.5, random: () => 0.4 }).passesGate()).toBe(true);
    expect(new FillerBank(SET, { rate: 0.5, random: () => 0.6 }).passesGate()).toBe(false);
  });

  it("framesStream yields the cached frames, fresh each time", async () => {
    const frames = [{ id: 1 }, { id: 2 }] as unknown as AudioFrame[];
    for (let round = 0; round < 2; round++) {
      const out: unknown[] = [];
      for await (const f of framesStream(frames)) out.push(f);
      expect(out).toEqual(frames);
    }
  });
});

describe("fillerMode (#202)", () => {
  it("defaults: lead-in with the avatar, early without; env forces one; off wins", async () => {
    const { fillerMode } = await import("../src/pipelines/cascade/fillers.js");
    expect(fillerMode({}, true)).toBe("lead-in");
    expect(fillerMode({}, false)).toBe("early");
    expect(fillerMode({ REACTION_FILLERS: "early" }, true)).toBe("early");
    expect(fillerMode({ REACTION_FILLERS: "lead-in" }, false)).toBe("lead-in");
    expect(fillerMode({ REACTION_FILLERS: "off" }, true)).toBe("off");
  });
});
