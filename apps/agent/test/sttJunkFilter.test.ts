/** #98: junk-turn filter rules, env switch and stream filtering (free, no STT). */
import { ReadableStream } from "node:stream/web";
import { stt } from "@livekit/agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import { filterJunkTranscripts, junkReason, sttJunkFilterEnabled } from "../src/sttJunkFilter.js";

afterEach(() => vi.restoreAllMocks());

describe("junkReason (#98)", () => {
  // Real junk from the 2026-11-28 live turn logs (cm-live 33b375a1, a7638c9b, 8c403ba4, e0e875c2, 99cd89e8 ...).
  it.each([
    ['");', "no_words"],
    ["```", "no_words"],
    ["...", "no_words"],
    [" . ", "no_words"],
    ["Ты весновок.", "non_latin"],
    ["테스트", "non_latin"],
    ["</s>", "code_like"],
    ['console.log("");', "code_like"],
    ["{}", "no_words"],
    ["Uh", "noise_only"],
    [". Phew.", "noise_only"],
    ["Hmph", "noise_only"],
    ["Um, uh... hmm.", "noise_only"],
    ["Thanks for watching!", "hallucination"],
    ["Thank you for watching.", "hallucination"],
    ["Please subscribe.", "hallucination"],
    ["Subtitles by the Amara.org community", "hallucination"],
    // MN listen check 2026-11-28 19:5x: German room talk and the STT's German silence hallucination.
    ["Ende der Stimmeingabe. Bis Ende der", "non_english"],
    ["Und jedes Mal, wenn ein Frame sozusagen.", "non_english"],
    ["Kannst du mal pullen?", "non_english"],
    ["Das ist schön.", "non_english"],
  ])("drops %j as %s", (text, reason) => {
    expect(junkReason(text)).toBe(reason);
  });

  // Legitimate student lines that must reach the engine, incl. short answers and real lines from the same logs.
  it.each([
    "Yes.",
    "Yes, yes.",
    "No",
    "Okay.",
    "Mhm.",
    "Mm-hmm.",
    "Uh-huh",
    "Huh?",
    "Oh.",
    "Mm.",
    "Thank you.",
    "Thanks.",
    "20",
    "Twenty?",
    "Pain?",
    "And alcohol.",
    "Okay, thank",
    "Do you smoke?",
    "Hello, I'm Lukas, your medical student. When did your chest pain start?",
    "``` Do you have blood in your shit? Wow!",
    "... What does your diet look like?",
    "Um... Do you have any medical conditions or medications you are currently using?",
    "Morning! . 테스트",
    "I see; and when did it start?",
    "Do you take 5mg/day of ramipril?",
    'He said "stop" (twice).',
    "Hello Okay.",
    "",
  ])("keeps %j", (text) => {
    expect(junkReason(text)).toBeUndefined();
  });

  it("lets short real-word noise through: without STT confidence it looks like an answer (documented limit)", () => {
    for (const text of ["Horse", "This love", "Ribbons on a trip.", "Electric. I only have two minutes."]) {
      expect(junkReason(text)).toBeUndefined();
    }
  });
});

describe("sttJunkFilterEnabled (#98)", () => {
  it("is on by default and for 1 / on / true", () => {
    for (const v of [undefined, "", " ", "1", "on", "TRUE"]) expect(sttJunkFilterEnabled({ STT_JUNK_FILTER: v })).toBe(true);
  });

  it("is off for 0 / off / false", () => {
    for (const v of ["0", "off", "False"]) expect(sttJunkFilterEnabled({ STT_JUNK_FILTER: v })).toBe(false);
  });

  it("warns and stays on for anything else", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(sttJunkFilterEnabled({ STT_JUNK_FILTER: "maybe" })).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Invalid STT_JUNK_FILTER"));
  });
});

/**
 * A speech event with one alternative.
 * @param type Event type.
 * @param text Transcript text.
 * @returns The event.
 */
function ev(type: stt.SpeechEventType, text: string): stt.SpeechEvent {
  return { type, alternatives: [{ text, language: "en" as stt.SpeechData["language"], startTime: 0, endTime: 0, confidence: 1 }] };
}

/**
 * A finite stream of items.
 * @param items Items in order.
 * @returns The stream.
 */
