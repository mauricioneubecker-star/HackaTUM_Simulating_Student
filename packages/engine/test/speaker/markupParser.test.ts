import { describe, expect, it } from "vitest";
import type { EmotionTag } from "@vip/shared";
import { createMarkupParser } from "../../src/speaker/markupParser.js";

const ALLOWED: EmotionTag[] = ["sighs", "hesitates", "laughs_nervously"];

const FIXTURES = [
  "[sighs] Okay. It's like a tight band round my chest.{F-pain} Goes away if I rest.",
  "Not really. {F-smoking} Twenty a day, for thirty years.{F-smoking} [hesitates] Why?",
  "[laughs nervously] Dr. Smith said so. I'm fine.{I-idea}",
  "Hello {F-a}  there.   Fine [unknown] then {oops} and [x",
  "I take 5 [mg] ramipril, {F-med-bp} yes.",
  "Plain text without any markup at all",
  "A very long bracket [aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa] stays literal. {F-x",
  // review #2: multi-id / spaced braces, glued markup, "No.", trailing space
  "No. Not that.{F-a, F-b}Yes, it hurts.{ I-idea }[sighs]Well{F-c}.  ",
];

/** Runs a parser over text split into the given chunks. */
function run(chunks: string[]) {
  const p = createMarkupParser(ALLOWED);
  let out = "";
  for (const c of chunks) out += p.push(c);
  out += p.end();
  return { out, sentences: p.sentences(), warnings: p.warnings };
}

describe("markupParser", () => {
  it("strips tags and refs and attaches them to sentences", () => {
    const r = run([FIXTURES[0]!]);
    expect(r.out).toBe("Okay. It's like a tight band round my chest. Goes away if I rest.");
    expect(r.sentences.map((s) => s.text)).toEqual(["Okay.", "It's like a tight band round my chest.", "Goes away if I rest."]);
    expect(r.sentences[0]!.tags).toEqual(["sighs"]);
    expect(r.sentences[1]!.refs).toEqual(["F-pain"]);
  });

  it("never emits a leading space and collapses double spaces", () => {
    expect(run(["[sighs]   Well,  okay."]).out).toBe("Well, okay.");
  });

  it("normalises 'laughs nervously' and drops unknown tags with a warning", () => {
    const r = run(["[laughs nervously] Hi. [winces] Ouch."]);
    expect(r.sentences[0]!.tags).toEqual(["laughs_nervously"]);
    expect(r.out).toBe("Hi. Ouch.");
    expect(r.warnings).toHaveLength(1);
  });

  it("drops an unclosed { at the end (review #2: no trailing space)", () => {
    expect(run(["Fine. {F-pa"]).out).toBe("Fine.");
    expect(run(["Fine.  "]).out).toBe("Fine.");
  });

  it("#122: an id after the second sentence of a two-sentence fact still confirms the release (#55)", () => {
    const r = run(["It started on Monday. It comes in the evenings.{F-pain} Fine."]);
    expect(r.out).toBe("It started on Monday. It comes in the evenings. Fine.");
    expect(r.sentences.map((s) => s.refs)).toEqual([[], ["F-pain"], []]);
  });

  it("review #2: multi-id and spaced braces are stripped and every id becomes a ref", () => {
    const r = run(["Twenty a day, and a bottle most evenings.{F-smoking, F-alcohol} Fine.{ F-a } Ok. { I-idea }"]);
    expect(r.out).toBe("Twenty a day, and a bottle most evenings. Fine. Ok.");
    expect(r.sentences.map((s) => s.refs)).toEqual([["F-smoking", "F-alcohol"], ["F-a"], ["I-idea"]]);
  });

  it("review #2: 'No.' ends a sentence", () => {
    const r = run(["No. Not that I've noticed."]);
    expect(r.sentences.map((s) => s.text)).toEqual(["No.", "Not that I've noticed."]);
  });

  it("review #2: stripped markup between two words leaves one space, none before punctuation", () => {
    const r = run(["It hurts.{F-a}Yes. Out of puff{F-b}."]);
    expect(r.out).toBe("It hurts. Yes. Out of puff.");
    expect(r.sentences.map((s) => s.text)).toEqual(["It hurts.", "Yes.", "Out of puff."]);
    expect(r.sentences.map((s) => s.refs)).toEqual([["F-a"], [], ["F-b"]]);
    const t = run(["Hi.[sighs]Okay."]);
    expect(t.out).toBe("Hi. Okay.");
    expect(t.sentences[1]!.tags).toEqual(["sighs"]);
  });

  it("does not split at Dr.", () => {
    const r = run(["Dr. Smith said so. I'm fine."]);
    expect(r.sentences.map((s) => s.text)).toEqual(["Dr. Smith said so.", "I'm fine."]);
  });

  it("holds back an unclosed bracket until it closes", () => {
    const p = createMarkupParser(ALLOWED);
    expect(p.push("Hello [sig")).toBe("Hello");
    expect(p.push("hs] there")).toBe(" there");
  });

  it("keeps long brackets literal", () => {
    expect(run([FIXTURES[6]!]).out).toContain("[aaaa");
  });

  for (const [n, fixture] of FIXTURES.entries()) {
    it(`fixture ${n}: every split position gives identical clean text and sentences`, () => {
      const whole = run([fixture]);
      for (let i = 0; i <= fixture.length; i++) {
        const split = run([fixture.slice(0, i), fixture.slice(i)]);
        expect(split.out).toBe(whole.out);
        expect(split.sentences).toEqual(whole.sentences);
      }
      const chars = run([...fixture]);
      expect(chars.out).toBe(whole.out);
      expect(chars.sentences).toEqual(whole.sentences);
    });
  }
});

