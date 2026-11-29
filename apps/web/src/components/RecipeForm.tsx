/**
 * Recipe form of the Generate patient panel (#219): four slots (disease, person, personality, seed), each drawn from the seed or
 * pinned. Behaviour values and preset names come from the server catalog (the web bundle carries no persona style names).
 *
 * The two ways to reuse a named persona are separate, clearly labelled options and can be removed independently with the two
 * flags below ("Like <name>": OCEAN and behaviour only; "Keep <name>": the whole person), because the product owner has not
 * confirmed yet that both stay.
 */
import { useState } from "react";
import type { CaseFactoryCatalogResponse, CaseFactoryOcean, CaseFactoryPersonPin, CaseFactoryPresetName, Sex } from "@vip/shared";
import type { UseRecipe } from "../state/useRecipe.js";

/** Offer "Like <named persona>" in the personality slot (copies OCEAN and behaviour onto a dataset person). */
export const OFFER_LIKE_PERSONA = true;
/** Offer "Keep <named person>" in the person slot (the whole authored person, the existing keep-person path). */
export const OFFER_KEEP_PERSON = true;

export interface RecipeFormProps {
  catalog: CaseFactoryCatalogResponse;
  recipe: UseRecipe;
}

const TRAITS: { dim: keyof CaseFactoryOcean; label: string }[] = [
  { dim: "O", label: "Openness" },
  { dim: "C", label: "Conscientiousness" },
  { dim: "E", label: "Extraversion" },
  { dim: "A", label: "Agreeableness" },
  { dim: "N", label: "Neuroticism" },
];

/**
 * Select value of a person pin.
 * @param p Pin or undefined (drawn).
 * @returns `drawn`, `row`, `filter` or `keep:<caseId>|<personaId>`.
 */
function personValue(p: CaseFactoryPersonPin | undefined): string {
  return !p ? "drawn" : p.kind === "keep" ? `keep:${p.caseId}|${p.personaId}` : p.kind;
}

/**
 * The form.
 * @param props See RecipeFormProps.
 * @returns The four slots.
 */
