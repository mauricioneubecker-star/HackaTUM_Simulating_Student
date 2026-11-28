/**
 * Dev-only look previews for the sign-off (never in the production bundle, see main.tsx):
 * `?preview=encounter`, `?preview=encounter&pain=1`, the voice layout
 * `?preview=encounter&call=joining|listening|thinking|speaking[&mic=on|off|pending|blocked]`,
 * the picker's mode choice `?preview=picker&voice=available|unavailable` and `?preview=end`.
 * Sample content only.
 */
import type { ReactNode } from "react";
import type { CaseSummary, SessionMode } from "@vip/shared";
import { BodyView, type BodyPoint } from "../components/BodyView.js";
import { CallBar, type MicState } from "../components/CallBar.js";
import { Composer } from "../components/Composer.js";
import { DoorNote } from "../components/DoorNote.js";
import { EndScreen } from "../components/EndScreen.js";
import { InterviewHeader } from "../components/InterviewHeader.js";
import { PatientView } from "../components/PatientView.js";
import { Picker } from "../components/Picker.js";
import { Transcript } from "../components/Transcript.js";
import { AppShell } from "../components/layout/AppShell.js";
import { EncounterLayout } from "../components/layout/EncounterLayout.js";
import type { VoiceOffer } from "../state/mode.js";
import type { Activity, TranscriptLine } from "../state/session.js";

const NAME = "Sample Patient";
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

const PAIN: BodyPoint[] = [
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

/**
 * Encounter screen with sample content: the text layout, or the voice layout with the call bar.
 * @param props.pain Show the sample pain point.
 * @param props.call Agent state of the voice layout, or null for the text layout.
 * @param props.mic Microphone state of the voice layout.
 * @returns The preview screen.
 */
function EncounterPreview({ pain, call, mic }: { pain: boolean; call: CallPreview | null; mic: MicState }) {
  const activity: Activity = call ?? "listening";
  const lines = call ? CALL_LINES[call] : LINES.slice(1);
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
        patient={<PatientView emotion={null} speaking={call === "speaking"} />}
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
 * @returns The preview screen.
 */
function PickerPreview({ offer }: { offer: VoiceOffer }) {
  const mode: SessionMode = offer === "available" ? "voice" : "text";
  return (
    <AppShell active="cases" interviewEnabled={false}>
      <Picker
        cases={SAMPLE_CASES}
        health={null}
        debug={false}
        onDebugChange={noop}
        mode={mode}
        onModeChange={noop}
        voiceOffer={offer}
        onStart={noop}
      />
    </AppShell>
  );
}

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
      return <EncounterPreview pain={params.get("pain") === "1"} call={call} mic={mic} />;
    }
    case "picker":
      return <PickerPreview offer={oneOf(params.get("voice"), ["available", "unavailable"] as const) ?? "hidden"} />;
    case "end":
      return (
        <AppShell active="cases" interviewEnabled={false}>
          <EndScreen lines={LINES} patientName={NAME} onNew={noop} />
        </AppShell>
      );
    default:
      return null;
  }
}
