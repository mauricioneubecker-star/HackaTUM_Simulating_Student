/**
 * Simple neutral body figure (flat front view, gender-neutral) with optional pain points: a soft
 * pulsing dot on the region and a small callout card (title + bullet items) joined by a line.
 * Front view: the patient's left side is on the viewer's right.
 * Encounter data comes from `patient_body` (CONTRACTS §2 0.3.5) via `markersFromPoints`.
 */
import { useId, type CSSProperties } from "react";
import type { BodyPoint, BodyRegion } from "@vip/shared";

/** One finding shown on the figure. */
export interface BodyMarker {
  id: string;
  region: BodyRegion;
  label: string;
  items: string[];
}

/** Figure coordinate system (SVG viewBox units; app.css uses the same numbers). */
const VIEW_W = 200;
const VIEW_H = 440;

/** Dot position per region and the side of the figure its callout goes to. */
const ANCHORS: Record<BodyRegion, { x: number; y: number; side: "left" | "right" }> = {
  head: { x: 100, y: 38, side: "left" },
  neck: { x: 100, y: 70, side: "left" },
  chest: { x: 110, y: 124, side: "left" },
  abdomen: { x: 100, y: 180, side: "left" },
  pelvis: { x: 100, y: 226, side: "left" },
  back: { x: 100, y: 140, side: "right" },
  right_arm: { x: 49, y: 170, side: "left" },
  left_arm: { x: 151, y: 170, side: "right" },
  right_leg: { x: 81, y: 330, side: "left" },
  left_leg: { x: 119, y: 330, side: "right" },
};

/** Torso, hips and legs as one symmetric outline (viewBox units). */
const TRUNK =
  "M100 76 L88 77 Q70 79 60 87 Q51 93 53 106 C57 132 66 168 68 190 C69 205 64 218 64 232 " +
  "C63 290 70 350 74 404 Q73 418 67 423 Q66 427 74 427 L89 427 Q93 426 92 416 C91 360 96 300 98 246 " +
  "Q100 240 102 246 C104 300 109 360 108 416 Q107 426 111 427 L126 427 Q134 427 133 423 Q127 418 126 404 " +
  "C130 350 137 290 136 232 C136 218 131 205 132 190 C134 168 143 132 147 106 Q149 93 140 87 Q130 79 112 77 Z";
const ARM_RIGHT = "M58 90 C46 96 44 118 42 148 C40 180 36 210 34 234 L46 236 C49 210 54 180 58 152 C60 136 63 122 64 112 Z";
const ARM_LEFT =
  "M142 90 C154 96 156 118 158 148 C160 180 164 210 166 234 L154 236 C151 210 146 180 142 152 C140 136 137 122 136 112 Z";

/**
 * Where the figure sits in its stage: next to the callouts when all of them are on one side
 * (more room for their text), centred otherwise.
 * @param points The points shown.
 * @returns "right" (callouts left), "left" (callouts right) or "center".
 */
function figureAlign(points: BodyMarker[]): "left" | "right" | "center" {
  const sides = new Set(points.map((p) => ANCHORS[p.region].side));
  if (sides.size !== 1) return "center";
  return sides.has("left") ? "right" : "left";
}

const REGION_TEXT: Record<BodyRegion, string> = {
  head: "head",
  neck: "neck",
  chest: "chest",
  abdomen: "abdomen",
  pelvis: "pelvis",
  back: "back",
  left_arm: "left arm",
  right_arm: "right arm",
  left_leg: "left leg",
  right_leg: "right leg",
};

/**
 * Turn the `patient_body` points into markers: one callout per region, titled with the region, listing the
 * patient's felt wordings. The marker id is the region (a `patient_body` list has one point per region).
 * @param points Points of the latest `patient_body` event.
 * @returns Markers for BodyView.
 */
export function markersFromPoints(points: readonly BodyPoint[]): BodyMarker[] {
  return points.map((p) => {
    const text = REGION_TEXT[p.region];
    return { id: p.region, region: p.region, label: text.charAt(0).toUpperCase() + text.slice(1), items: p.felt };
  });
}

/**
 * Render the body figure with its points.
 * @param props.points Findings to show; empty shows the figure with a hint line.
 * @returns The figure.
 */
export function BodyView({ points }: { points: BodyMarker[] }) {
  const gradient = `${useId().replace(/[^A-Za-z0-9_-]/g, "")}-body`;
  const align = figureAlign(points);
  const aspect = { left: "xMinYMid meet", right: "xMaxYMid meet", center: "xMidYMid meet" }[align];
  return (
    <figure className="body-view">
      <div className="body-view__stage" data-align={align}>
        <svg
          className="body-view__figure"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio={aspect}
          role="img"
          aria-label={points.length ? `Body figure with ${points.length} marked finding(s)` : "Body figure"}
        >
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="body-view__shade-top" />
              <stop offset="1" className="body-view__shade-bottom" />
            </linearGradient>
          </defs>
          <g className="body-view__silhouette" fill={`url(#${gradient})`}>
            <rect x="89" y="58" width="22" height="26" rx="6" />
            <ellipse cx="100" cy="38" rx="24" ry="29" />
            <path d={ARM_RIGHT} />
            <path d={ARM_LEFT} />
            <ellipse cx="40" cy="248" rx="8" ry="12" />
            <ellipse cx="160" cy="248" rx="8" ry="12" />
            <path d={TRUNK} />
          </g>
          {points.map((p) => {
            const a = ANCHORS[p.region];
            return (
              <g key={p.id} className="body-view__point" data-point-marker={p.id}>
                <circle className="body-view__halo" cx={a.x} cy={a.y} r="16" />
                <circle className="body-view__pulse" cx={a.x} cy={a.y} r="9" />
                <circle className="body-view__dot" cx={a.x} cy={a.y} r="6" />
              </g>
            );
          })}
        </svg>
        {points.map((p) => {
          const a = ANCHORS[p.region];
          return (
            <div
              key={p.id}
              role="note"
              aria-label={`${p.label} (${REGION_TEXT[p.region]})`}
              className={`callout callout--${a.side}`}
              // Anchor in figure units; app.css (.callout) turns it into a position beside the dot.
              style={{ "--x": a.x, "--y": a.y } as CSSProperties}
            >
              <p className="callout__title">{p.label}</p>
              <ul className="callout__items">
                {p.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      {points.length === 0 && <figcaption className="body-view__hint">Findings appear here during the interview.</figcaption>}
    </figure>
  );
}
