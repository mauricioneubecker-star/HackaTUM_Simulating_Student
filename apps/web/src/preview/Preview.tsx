/**
 * Dev-only look previews for the sign-off (never in the production bundle, see main.tsx):
 * `?preview=encounter`, `?preview=encounter&pain=1`, the voice layout
 * `?preview=encounter&call=joining|listening|thinking|speaking[&mic=on|off|pending|blocked][&long=1]`
 * (`long`: a current subtitle line of several lines), the picker's mode choice
 * `?preview=picker&voice=available|unavailable[&tutor=1]` (tutor: pipeline select), the voice
 * error screens `?preview=error&voice=join|unavailable` and `?preview=end` (`&score=1`: with a sample score card whose
 * quotes carry feedback labels, T-LM16 #211).
 * Face: `?preview=faces` (all emotions at intensity 0, 0.5 and 1) and
 * `?preview=encounter&emotion=<label>&intensity=<0..1>&speaking=1` (combinable with `pain`,
 * `call` and `mic`). Sample content only.
 */
import { Fragment, type CSSProperties, type ReactNode } from "react";
import type { CaseSummary, ScoreCard, SessionMode } from "@vip/shared";
import { BodyView, type BodyMarker } from "../components/BodyView.js";
import { CallBar, type MicState } from "../components/CallBar.js";
import { Composer } from "../components/Composer.js";
import { DoorNote } from "../components/DoorNote.js";
import { EndScreen } from "../components/EndScreen.js";
import { ErrorView } from "../components/ErrorView.js";
import { InterviewHeader } from "../components/InterviewHeader.js";
import { PatientView, type PatientViewProps } from "../components/PatientView.js";
import { Picker } from "../components/Picker.js";
import { Transcript } from "../components/Transcript.js";
import { AppShell } from "../components/layout/AppShell.js";
import { EncounterLayout } from "../components/layout/EncounterLayout.js";
import { EMOTION_LABELS } from "../protocol/parse.js";
import type { VoiceOffer } from "../state/mode.js";
import type { Activity, TranscriptLine } from "../state/session.js";

const NAME = "Sample Patient";

/** `?preview=end&score=1` (T-LM16, #211): a sample score card with feedback labels, good and bad ones. */
const SAMPLE_CARD: ScoreCard = {
  caseId: "sample", personaId: "P-sample", scoredTurns: 9, enough: true, rapportEnd: 0.58,
  note: "Judged from the words in the transcript, not your tone of voice.",
  medical: {
    score: 60,
    missed: [{ id: "F-a", label: "Smoking history", kind: "key_fact", weight: 3, status: "missed", hint: "Ask about smoking." }],
    covered: [
      { id: "F-b", label: "Chest pain", kind: "fact", weight: 1, status: "covered", turn: 2, studentQuote: "Any pain?", patientQuote: "A bit." },
      { id: "F-c", label: "Alcohol use", kind: "key_fact", weight: 3, status: "covered", turn: 7, note: "lie caught at turn 7" },
    ],
  },
  communication: {
    score: 55, rating: "mixed", summary: "Done: the opening. Partly: open questions, emotional cues.",
    items: [
      { id: "opening", label: "Opening", points: 2, max: 2, evidence: [{ turn: 1, student: "Hi, I'm Alex, one of the students.", note: "greeting" }, { turn: 1, student: "What brings you in today?", note: "open question" }] },
      { id: "question_style", label: "Question style", points: 1, max: 2, tip: "Ask one question at a time.", evidence: [{ turn: 2, student: "Tell me about the pain.", note: "open question" }, { turn: 4, student: "Fever? Cough? Any weight loss?", note: "several questions at once" }] },
      { id: "emotional_cues", label: "Responding to emotional cues", points: 1, max: 2, evidence: [{ turn: 5, patient: "I'm scared it's my heart.", student: "That sounds worrying.", note: "responded" }, { turn: 7, patient: "My father died of this.", student: "Do you take any tablets?", note: "missed cue" }] },
      { id: "lay_language", label: "Lay language", points: 1, max: 2, tip: "Say shortness of breath.", evidence: [{ turn: 6, student: "Any dyspnoea on exertion?", note: "dyspnoea, exertion" }] },
    ],
  },
  objectives: [
    {
      id: "obj-pain", text: "explore the chest pain (SOCRATES)", kind: "history", status: "partly", itemIds: ["F-b", "F-a"], turns: [2],
      evidence: [{ turn: 2, student: "Any pain?", patient: "A bit.", note: "Chest pain" }, { turn: 4, student: "Fever? Cough? Any weight loss?", note: "Question style: several questions at once" }],
      reasons: [{ itemId: "F-a", label: "Smoking history", reason: "asked_not_released", turn: 3, detail: "Only a vague answer at turn 3; follow up" }],
    },
  ],
};

/** A score client that answers the sample card at once. */
const SAMPLE_SCORE_API = { getScore: async () => ({ card: SAMPLE_CARD }) };
const DOOR_NOTE = "Adult with chest discomfort. Take a focused history. 8 minutes.";
const T0 = new Date(2026, 10, 28, 10, 21).getTime();
const MIN = 60_000;

