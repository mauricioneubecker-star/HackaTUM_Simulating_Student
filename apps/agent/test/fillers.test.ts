/** #85 reaction-first thinking sounds: the bank (fillers.ts) and the PatientAgent hook, with fakes only. */
import type { tts as lkTts } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILLERS,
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

describe("fillers (#85)", () => {
  it("phrases per style, a default for unknown styles, never empty", () => {
    expect(fillerPhrases("anxious")).toBe(FILLER_PHRASES.anxious);
    expect(fillerPhrases("nope")).toBe(DEFAULT_FILLERS);
    expect(fillerPhrases(undefined)).toBe(DEFAULT_FILLERS);
    for (const list of Object.values(FILLER_PHRASES)) expect(list.length).toBeGreaterThan(0);
  });

  it("on by default; REACTION_FILLERS=off / 0 / false turns it off", () => {
    expect(fillersEnabled({})).toBe(true);
    expect(fillersEnabled({ REACTION_FILLERS: "1" })).toBe(true);
    for (const v of ["off", "0", "false", " OFF "]) expect(fillersEnabled({ REACTION_FILLERS: v })).toBe(false);
  });

  it("prepare synthesises each phrase once; a failed phrase is skipped and logged", async () => {
    const logs: string[] = [];
    const bank = new FillerBank(["Hm.", "Mm."], { log: (l) => logs.push(l) });
    const { tts, calls } = fakeTts("Mm.");
    await bank.prepare(tts);
    expect(calls).toEqual(["Hm.", "Mm."]);
    expect(bank.ready).toBe(1);
    expect(logs.some((l) => l.includes('"Mm."'))).toBe(true);
  });

  it("next: nothing before prepare, skipped above the rate, never the same sound twice in a row", async () => {
    const bank = new FillerBank(["A", "B", "C"], { rate: 0.7, random: seq(0.1, 0.0, 0.1, 0.0, 0.9, 0.1, 0.0) });
    expect(bank.next()).toBeUndefined(); // not prepared
    await bank.prepare(fakeTts().tts);
    const first = bank.next()!;
    const second = bank.next()!;
    expect(first.text).not.toBe(second.text);
    expect(first.frames).toHaveLength(2);
    expect(bank.next()).toBeUndefined(); // 0.9 >= rate: this turn gets no sound
  });

  it("rotates: none of the last three sounds comes back while others are ready", async () => {
    const bank = new FillerBank(["A", "B", "C", "D", "E"], { rate: 1, random: () => 0 });
    await bank.prepare(fakeTts().tts);
    const picked = Array.from({ length: 10 }, () => bank.next()!.text);
    for (let i = 3; i < picked.length; i++) expect(picked.slice(i - 3, i)).not.toContain(picked[i]);
  });

  it("every style has at least five sounds and the default rate is below one half", async () => {
    const { FILLER_RATE } = await import("../src/pipelines/cascade/fillers.js");
    for (const list of Object.values(FILLER_PHRASES)) expect(list.length).toBeGreaterThanOrEqual(5);
    expect(FILLER_RATE).toBeLessThan(0.5);
  });

  it("a single sound may repeat (no choice)", async () => {
    const bank = new FillerBank(["Hm."], { rate: 1, random: () => 0 });
    await bank.prepare(fakeTts().tts);
    expect(bank.next()?.text).toBe("Hm.");
    expect(bank.next()?.text).toBe("Hm.");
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
