/** Door note as a task card (always visible during the encounter, brief §5). */
import type { Setting } from "@vip/shared";
import { settingLabel } from "./labels.js";

/**
 * Render the door note card.
 * @param props.doorNote Task text the student sees before the encounter.
 * @param props.setting Care setting, if known.
 * @returns The card.
 */
export function DoorNote({ doorNote, setting }: { doorNote: string; setting?: Setting }) {
  return (
    <section className="door-note" aria-label="Door note">
      <div className="door-note__head">
        <p className="door-note__eyebrow">Door note</p>
        {setting && <span className="chip chip--setting">{settingLabel(setting)}</span>}
      </div>
      <p className="door-note__text">{doorNote}</p>
    </section>
  );
}