const LINES: TranscriptLine[] = [
  { id: "p-0", role: "patient", text: "Morning. Honestly, it's probably nothing.", final: true, at: T0 },
  { id: "s-1", role: "student", text: "Good morning. What brings you in today?", final: true, at: T0 + MIN },
  { id: "p-2", role: "patient", text: "My chest has felt a bit tight lately. My wife made me come.", final: true, at: T0 + MIN },
  { id: "s-3", role: "student", text: "Can you tell me more about the tightness?", final: true, at: T0 + 2 * MIN },
  { id: "p-4", role: "patient", text: "It comes when I climb the stairs. Goes away when I sit down.", final: true, at: T0 + 2 * MIN },
  { id: "s-5", role: "student", text: "How long has this been going on?", final: true, at: T0 + 3 * MIN },
  { id: "p-6", role: "patient", text: "A few weeks, maybe six. I thought it was the weather.", final: true, at: T0 + 3 * MIN },
];

const LONG_LINE =
  "Well, it started maybe six weeks ago. At first only on the stairs at work, then also when I carry the shopping home, and last Sunday even when I walked the dog up the hill behind our house.";

const PAIN: BodyMarker[] = [
  { id: "sample-chest", region: "chest", label: "Chest", items: ["Tightness", "Since six weeks", "Comes on with exertion"] },
];

type CallPreview = "joining" | "listening" | "thinking" | "speaking";
const CALL_PREVIEWS: readonly CallPreview[] = ["joining", "listening", "thinking", "speaking"];
const MIC_PREVIEWS: readonly MicState[] = ["on", "off", "pending", "blocked"];

/**
 * Sample subtitles per agent state: nothing before the patient joined, the student's question
 * while the patient thinks, a patient line still being spoken while it speaks.
 */
const CALL_LINES: Record<CallPreview, TranscriptLine[]> = {
  joining: [],
  listening: LINES.slice(1, 5),
  thinking: LINES.slice(1, 6),
  speaking: [...LINES.slice(1, 6), { ...LINES[6]!, text: "A few weeks, maybe six. I thought it", final: false }],
};

const SAMPLE_CASES: CaseSummary[] = [
  {
    caseId: "sample-case-a",
    setting: "GP",
    doorNote: DOOR_NOTE,
    review: "unreviewed",
    personas: [
      { personaId: "P-a1", name: "Sample Patient", age: 58, sex: "male", style: "sample" },
      { personaId: "P-a2", name: "Other Patient", age: 61, sex: "female", style: "sample" },
    ],
  },
  {
    caseId: "sample-case-b",
    setting: "ED",
    doorNote: "Older adult with fever and cough. Take a focused history. 8 minutes.",
    review: "unreviewed",
    personas: [{ personaId: "P-b1", name: "Third Patient", age: 71, sex: "female", style: "sample" }],
  },
];

/**
 * Do nothing (preview buttons have no effect).
 * @returns Nothing.
 */
function noop(): void {}

/** Face props of a preview. */
type FaceProps = Pick<PatientViewProps, "emotion" | "speaking">;

/**
 * Face props from the query string (`emotion`, `intensity`, `speaking`).
 * @param params URL query parameters.
 * @returns Emotion (null for a missing or unknown label; intensity defaults to 1) and speaking.
 */
function faceFromParams(params: URLSearchParams): FaceProps {
  const label = EMOTION_LABELS.find((l) => l === params.get("emotion"));
  const intensity = Number(params.get("intensity") ?? "1");
  return { emotion: label ? { label, intensity } : null, speaking: params.get("speaking") === "1" };
}

/** Sheet styles (dev preview only, so they stay out of the production stylesheets). */
const SHEET = {
  page: { minHeight: "100vh", padding: 24, background: "var(--c-panel)", color: "var(--c-ink)", fontFamily: "var(--font-sans)" },
  grid: { display: "grid", gridTemplateColumns: "120px repeat(3, minmax(0, 1fr))", gap: 12, alignItems: "center" },
  frame: { position: "relative", aspectRatio: "16 / 9", borderRadius: "var(--r-card)", overflow: "hidden" },
  head: { fontWeight: 700, fontSize: "var(--text-md)" },
} satisfies Record<string, CSSProperties>;

/**
 * All emotion labels at intensity 0, 0.5 and 1, plus a speaking example, for the face review.
 * @returns The preview screen.
 */
function FaceSheet() {
  const levels = [0, 0.5, 1];
  return (
    <main style={SHEET.page}>
      <div style={SHEET.grid}>
        <span />
        {levels.map((i) => (
          <span key={i} style={SHEET.head}>
            intensity {i}
          </span>
        ))}
        {EMOTION_LABELS.map((label) => (
          <Fragment key={label}>
            <span style={SHEET.head}>{label}</span>
            {levels.map((intensity) => (
              <div key={intensity} style={SHEET.frame} data-face={`${label}-${intensity}`}>
                <PatientView emotion={{ label, intensity }} speaking={false} />
              </div>
            ))}
          </Fragment>
        ))}
        <span style={SHEET.head}>speaking</span>
        <div style={SHEET.frame} data-face="speaking">
          <PatientView emotion={null} speaking />
        </div>
      </div>
    </main>
  );
}

