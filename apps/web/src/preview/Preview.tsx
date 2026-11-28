/**
 * Dev-only look previews for the sign-off (never in the production bundle, see main.tsx):
 * `?preview=encounter`, `?preview=encounter&pain=1` and `?preview=end`. Sample content only.
 */
import type { ReactNode } from "react";
import { BodyView, type BodyMarker } from "../components/BodyView.js";
import { Composer } from "../components/Composer.js";
import { DoorNote } from "../components/DoorNote.js";
import { EndScreen } from "../components/EndScreen.js";
import { InterviewHeader } from "../components/InterviewHeader.js";
import { PatientView } from "../components/PatientView.js";
import { Transcript } from "../components/Transcript.js";
import { AppShell } from "../components/layout/AppShell.js";
import { EncounterLayout } from "../components/layout/EncounterLayout.js";
import type { TranscriptLine } from "../state/session.js";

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

const PAIN: BodyMarker[] = [
  { id: "sample-chest", region: "chest", label: "Chest", items: ["Tightness", "Since six weeks", "Comes on with exertion"] },
];

/**
 * Do nothing (preview buttons have no effect).
 * @returns Nothing.
 */
function noop(): void {}

/**
 * Encounter screen with sample content.
 * @param props.pain Show the sample pain point.
 * @returns The preview screen.
 */
function EncounterPreview({ pain }: { pain: boolean }) {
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
        header={<InterviewHeader status="In progress · History-taking" onEnd={noop} />}
        patient={<PatientView emotion={null} speaking={false} />}
        transcript={<Transcript lines={LINES.slice(1)} patientName={NAME} />}
        composer={<Composer disabled={false} onSend={() => true} />}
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
    case "encounter":
      return <EncounterPreview pain={params.get("pain") === "1"} />;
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
