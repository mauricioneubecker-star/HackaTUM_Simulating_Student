/**
 * The only component that renders the patient (brief §5, README §9 avatar-ready). Fallback: a
 * stylised SVG face in front of a consultation-room backdrop, filling the 16:9 patient frame.
 * Brows, lids, mouth and cheeks follow the latest `patient_emotion` through `faceParams`
 * (neutral before the first one); styles/face.css animates the change and the talking mouth.
 * #93: when the voice session has a live avatar (`avatarVideo`, Anam), its video takes the same
 * frame instead: centred, upright, never mirrored or rotated. The avatar's own expression follows
 * the brain's emotion on the agent side (#93 CP2); its audio plays through `<RoomAudioRenderer>`.
 */
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { EmotionLabel } from "@vip/shared";
import { faceParams, facePaths } from "../face/faceParams.js";
import { personaPortrait } from "../personaPortrait.js";
import type { AvatarVideo } from "../voice/transport.js";

export interface PatientViewProps {
  /** Latest `patient_emotion`, or null before the first one (neutral face). */
  emotion: { label: EmotionLabel; intensity: number } | null;
  /** The patient is talking (mouth animation). */
  speaking: boolean;
  /** Video of the live avatar participant (#93); the SVG face when absent. */
  avatarVideo?: AvatarVideo | undefined;
  /** Persona id: without a live avatar, its still portrait is shown instead of the SVG face (when it has one). */
  personaId?: string | undefined;
  /** Persona's name (alt text of the portrait). */
  personaName?: string | undefined;
}

/**
 * The live avatar's video, filling the frame (object-fit cover, centred; styles/face.css).
 * Muted: the avatar's audio is its own track, played by `<RoomAudioRenderer>`.
 * @param props The track to render.
 * @returns The video element.
 */
function AvatarVideoView({ video }: { video: AvatarVideo }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    video.attach(el);
    return () => video.detach(el);
  }, [video]);
  return <video ref={ref} className="patient-view__avatar" autoPlay playsInline muted aria-label="Patient" />;
}

/**
 * Style that lets CSS transition a path between expressions (Chromium and Firefox animate `d`;
 * other browsers use the `d` attribute and snap).
 * @param d Path data.
 * @returns Inline style with the CSS `d` property.
 */
function pathStyle(d: string): CSSProperties {
  return { d: `path("${d}")` };
}

/**
 * Render the patient: the live avatar's video when there is one, else the SVG face.
 * @param props See PatientViewProps.
 * @returns The patient view.
 */
export function PatientView({ emotion, speaking, avatarVideo, personaId, personaName }: PatientViewProps) {
  if (avatarVideo) {
    return (
      <div
        className="patient-view patient-view--avatar"
        data-emotion={emotion?.label ?? "neutral"}
        data-speaking={speaking ? "true" : "false"}
        data-avatar="video"
      >
        <AvatarVideoView video={avatarVideo} />
      </div>
    );
  }
  const src = personaPortrait(personaId);
  if (src) return <PortraitView key={src} src={src} name={personaName} emotion={emotion} speaking={speaking} />;
  return <SvgFace emotion={emotion} speaking={speaking} />;
}

/**
 * The persona's still portrait (no live avatar): a round photo on the room backdrop; a soft ring pulses while the
 * patient talks. The SVG face takes over if the image fails to load.
 * @param props Image URL, name and emotion / speaking state.
 * @returns The portrait, or the SVG face after a load error.
 */
function PortraitView({
  src,
  name,
  emotion,
  speaking,
}: Pick<PatientViewProps, "emotion" | "speaking"> & { src: string; name: string | undefined }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <SvgFace emotion={emotion} speaking={speaking} />;
  return (
    <div
      className="patient-view patient-view--portrait"
      data-emotion={emotion?.label ?? "neutral"}
      data-speaking={speaking ? "true" : "false"}
      data-avatar="portrait"
    >
      <div className="patient-view__room" aria-hidden="true" />
      <img
        className="patient-view__portrait"
        src={src}
        alt={name ?? "Patient"}
        draggable={false}
        onError={() => setFailed(true)}
      />
    </div>
  );
}