/**
 * Encounter screen with sample content: the text layout, or the voice layout with the call bar.
 * @param props.pain Show the sample pain point.
 * @param props.call Agent state of the voice layout, or null for the text layout.
 * @param props.mic Microphone state of the voice layout.
 * @param props.face Emotion and speaking state of the patient; in the voice layout the patient
 *   also speaks while the call state is "speaking".
 * @param props.long Make the newest patient line several lines long.
 * @returns The preview screen.
 */
function EncounterPreview({
  pain,
  call,
  mic,
  face,
  long,
}: {
  pain: boolean;
  call: CallPreview | null;
  mic: MicState;
  face: FaceProps;
  long: boolean;
}) {
  const activity: Activity = call ?? "listening";
  const base = call ? CALL_LINES[call] : LINES.slice(1);
  const lines = long ? [...LINES.slice(1, 6), { ...LINES[6]!, text: LONG_LINE, final: call !== "speaking" }] : base;
  return (
    <AppShell active="interview" interviewEnabled>
      <EncounterLayout
        side={
          <>
            <h2 className="panel__title panel__title--small">Patient information</h2>
            <DoorNote doorNote={DOOR_NOTE} setting="GP" />
            <BodyView points={pain ? PAIN : []} />
          </>
        }
        header={
          <InterviewHeader status={call === "joining" ? "Connecting …" : "In progress · History-taking"} onEnd={noop} />
        }
        patient={
          <PatientView
            emotion={face.emotion}
            speaking={face.speaking || call === "speaking"}
            personaId={new URLSearchParams(window.location.search).get("persona") ?? undefined}
            personaName={NAME}
          />
        }
        {...(call ? { call: <CallBar activity={activity} mic={mic} onToggleMic={noop} onUseText={noop} /> } : {})}
        transcript={<Transcript lines={lines} patientName={NAME} />}
        composer={<Composer disabled={call === "joining"} onSend={() => true} variant={call ? "fallback" : "primary"} />}
      />
    </AppShell>
  );
}

/**
 * Read a query value that must be one of a fixed list.
 * @param value Raw query value.
 * @param allowed Allowed values.
 * @returns The value, or null if it is missing or not allowed.
 */
function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return allowed.find((a) => a === value) ?? null;
}

/**
 * Picker with sample cases and the mode choice in the given state.
 * @param props.offer How voice is offered.
 * @param props.tutor Tutor view (case ids, styles and, with voice, the pipeline select).
 * @returns The preview screen.
 */
function PickerPreview({ offer, tutor }: { offer: VoiceOffer; tutor: boolean }) {
  const mode: SessionMode = offer === "available" ? "voice" : "text";
  return (
    <AppShell active="cases" interviewEnabled={false}>
      <Picker
        cases={SAMPLE_CASES}
        health={null}
        debug={tutor}
        onDebugChange={noop}
        mode={mode}
        onModeChange={noop}
        voiceOffer={offer}
        pipeline={null}
        onPipelineChange={noop}
        onStart={noop}
      />
    </AppShell>
  );
}

/** Messages of the voice error previews (the texts the session controller uses). */
const VOICE_ERRORS = { join: "The patient did not join.", unavailable: "Voice is not available." } as const;

/**
 * Choose the preview for the query string.
 * @param params URL query parameters.
 * @returns The preview element, or null for an unknown preview name.
 */
export function renderPreview(params: URLSearchParams): ReactNode | null {
  switch (params.get("preview")) {
    case "encounter": {
      const call = oneOf(params.get("call"), CALL_PREVIEWS);
      const mic = oneOf(params.get("mic"), MIC_PREVIEWS) ?? (call === "joining" ? "pending" : "on");
      return (
        <EncounterPreview
          pain={params.get("pain") === "1"}
          call={call}
          mic={mic}
          face={faceFromParams(params)}
          long={params.get("long") === "1"}
        />
      );
    }
    case "picker":
      return (
        <PickerPreview
          offer={oneOf(params.get("voice"), ["available", "unavailable"] as const) ?? "hidden"}
          tutor={params.get("tutor") === "1"}
        />
      );
    case "error": {
      const kind = oneOf(params.get("voice"), ["join", "unavailable"] as const) ?? "join";
      return (
        <AppShell active="cases" interviewEnabled={false}>
          <ErrorView message={VOICE_ERRORS[kind]} onRetry={noop} onBack={noop} onTextMode={noop} />
        </AppShell>
      );
    }
    case "faces":
      return <FaceSheet />;
    case "end":
      return (
        <AppShell active="cases" interviewEnabled={false}>
          {params.get("score") === "1" ? (
            <EndScreen lines={LINES} patientName={NAME} onNew={noop} api={SAMPLE_SCORE_API} sessionId="preview" />
          ) : (
            <EndScreen lines={LINES} patientName={NAME} onNew={noop} />
          )}
        </AppShell>
      );
    default:
      return null;
  }
}
