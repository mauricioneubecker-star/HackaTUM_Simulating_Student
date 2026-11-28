/**
 * STT junk-turn filter (#98): room noise transcribed as a student turn (`");`, "Uh", "Ты весновок.") is dropped
 * before it reaches the engine. Applied to the cascade's spoken input only (`PatientAgent.sttNode`); typed `lk.chat`
 * never passes the STT node, so it is never filtered.
 *
 * Only final transcripts are checked. A dropped final is what the STT plugin itself does with an empty transcript:
 * LiveKit's audio recognition never sees it, so no user turn, no interruption by it and no engine call follows.
 *
 * Confidence is not used: the OpenAI STT plugin 1.11.0 sets `confidence: 1` on every realtime transcript
 * (`dist/stt.js` `#speechEvent`) and 0 on batch ones, so short real-word junk ("Horse", "Ribbons on a trip") cannot
 * be told from a real short answer and passes. Upstream levers handle that (mic capture, `STT_NOISE_REDUCTION`,
 * `STT_VAD_THRESHOLD`).
 */
import { stt } from "@livekit/agents";
import { ReadableStream } from "node:stream/web";

/** Why a transcript was dropped (logged as `stt_dropped:<reason>`). */
export type JunkReason = "no_words" | "non_latin" | "non_english" | "code_like" | "noise_only" | "hallucination" | "prompt_echo";

/**
 * German function words (MN, 2026-11-28 listen check: the headset mic picked up German talk at the next table and the
 * STT's silence hallucination "Ende der Stimmeingabe", which reached the chat as student turns; the demo is English).
 * None of them is an English word, so English questions never match ("die" and "also" are left out on purpose).
 */
const GERMAN_WORDS = new Set([
  "und", "der", "das", "ist", "nicht", "ich", "wenn", "mal", "ein", "eine", "einen", "sozusagen", "jedes", "jeder",
  "ende", "bis", "auch", "aber", "wir", "sie", "es", "zu", "mit", "auf", "für", "von", "dem", "den", "des", "sich",
  "noch", "schon", "doch", "oder", "wie", "was", "weil", "dass", "hier", "jetzt", "ja", "nein", "genau", "halt",
  "eigentlich", "kannst", "können", "haben", "habe", "hast", "sind", "bin", "wird", "werden", "machen", "gibt",
  "stimmeingabe", "untertitel", "danke", "bitte", "okay", "gut",
]);
/** Words that are also English (or a frequent English answer) and never count as German evidence on their own. */
const ALSO_ENGLISH = new Set(["es", "was", "bin", "okay", "gut", "ja", "den", "hier", "die"]);

/**
 * Sounds that are never a student turn on their own. Backchannels that answer something ("mhm", "uh-huh",
 * "mm-hmm", "huh", "oh", "mm") are deliberately not in the list.
 */
const NOISE_TOKENS = new Set([
  "uh", "uhh", "um", "umm", "uhm", "er", "erm", "hmm", "hmmm", "hm", "hmph", "ah", "ahh", "phew", "tsk", "shh",
  "psst", "pfft",
]);

