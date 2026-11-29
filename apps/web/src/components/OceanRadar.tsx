/**
 * Pentagon radar of the five OCEAN scores (#219): hand-rolled SVG, no chart library. T-scores 20 to 80 map to the radius, the
 * average ring (50) is drawn emphasised, and an optional second profile (for example the drawn one while a pin is shown) is
 * outlined for comparison. The aria-label lists all five scores, so the chart is not the only carrier of the numbers.
 */
import type { CaseFactoryOcean } from "@vip/shared";

export interface OceanRadarProps {
  ocean: CaseFactoryOcean;
  /** A second profile drawn as a dashed outline (e.g. the drawn personality next to a pinned one). */
  compare?: CaseFactoryOcean;
  /** Side length in px (default 180; the preview uses 280, the result card 150). */
  size?: number;
}

type Dim = keyof CaseFactoryOcean;

/** Axes clockwise from the top. */
const AXES: { dim: Dim; label: string; name: string }[] = [
  { dim: "O", label: "O", name: "Openness" },
  { dim: "C", label: "C", name: "Conscientiousness" },
  { dim: "E", label: "E", name: "Extraversion" },
  { dim: "A", label: "A", name: "Agreeableness" },
  { dim: "N", label: "N", name: "Neuroticism" },
];

const MIN = 20;
const MAX = 80;

/**
 * Point of a score on an axis.
 * @param i Axis index (0 = top, clockwise).
 * @param score T-score (clamped to 20..80).
 * @param radius Radius of the 80 ring in px.
 * @param c Centre x coordinate.
 * @param cy Centre y coordinate (default: same as `c`).
 * @returns `x,y` as a string.
 */
export function radarPoint(i: number, score: number, radius: number, c: number, cy: number = c): string {
  const t = (Math.min(MAX, Math.max(MIN, score)) - MIN) / (MAX - MIN);
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / AXES.length;
  return `${(c + Math.cos(a) * radius * t).toFixed(1)},${(cy + Math.sin(a) * radius * t).toFixed(1)}`;
}

/**
 * Closed polygon of a profile.
 * @param o Scores.
 * @param radius Radius of the 80 ring.
 * @param c Centre x coordinate.
 * @param cy Centre y coordinate.
 * @returns SVG `points` value.
 */
function polygon(o: CaseFactoryOcean, radius: number, c: number, cy: number): string {
  return AXES.map((a, i) => radarPoint(i, o[a.dim], radius, c, cy)).join(" ");
}

/**
 * Text listing the five scores, for the aria-label.
 * @param o Scores.
 * @returns e.g. "Openness 62, Conscientiousness 48, ...".
 */
function scoreList(o: CaseFactoryOcean): string {
  return AXES.map((a) => `${a.name} ${o[a.dim]}`).join(", ");
}

/**
 * The radar.
 * @param props See OceanRadarProps.
 * @returns An SVG with role `img`.
 */
export function OceanRadar({ ocean, compare, size = 180 }: OceanRadarProps) {
  const c = size / 2;
  // The pentagon's lower vertices sit at 0.81 of the radius: the centre moves up a little and the canvas is shorter, so there is no empty band below.
  const height = Math.round(size * 0.9);
  const cy = c - size * 0.03;
  const radius = size / 2 - 34; // room for the axis labels (letter and score)
  const ring = (score: number): string => AXES.map((_, i) => radarPoint(i, score, radius, c, cy)).join(" ");
  const label = `Personality scores (T-scores, 50 is average): ${scoreList(ocean)}.${compare ? ` Compared with: ${scoreList(compare)}.` : ""}`;
  return (
    <svg className="ocean-radar" width={size} height={height} viewBox={`0 0 ${size} ${height}`} role="img" aria-label={label}>
      <polygon className="ocean-radar__ring" points={ring(MAX)} fill="none" stroke="currentColor" strokeOpacity="0.25" />
      <polygon className="ocean-radar__ring ocean-radar__ring--mean" points={ring(50)} fill="none" stroke="currentColor" strokeOpacity="0.6" strokeDasharray="3 3" data-testid="ocean-radar-50" />
      {AXES.map((a, i) => {
        const [x2, y2] = radarPoint(i, MAX, radius, c, cy).split(",");
        return <line key={a.dim} x1={c} y1={cy} x2={x2} y2={y2} stroke="currentColor" strokeOpacity="0.2" />;
      })}
      {compare ? <polygon className="ocean-radar__compare" points={polygon(compare, radius, c, cy)} fill="none" stroke="currentColor" strokeOpacity="0.7" strokeDasharray="4 3" strokeWidth="1.5" /> : null}
      <polygon className="ocean-radar__shape" points={polygon(ocean, radius, c, cy)} fill="var(--c-accent, #3456d1)" fillOpacity="0.25" stroke="var(--c-accent, #3456d1)" strokeWidth="2" />
      {AXES.map((a, i) => {
        const [x, y] = radarPoint(i, MAX + 13, radius, c, cy).split(",");
        const anchor = Number(x) < c - 4 ? "end" : Number(x) > c + 4 ? "start" : "middle";
        return (
          <text key={a.dim} x={x} y={y} textAnchor={anchor} dominantBaseline="central" fontSize={size >= 240 ? 14 : 11} fontWeight="600" fill="currentColor">
            <title>{`${a.name}: ${ocean[a.dim]}`}</title>
            {`${a.label} ${ocean[a.dim]}`}
          </text>
        );
      })}
    </svg>
  );
}
