/**
 * Tutor view only: "Revealed so far", every fact / ICE item the student has heard, with its stage
 * and the wording the patient was given. Built from `turn_debug` events, so it is empty (and not
 * rendered) in student mode.
 */
import type { RevealedItem } from "../state/session.js";

/**
 * Render the revealed items.
 * @param props.items Items from revealedSoFar().
 * @returns The list section.
 */
export function RevealedList({ items }: { items: RevealedItem[] }) {
  return (
    <section className="revealed" aria-labelledby="revealed-title">
      <h3 id="revealed-title" className="revealed__title">
        Revealed so far <span className="chip chip--tutor">Tutor</span>
      </h3>
      {items.length === 0 ? (
        <p className="revealed__empty">Nothing revealed yet.</p>
      ) : (
        <ul className="revealed__list">
          {items.map((item) => (
            <li key={item.id} className="revealed__item">
              <p className="revealed__head">
                <span className="revealed__id">{item.id}</span>
                <span className="chip chip--tutor">{item.stage}</span>
              </p>
              <p className="revealed__wording">“{item.wording}”</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