/** Characters that rarely occur in a transcribed sentence but do in code or markup. */
const CODE_CHARS = /[{}[\]<>()=;`\\|^~_$@#"*/]/gu;

/** Whole-line subtitle / outro phrases STT models hallucinate on noise; never said in a clinical interview. */
const HALLUCINATIONS = [
  /^(thanks?( you)?( so much)? for watching)$/,
  /^(please )?(like and )?subscribe( to (my|our|the) channel)?$/,
  /^subtitles? (by|from) .*$/,
  /^transcribed by .*$/,
  /^.*amara\.org.*$/,
];

/**
 * Lower-case words of a text, punctuation removed.
 * @param text Any text.
 * @returns The words.
 */
function wordsOf(text: string): string[] {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/u).filter(Boolean);
}

/** Minimum word count of the shorter side for a prompt-echo match. */
const MIN_ECHO_WORDS = 6;

/**
 * Whether a transcript is (a large part of) the active STT prompt echoed back, as the model does on near-silence (#98):
 * the transcript has at least 3 words and its word sequence lies inside the prompt's (only when it has at least
 * {@link MIN_ECHO_WORDS} words, so "Chest pain, cough, fever?" survives), or the prompt's lies inside the
 * transcript's (only when the prompt has at least {@link MIN_ECHO_WORDS} words, so a short custom prompt such as
 * "medical history" does not eat real speech).
 * @param text The transcript.
 * @param prompt The active STT prompt.
 * @returns True on an echo.
 */
export function isPromptEcho(text: string, prompt: string): boolean {
  const t = ` ${wordsOf(text).join(" ")} `;
  const p = ` ${wordsOf(prompt).join(" ")} `;
  const tn = t.trim().split(" ").filter(Boolean).length;
  const pn = p.trim().split(" ").filter(Boolean).length;
  if (tn < 3 || pn === 0) return false;
  return (tn >= MIN_ECHO_WORDS && p.includes(t)) || (pn >= MIN_ECHO_WORDS && t.includes(p));
}

/**
 * Whether a transcript is German rather than English: an umlaut or ß, or at least two German-only function words
 * making up at least a third of the words ("Und jedes Mal, wenn ein Frame sozusagen." → German; "Is it bad?" → not).
 * @param text The transcript.
 * @returns True if it reads as German.
 */
export function isGerman(text: string): boolean {
  if (/[äöüß]/i.test(text)) return true;
  const words = wordsOf(text);
  const german = words.filter((w) => GERMAN_WORDS.has(w) && !ALSO_ENGLISH.has(w)).length;
  return german >= 2 && german / words.length >= 1 / 3;
}

/**
 * Classify one final transcript.
 * Rules, in order: no letter or digit at all (`");`, "...", "```") → `no_words`; letters but no Latin letter or
 * digit ("Ты весновок.", the demo is English and the STT language is "en") → `non_latin`; German (room talk, the
 * "Ende der Stimmeingabe" hallucination; see {@link isGerman}) → `non_english`; at least two code or markup
 * characters making up 30 % or more of letters + those characters (`</s>`, `console.log("");`) → `code_like`; every
 * word a noise sound ("Uh", ". Phew.", "Um, hmm") → `noise_only`; a known subtitle outro ("Thanks for watching!") →
 * `hallucination`. Everything else passes, including one-word answers ("Yes.", "No", "Okay", "Mhm", "Twenty?", "20").
 * A transcript that echoes the active STT prompt (`prompt`) → `prompt_echo`, checked first.
 * @param text The transcript.
 * @param prompt The active STT prompt, if one is sent (`STT_PROMPT`).
 * @returns The reason to drop it, or undefined to keep it (empty text is kept: LiveKit ignores it anyway).
 */
export function junkReason(text: string, prompt?: string): JunkReason | undefined {
  const t = text.trim();
  if (!t) return undefined;
  if (prompt && isPromptEcho(t, prompt)) return "prompt_echo";
  if (!/[\p{L}\p{N}]/u.test(t)) return "no_words";
  if (!/[\p{Script=Latin}\p{N}]/u.test(t)) return "non_latin";
  if (isGerman(t)) return "non_english";
  const code = t.match(CODE_CHARS)?.length ?? 0;
  const letters = t.match(/\p{L}/gu)?.length ?? 0;
  if (code >= 2 && code / (code + letters) >= 0.3) return "code_like";
  const words = t
    .toLowerCase()
    .split(/[\s,.!?;:…]+/u)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
  if (words.length > 0 && words.every((w) => NOISE_TOKENS.has(w))) return "noise_only";
  const line = words.join(" ");
  if (HALLUCINATIONS.some((re) => re.test(line))) return "hallucination";
  return undefined;
}

/**
 * Read `STT_JUNK_FILTER` (default on). `1`/`on`/`true` = on, `0`/`off`/`false` = off; anything else warns and keeps
 * the default, so a typo never stops a session.
 * @param env Environment.
 * @returns Whether the filter is on.
 */
export function sttJunkFilterEnabled(env: Record<string, string | undefined>): boolean {
  const raw = env.STT_JUNK_FILTER?.trim().toLowerCase();
  if (!raw || ["1", "on", "true"].includes(raw)) return true;
  if (["0", "off", "false"].includes(raw)) return false;
  console.warn("Invalid STT_JUNK_FILTER; expected 1 or 0. Using default 1 (on).");
  return true;
}

/**
 * The transcript text of an STT node output element, if it is a final transcript.
 * @param ev A speech event or a plain string (LiveKit treats a string as a final transcript).
 * @returns The text, or undefined for every other event.
 */
function finalText(ev: stt.SpeechEvent | string): string | undefined {
  if (typeof ev === "string") return ev;
  if (ev.type !== stt.SpeechEventType.FINAL_TRANSCRIPT) return undefined;
  return ev.alternatives?.[0]?.text;
}

/**
 * Drop junk final transcripts from an STT node's output stream; every other event passes unchanged and in order.
 * Cancelling the returned stream cancels the source.
 * @param source Output of `Agent.default.sttNode`.
 * @param onDrop Called for each dropped transcript with its reason and text.
 * @param prompt The active STT prompt, if any: transcripts echoing it are dropped as `prompt_echo`.
 * @returns The filtered stream.
 */
export function filterJunkTranscripts(
  source: ReadableStream<stt.SpeechEvent | string>,
  onDrop: (reason: JunkReason, text: string) => void,
  prompt?: string,
): ReadableStream<stt.SpeechEvent | string> {
  const reader = source.getReader();
  return new ReadableStream<stt.SpeechEvent | string>({
    async pull(controller) {
      for (;;) {
        const r = await reader.read();
        if (r.done) {
          controller.close();
          return;
        }
        const text = finalText(r.value);
        const reason = text === undefined ? undefined : junkReason(text, prompt);
        if (!reason || text === undefined) {
          controller.enqueue(r.value);
          return;
        }
        onDrop(reason, text);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