function streamOf<T>(items: T[]): ReadableStream<T> {
  return new ReadableStream<T>({
    start(c) {
      for (const i of items) c.enqueue(i);
      c.close();
    },
  });
}

describe("filterJunkTranscripts (#98)", () => {
  it("drops junk finals only; interims, other events and good finals pass in order", async () => {
    const T = stt.SpeechEventType;
    const input: (stt.SpeechEvent | string)[] = [
      { type: T.START_OF_SPEECH },
      ev(T.INTERIM_TRANSCRIPT, '");'),
      ev(T.FINAL_TRANSCRIPT, '");'),
      { type: T.END_OF_SPEECH },
      ev(T.FINAL_TRANSCRIPT, "Yes."),
      ev(T.FINAL_TRANSCRIPT, "Uh"),
      "...",
      "Any fever?",
    ];
    const dropped: [string, string][] = [];
    const out: (stt.SpeechEvent | string)[] = [];
    for await (const e of filterJunkTranscripts(streamOf(input), (r, t) => dropped.push([r, t]))) out.push(e);
    expect(out).toEqual([input[0], input[1], input[3], input[4], "Any fever?"]);
    expect(dropped).toEqual([
      ["no_words", '");'],
      ["noise_only", "Uh"],
      ["no_words", "..."],
    ]);
  });

  it("cancelling the filtered stream cancels the source", async () => {
    let cancelled = false;
    const source = new ReadableStream<stt.SpeechEvent | string>({
      pull() {
        return new Promise(() => {});
      },
      cancel() {
        cancelled = true;
      },
    });
    await filterJunkTranscripts(source, () => {}).cancel();
    expect(cancelled).toBe(true);
  });
});

describe("prompt echo (#98)", () => {
  const PROMPT =
    "A medical student takes a patient's history in a doctor's office: chest pain, cough, fever, breathing, " +
    "medication, allergies, smoking, alcohol, family history, work, sleep, diet.";

  it("drops the echoed prompt, and a large part of it, with reason prompt_echo", () => {
    expect(junkReason(PROMPT, PROMPT)).toBe("prompt_echo");
    expect(junkReason("A medical student takes a patient's history in a doctor's office.", PROMPT)).toBe("prompt_echo");
    expect(junkReason(`${PROMPT} Thank you.`, PROMPT)).toBe("prompt_echo");
  });

  it("keeps real answers and short overlaps, and does nothing without a prompt", () => {
    expect(junkReason("Do you have any allergies?", PROMPT)).toBeUndefined();
    expect(junkReason("Any chest pain?", PROMPT)).toBeUndefined();
    expect(junkReason(PROMPT)).toBeUndefined();
  });

  it("does not drop real speech that merely overlaps a short custom prompt or a short question (cold review of #98)", () => {
    expect(junkReason("Any medical history in your family?", "medical history")).toBeUndefined();
    expect(junkReason("Chest pain, cough, fever?", PROMPT)).toBeUndefined();
    expect(
      junkReason("A medical student takes a patient's history in a doctor's office: chest pain, cough, fever, breathing, medication, allergies, smoking, alcohol, family history, work, sleep, diet.", PROMPT),
    ).toBe("prompt_echo");
  });

  it("filterJunkTranscripts drops the echoed final and logs the reason", async () => {
    const mk = (text: string): stt.SpeechEvent => ev(stt.SpeechEventType.FINAL_TRANSCRIPT, text);
    const source = new ReadableStream<stt.SpeechEvent | string>({
      start(c) {
        c.enqueue(mk(PROMPT));
        c.enqueue(mk("Hello, how are you?"));
        c.close();
      },
    });
    const drops: string[] = [];
    const out: unknown[] = [];
    for await (const ev of filterJunkTranscripts(source, (r) => drops.push(r), PROMPT)) out.push(ev);
    expect(drops).toEqual(["prompt_echo"]);
    expect(out).toHaveLength(1);
  });
});

describe("German detection keeps English (MN, listen check)", () => {
  it.each([
    "Is it bad?",
    "Was it worse on the stairs?",
    "Do you smoke, and how much do you drink?",
    "Okay, and when did it start?",
    "Die? No, I don't think so.",
    "about a freezing.",
    "Is there anything else?",
    "Does it go to your arm or your jaw?",
  ])("keeps %j", (text) => {
    expect(junkReason(text)).toBeUndefined();
  });
});