/**
 * The stylised SVG face (fallback without a live avatar).
 * @param props Emotion and speaking state.
 * @returns The face in its room.
 */
function SvgFace({ emotion, speaking }: Pick<PatientViewProps, "emotion" | "speaking">) {
  // useId output can contain characters that break url(#…) references.
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const eyeL = `${uid}-eye-l`;
  const eyeR = `${uid}-eye-r`;
  const blush = `${uid}-blush`;
  const mouthClip = `${uid}-mouth`;
  const p = faceParams(emotion?.label ?? null, emotion?.intensity ?? 0);
  const g = facePaths(p);
  const lid: CSSProperties = { transform: `translateY(${g.lidOffset}px)` };
  const cheek: CSSProperties = { opacity: +(p.blush * 0.55).toFixed(3) };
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
          <clipPath id={mouthClip}>
            <path d={g.mouth} style={pathStyle(g.mouth)} className="face__mouth-clip" />
          </clipPath>
          <radialGradient id={blush}>
            <stop className="face__blush-stop" offset="0" />
            <stop className="face__blush-stop face__blush-stop--edge" offset="1" />
          </radialGradient>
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
          <ellipse className="face__cheek" cx="76" cy="112" rx="11" ry="7" fill={`url(#${blush})`} style={cheek} />
          <ellipse className="face__cheek" cx="124" cy="112" rx="11" ry="7" fill={`url(#${blush})`} style={cheek} />
          <g clipPath={`url(#${eyeL})`}>
            <ellipse className="face__sclera" cx="82" cy="94" rx="10" ry="7" />
            <circle className="face__iris" cx="82" cy="94.5" r="4.7" />
            <circle className="face__glint" cx="83.7" cy="92.8" r="1.15" />
            <g className="face__lid" style={lid}>
              <path className="face__lid-skin" d="M68 70 H96 V93 Q82 86 68 93 Z" />
              <path className="face__lash" d="M68 93 Q82 86 96 93" />
            </g>
            <rect className="face__lid-skin face__blink" x="70" y="86" width="24" height="16" />
          </g>
          <ellipse className="face__eye-rim" cx="82" cy="94" rx="10" ry="7" />
          <g clipPath={`url(#${eyeR})`}>
            <ellipse className="face__sclera" cx="118" cy="94" rx="10" ry="7" />
            <circle className="face__iris" cx="118" cy="94.5" r="4.7" />
            <circle className="face__glint" cx="119.7" cy="92.8" r="1.15" />
            <g className="face__lid" style={lid}>
              <path className="face__lid-skin" d="M104 70 H132 V93 Q118 86 104 93 Z" />
              <path className="face__lash" d="M104 93 Q118 86 132 93" />
            </g>
            <rect className="face__lid-skin face__blink" x="106" y="86" width="24" height="16" />
          </g>
          <ellipse className="face__eye-rim" cx="118" cy="94" rx="10" ry="7" />
          <path className="face__brow face__brow--l" d={g.browL} style={pathStyle(g.browL)} />
          <path className="face__brow face__brow--r" d={g.browR} style={pathStyle(g.browR)} />
          <path className="face__nose" d="M101 97 Q99 108 95 113 Q99 116 105 114" />
          <path className="face__mouth" d={g.mouth} style={pathStyle(g.mouth)} />
          <rect
            className="face__teeth"
            clipPath={`url(#${mouthClip})`}
            x={g.teeth.x}
            y={g.teeth.y}
            width={g.teeth.width}
            height={g.teeth.height}
          />
          <path className="face__lips" d={g.mouth} style={pathStyle(g.mouth)} />
          <ellipse className="face__talk" cx="100" cy={g.talk.cy} rx={g.talk.rx} ry={g.talk.ry} />
        </g>
      </svg>
    </div>
  );
}