describe("#75 natural pauses: ellipses and dashes", () => {
  /** Sentence texts of a clean string. */
  const sents = (t: string): string[] => {
    const p = createMarkupParser(ALLOWED);
    p.push(t);
    p.end();
    return p.sentences().map((s) => s.text);
  };

  it("keeps … and — inside one sentence", () => {
    expect(sents("Well… it's — it comes and goes. Yes.")).toEqual(["Well… it's — it comes and goes.", "Yes."]);
    expect(sents("Hm… and then — nothing.")).toEqual(["Hm… and then — nothing."]);
  });

  it("does not leave a lone fragment before a capitalised continuation", () => {
    expect(sents("Well... Then it started.")).toEqual(["Well... Then it started."]);
    expect(sents("I… I don't know. It hurts.")).toEqual(["I… I don't know.", "It hurts."]);
  });

  it("still splits a full sentence that ends in an ellipsis from the next one", () => {
    expect(sents("It was Tuesday, I think, maybe... It hurts a lot.")).toEqual(["It was Tuesday, I think, maybe...", "It hurts a lot."]);
  });

  it("is independent of delta splits", () => {
    const text = "Well… it's — it comes and goes.{F-a} Yes.";
    const whole = createMarkupParser(ALLOWED);
    whole.push(text);
    whole.end();
    const chars = createMarkupParser(ALLOWED);
    for (const c of text) chars.push(c);
    chars.end();
    expect(chars.sentences()).toEqual(whole.sentences());
  });
});

describe("invented ref ids (#117)", () => {
  it("never reach the spoken text: {F-1}, {I-1} are stripped like any marker", () => {
    const r = run(["It's tight.{F-1} I think it's a muscle.{I-1}"]);
    expect(r.out).toBe("It's tight. I think it's a muscle.");
    expect(r.out).not.toMatch(/[{}]/);
    // The engine logs them as `unexpected_ref:<id>` (resolveMarked).
    expect(r.sentences.flatMap((s) => s.refs)).toEqual(["F-1", "I-1"]);
  });
});

describe("space before an inline marker (#198)", () => {
  /** All two-way splits plus the char-by-char split of a text. */
  const splits = (text: string): string[][] => [
    [text],
    [...text].map((c) => c),
    ...Array.from({ length: text.length - 1 }, (_, i) => [text.slice(0, i + 1), text.slice(i + 1)]),
  ];

  it("drops the space before punctuation that follows a marker: 'night {F-rest}.' -> 'night.'", () => {
    for (const chunks of splits("I sleep badly at night {F-rest}.")) {
      expect(run(chunks).out).toBe("I sleep badly at night.");
    }
    for (const chunks of splits("Hm, maybe [sighs] , or not {F-a} ! Yes {F-b} ?")) {
      expect(run(chunks).out).toBe("Hm, maybe, or not! Yes?");
    }
  });

  it("keeps a single space when a word follows the marker", () => {
    for (const chunks of splits("At night {F-rest} I wake up.")) {
      expect(run(chunks).out).toBe("At night I wake up.");
    }
  });

  it("keeps a space before punctuation when no marker was there", () => {
    expect(run(["Well , okay."]).out).toBe("Well , okay.");
  });

  it("keeps the ref on the sentence it follows", () => {
    const r = run(["I sleep badly at night {F-rest}."]);
    expect(r.sentences).toHaveLength(1);
    expect(r.sentences[0]!.refs).toEqual(["F-rest"]);
  });
});
