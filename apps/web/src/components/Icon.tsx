/** Small inline stroke icons (no icon font, no network). */

const PATHS = {
  cases: "M9 4h6M9 4a1 1 0 0 0-1 1v1h8V5a1 1 0 0 0-1-1M8 5H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2M9 11h6M9 15h4",
  interview: "M4 5h16v11H9l-4 4v-4H4zM8 9h8M8 12h5",
  send: "M4 12l16-8-6 16-2.5-6.5zM11.5 13.5L20 4",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  alert: "M12 3l9.5 17h-19zM12 10v4M12 17h.01",
  restart: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4",
  arrow: "M5 12h14M13 6l6 6-6 6",
  check: "M5 12.5l4.5 4.5L19 7.5",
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
