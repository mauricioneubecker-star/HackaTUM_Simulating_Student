/**
 * The only component that renders the patient (brief §5, README §9 avatar-ready). Stage 1: a
 * stylised SVG face in front of a consultation-room backdrop, filling the 16:9 patient frame.
 * The face is neutral until the emotion mapping (`faceParams`) arrives; a live avatar video
 * (`avatarTrack`) will take this same frame.
 */
import { useId } from "react";
import type { TrackReference } from "@livekit/components-react";
import type { EmotionLabel } from "@vip/shared";

export interface PatientViewProps {
  /** Latest `patient_emotion`, or null before the first one (neutral face). */
  emotion: { label: EmotionLabel; intensity: number } | null;
  /** The patient is talking (mouth animation). */
  speaking: boolean;
  /** Video of an avatar participant; reserved for the avatar stage, not rendered yet. */
  avatarTrack?: TrackReference;
}

/**
 * Render the patient.
 * @param props See PatientViewProps.
 * @returns The patient view.
 */
export function PatientView({ emotion, speaking }: PatientViewProps) {
  // useId output can contain characters that break url(#…) references.
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const eyeL = `${uid}-eye-l`;
  const eyeR = `${uid}-eye-r`;
  return (
    <div
      className="patient-view"
      data-emotion={emotion?.label ?? "neutral"}
      data-speaking={speaking ? "true" : "false"}
    >
      <div className="patient-view__room" aria-hidden="true">
        <span className="patient-view__window" />
        <span className="patient-view__cabinet" />
      </div>
      <svg
        className={speaking ? "face is-speaking" : "face"}
        viewBox="0 0 200 200"
        role="img"
        aria-label="Patient"
        preserveAspectRatio="xMidYMax meet"
      >
        <defs>
          <clipPath id={eyeL}>
            <ellipse cx="82" cy="94" rx="10" ry="7" />
          </clipPath>
          <clipPath id={eyeR}>
            <ellipse cx="118" cy="94" rx="10" ry="7" />
          </clipPath>
        </defs>
        <g className="face__body">
          <path className="face__neck" d="M85 126 L85 160 Q100 170 115 160 L115 126 Z" />
          <path className="face__shirt" d="M10 230 C14 180 54 160 100 158 C146 160 186 180 190 230 Z" />
          <path className="face__collar" d="M82 159 L100 178 L118 159" />
        </g>
        <g className="face__head">
          <ellipse className="face__ear" cx="59.5" cy="99" rx="7" ry="11" />
          <ellipse className="face__ear" cx="140.5" cy="99" rx="7" ry="11" />
          <ellipse className="face__skin" cx="100" cy="96" rx="41" ry="50" />
          <path
            className="face__hair"
            d="M60 94 C57 63 75 43 100 43 C125 43 143 63 140 94 C138.5 88 137 80 134 74 C131 66 126 61 121 60 C114 62 107 58 100 58.5 C93 58 86 62 79 60 C74 61 69 66 66 74 C63 80 61.5 88 60 94 Z"
          />
          <g clipPath={`url(#${eyeL})`}>
            <ellipse className="face__sclera" cx="82" cy="94" rx="10" ry="7" />
            <circle className="face__iris" cx="82" cy="94.5" r="4.7" />
            <circle className="face__glint" cx="83.7" cy="92.8" r="1.15" />
            <path className="face__lid-skin" d="M68 72 H96 V91 Q82 86 68 91 Z" />
            <path className="face__lash" d="M68 91 Q82 86 96 91" />
            <rect className="face__lid-skin face__blink" x="70" y="86" width="24" height="16" />
          </g>
          <g clipPath={`url(#${eyeR})`}>
            <ellipse className="face__sclera" cx="118" cy="94" rx="10" ry="7" />
            <circle className="face__iris" cx="118" cy="94.5" r="4.7" />
            <circle className="face__glint" cx="119.7" cy="92.8" r="1.15" />
            <path className="face__lid-skin" d="M104 72 H132 V91 Q118 86 104 91 Z" />
            <path className="face__lash" d="M104 91 Q118 86 132 91" />
            <rect className="face__lid-skin face__blink" x="106" y="86" width="24" height="16" />
          </g>
          <path className="face__brow" d="M72 80 Q81 75.5 91 78" />
          <path className="face__brow" d="M109 78 Q119 75.5 128 80" />
          <path className="face__nose" d="M101 97 Q99 108 95 113 Q99 116 105 114" />
          <path className="face__mouth" d="M85 126 Q100 128 115 126 Q100 129 85 126 Z" />
          <ellipse className="face__talk" cx="100" cy="127" rx="8" ry="5" />
        </g>
      </svg>
    </div>
  );
}
