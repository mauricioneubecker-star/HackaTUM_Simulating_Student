/**
 * Round portrait of a patient's look (#219 polish): the neutral `looks/<lookId>.webp` still the server names in the look, or
 * initials when the look has no portrait (`fallback` quality) or the image fails. Never builds a URL from a persona or style name.
 */
import { useState } from "react";
import type { PersonaLook } from "@vip/shared";

export interface LookPortraitProps {
  look?: PersonaLook | undefined;
  /** Name for the alt text and the initials; absent shows a neutral dash. */
  name?: string | undefined;
  /** Edge length in px (default 56). */
  size?: number;
}

/**
 * The portrait.
 * @param props See LookPortraitProps.
 * @returns An image or an initials disc.
 */
export function LookPortrait({ look, name, size = 56 }: LookPortraitProps) {
  const [failed, setFailed] = useState(false);
  const src = look?.portrait && !failed ? `${import.meta.env.BASE_URL}${look.portrait}` : null;
  return src ? (
    <img className="look-portrait" src={src} alt={name ? `Portrait of ${name}` : "Portrait"} width={size} height={size} loading="lazy" draggable={false} onError={() => setFailed(true)} />
  ) : (
    <span className="look-portrait look-portrait--initials" style={{ width: size, height: size }} aria-hidden="true">
      {name?.trim().charAt(0).toUpperCase() || "·"}
    </span>
  );
}