export function RecipeForm({ catalog, recipe }: RecipeFormProps) {
  const { request, drawn } = recipe;
  const person = request.person;
  const personality = request.personality;
  const kept = person?.kind === "keep";
  const [copied, setCopied] = useState(false);
  const shownOcean: CaseFactoryOcean = (personality?.kind === "ocean" ? personality.ocean : drawn?.personality.ocean) ?? { O: 50, C: 50, E: 50, A: 50, N: 50 };
  const persona = (v: string) => {
    const [caseId, personaId] = v.split("|") as [string, `P-${string}`];
    return { caseId, personaId };
  };

  /**
   * Person slot changed.
   * @param v Select value.
   * @returns Nothing.
   */
  const onPerson = (v: string): void => {
    if (v === "drawn") recipe.unpin("person");
    else if (v === "row") recipe.pin("person", { kind: "row", row: drawn?.recipe.person.kind === "row" ? drawn.recipe.person.row : 0 });
    else if (v === "filter") recipe.pin("person", { kind: "filter" });
    else if (v.startsWith("keep:")) {
      recipe.pin("person", { kind: "keep", ...persona(v.slice(5)) });
      recipe.unpin("personality"); // a kept person keeps the personality as authored
    }
  };

  /**
   * Personality slot changed.
   * @param v Select value.
   * @returns Nothing.
   */
  const onPersonality = (v: string): void => {
    if (v === "drawn") recipe.unpin("personality");
    else if (v === "custom") recipe.pin("personality", { kind: "ocean", ocean: { ...shownOcean } });
    else if (v.startsWith("preset:")) recipe.pin("personality", { kind: "preset", preset: v.slice(7) as CaseFactoryPresetName });
    else if (v.startsWith("like:")) recipe.pin("personality", { kind: "persona", ...persona(v.slice(5)) });
  };

  const personalityValue = !personality || personality.kind === "drawn" ? "drawn" : personality.kind === "persona" ? `like:${personality.caseId}|${personality.personaId}` : personality.kind === "preset" ? `preset:${personality.preset}` : "custom";
  const filter = person?.kind === "filter" ? person : undefined;
  const drawnDisease = drawn ? catalog.diseases.find((d) => d.id === drawn.recipe.disease)?.label : undefined;

  return (
    <form className="recipe" onSubmit={(e) => e.preventDefault()} aria-label="Patient recipe">
      <label className="recipe__field">
        <span>Disease</span>
        <select value={request.disease ?? ""} onChange={(e) => (e.target.value ? recipe.pin("disease", e.target.value) : recipe.unpin("disease"))}>
          <option value="">{request.disease === undefined && drawnDisease ? `Drawn: ${drawnDisease}` : "Drawn"}</option>
          {catalog.diseases.map((d) => (
            <option key={d.id} value={d.id}>{d.label}</option>
          ))}
        </select>
      </label>

      <label className="recipe__field">
        <span>Person</span>
        <select value={personValue(person)} onChange={(e) => onPerson(e.target.value)}>
          <option value="drawn">Drawn from the dataset</option>
          <option value="row">Dataset row</option>
          <option value="filter">Dataset person by age and sex</option>
          {OFFER_KEEP_PERSON ? (
            <optgroup label="Keep a named person (the whole person)">
              {catalog.namedPersonas.map((p) => (
                <option key={`${p.caseId}|${p.personaId}`} value={`keep:${p.caseId}|${p.personaId}`}>
                  {`Keep ${p.name}`}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </label>
      {person?.kind === "row" ? (
        <label className="recipe__field recipe__field--sub">
          <span>Row</span>
          <input type="number" min={0} max={catalog.rowCount - 1} value={person.row} onChange={(e) => recipe.pin("person", { kind: "row", row: Math.max(0, Math.min(catalog.rowCount - 1, Math.trunc(Number(e.target.value)) || 0)) })} />
        </label>
      ) : null}
      {filter ? (
        <div className="recipe__field--sub recipe__filter">
          <label>
            <span>Age from</span>
            <input type="number" min={catalog.rowFacets.ageMin} max={catalog.rowFacets.ageMax} value={filter.ageMin ?? ""} placeholder={String(catalog.rowFacets.ageMin)} onChange={(e) => recipe.pin("person", { ...filter, ageMin: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </label>
          <label>
            <span>to</span>
            <input type="number" min={catalog.rowFacets.ageMin} max={catalog.rowFacets.ageMax} value={filter.ageMax ?? ""} placeholder={String(catalog.rowFacets.ageMax)} onChange={(e) => recipe.pin("person", { ...filter, ageMax: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </label>
          <label>
            <span>Sex</span>
            <select value={filter.sex ?? ""} onChange={(e) => recipe.pin("person", { ...filter, sex: (e.target.value || undefined) as Sex | undefined })}>
              <option value="">Any</option>
              {catalog.rowFacets.sexes.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      <label className="recipe__field">
        <span>Personality</span>
        <select value={personalityValue} disabled={kept} onChange={(e) => onPersonality(e.target.value)} title={kept ? "A kept person keeps the personality as authored." : undefined}>
          <option value="drawn">Drawn from the seed</option>
          <optgroup label="Preset">
            {(Object.keys(catalog.presets) as (keyof CaseFactoryCatalogResponse["presets"])[]).map((k) => (
              <option key={k} value={`preset:${k}`}>{catalog.presets[k].label}</option>
            ))}
          </optgroup>
          {OFFER_LIKE_PERSONA ? (
            <optgroup label="Like a named person (OCEAN and behaviour only)">
              {catalog.namedPersonas.map((p) => (
                <option key={`${p.caseId}|${p.personaId}`} value={`like:${p.caseId}|${p.personaId}`}>
                  {`Like ${p.name}`}
                </option>
              ))}
            </optgroup>
          ) : null}
          <option value="custom">Custom OCEAN scores</option>
        </select>
      </label>
      {personality?.kind === "ocean" ? (
        <div className="recipe__field--sub recipe__sliders">
          {TRAITS.map(({ dim, label }) => (
            <label key={dim}>
              <span>{label}</span>
              <input type="range" min={20} max={80} value={personality.ocean[dim]} aria-label={label} onChange={(e) => recipe.pin("personality", { kind: "ocean", ocean: { ...personality.ocean, [dim]: Number(e.target.value) } })} />
              <output>{personality.ocean[dim]}</output>
            </label>
          ))}
        </div>
      ) : null}

      <div className="recipe__seed">
        <label>
          <span>Seed</span>
          <input type="number" min={0} value={request.seed} onChange={(e) => recipe.setSeed(Number(e.target.value))} />
        </label>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => recipe.redraw()}>
          Draw again
        </button>
      </div>
      {drawn ? (
        <div className="recipe__code">
          <code title="Recipe code: the same code reproduces this patient">{drawn.recipe.code}</code>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => {
              void navigator.clipboard?.writeText(drawn.recipe.code).then(() => setCopied(true), () => setCopied(false));
            }}
          >
            {copied ? "Copied" : "Copy recipe"}
          </button>
        </div>
      ) : null}
    </form>
  );
}
