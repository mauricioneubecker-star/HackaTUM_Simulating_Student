/** Small inline stroke icons (no icon font, no network). */

const PATHS = {
  cases: "M9 4h6M9 4a1 1 0 0 0-1 1v1h8V5a1 1 0 0 0-1-1M8 5H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2M9 11h6M9 15h4",
  interview: "M4 5h16v11H9l-4 4v-4H4zM8 9h8M8 12h5",
  lab: "M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2l-5-10V3M8 15h8",
  send: "M4 12l16-8-6 16-2.5-6.5zM11.5 13.5L20 4",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  alert: "M12 3l9.5 17h-19zM12 10v4M12 17h.01",
  restart: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4",
  arrow: "M5 12h14M13 6l6 6-6 6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  mic: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6",
  micOff: "M3 3l18 18M15 10V6a3 3 0 0 0-5.7-1.3M9 9v2a3 3 0 0 0 4.6 2.5M18 11a6 6 0 0 1-1 3.3M6 11a6 6 0 0 0 9.4 4.9M12 17v4M9 21h6",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5h.01",
  phoneEnd: "M3 14c5-5 13-5 18 0l-2.5 2.5-3-1.5v-2.5a10 10 0 0 0-5 0V15l-3 1.5z",
  close: "M6 6l12 12M18 6L6 18",
  keyboard: "M3 7h18v10H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10",
  /* agent states: each one its own shape, so they read without colour */
  joining: "M7 3h10M7 21h10M8 3c0 4 8 5 8 9s-8 5-8 9M16 3c0 4-8 5-8 9s8 5 8 9",
  listening: "M7 9a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-5.5 1.6M10 9.5a2 2 0 0 1 4 0",
  thinking: "M6 12h.01M12 12h.01M18 12h.01",
  speaking: "M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4",
} as const;

export type IconName = keyof typeof PATHS;

/**
 * Render one icon; decorative (hidden from assistive technology).
 * @param props.name Which icon.
 * @param props.className Extra class.
 * @returns The SVG element.
 */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={className ? `icon ${className}` : "icon"} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
