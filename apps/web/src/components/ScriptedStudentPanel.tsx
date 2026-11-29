/**
 * Scripted student panel of the Case lab (#205): shows the deterministic student script for a chosen case and persona
 * (the generated result or an authored base) and starts a session that carries it. The script is built by the server
 * (`GET /api/case-factory/script`); nothing about the case is in this bundle.
 */
import { useEffect, useState } from "react";
import type { CaseFactoryVariantBase, CaseSummary, PersonaId, ScriptedStudent } from "@vip/shared";
import { ApiRequestError, type CaseLabApi } from "../api/client.js";
import type { LabPlayOptions } from "./CaseLab.js";

export interface ScriptedStudentPanelProps {
  lab: CaseLabApi;
  /** Case id of the generated case shown in the Result card, if any. */
  generatedCaseId: string | null;
  /** Voice sessions are offered by the server: show the teleprompter start. */
  voiceAvailable: boolean;
  onPlay(caseId: string, personaId: PersonaId, summary: CaseSummary | undefined, asStudent: boolean, options?: LabPlayOptions): void;
}

const GENERATED = "__generated__";

/**
 * Readable text of a failed request.
 * @param e What it rejected with.
 * @returns One sentence.
 */
function messageOf(e: unknown): string {
  if (e instanceof ApiRequestError) return e.code === "unknown_case" ? "That case no longer exists." : e.message;
  return e instanceof Error ? e.message : String(e);
}

/**
 * Render the panel.
 * @param props See ScriptedStudentPanelProps.
 * @returns The panel.
 */
export function ScriptedStudentPanel({ lab, generatedCaseId, voiceAvailable, onPlay }: ScriptedStudentPanelProps) {
  const [bases, setBases] = useState<CaseFactoryVariantBase[]>([]);
  const [source, setSource] = useState<string>("");
  const [personaId, setPersonaId] = useState<PersonaId | "">("");
  const [script, setScript] = useState<ScriptedStudent | null>(null);
  const [summary, setSummary] = useState<CaseSummary | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lab
      .getVariantBases(controller.signal)
      .then((r) => {
        setBases(r.bases);
        setSource((s) => s || r.bases[0]?.caseId || "");
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      });
    return () => controller.abort();
  }, [lab]);

  // A new generated case becomes the default source.
  useEffect(() => {
    if (generatedCaseId) setSource(GENERATED);
    else setSource((s) => (s === GENERATED ? (bases[0]?.caseId ?? "") : s));
  }, [generatedCaseId, bases]);

  const base = bases.find((b) => b.caseId === source);

  // Persona of a base follows the source.
  useEffect(() => {
    if (source === GENERATED) setPersonaId("");
    else setPersonaId((p) => (base?.personas.some((x) => x.personaId === p) ? p : (base?.personas[0]?.personaId ?? "")));
  }, [source, base]);

  // Load the script for the current selection.
  useEffect(() => {
    let live = true;
    setScript(null);
    setSummary(undefined);
    setError(null);
    (async () => {
      let caseId = source;
      let persona = personaId;
      if (source === GENERATED) {
        if (!generatedCaseId) return;
        const p = await lab.play(generatedCaseId);
        caseId = p.caseId;
        persona = p.personaIds[0] ?? "";
        if (live) setSummary(p.summary);
      }
      if (!caseId || persona === "") return;
      const s = await lab.getScript(caseId, persona);
      if (live) setScript(s);
    })().catch((e: unknown) => live && setError(messageOf(e)));
    return () => {
      live = false;
    };
  }, [lab, source, personaId, generatedCaseId]);

  /**
   * Start a session that carries the script.
   * @param mode Text (the tutor sends lines) or voice (teleprompter).
   * @returns Nothing.
   */
  function play(mode: "text" | "voice"): void {
    if (!script) return;
    onPlay(script.caseId, script.personaId, summary, false, { script, mode });
  }

  return (
    <section className="lab__panel lab__script" aria-label="Scripted student">
      <h3 className="lab__h">Scripted student</h3>
      <p className="lab__note">A fixed list of student lines built from the case: one click sends the next line in a text session, or shows it to read aloud in a voice session. Free.</p>
      {error && (
        <p className="lab__error" role="alert">
          {error}
        </p>
      )}
      <div className="lab__design-pick">
        <label className="lab__field">
          <span>Case</span>
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            {generatedCaseId && <option value={GENERATED}>Generated case ({generatedCaseId})</option>}
            {bases.map((b) => (
              <option key={b.caseId} value={b.caseId}>
                {b.caseId}
              </option>
            ))}
          </select>
        </label>
        {source !== GENERATED && (
          <label className="lab__field">
            <span>Persona</span>
            <select value={personaId} onChange={(e) => setPersonaId(e.target.value as PersonaId)}>
              {base?.personas.map((p) => (
                <option key={p.personaId} value={p.personaId}>
                  {p.name}, {p.age} {p.sex === "male" ? "m" : "f"}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {script ? (
        <ol className="scripted__list" aria-label="Script lines">
          {script.lines.map((l) => (
            <li key={l.n} className="scripted__item">
              <span className="scripted__n">{l.n}</span>
              <span className="scripted__text">{l.text}</span>
              <span className="scripted__chip">{l.purpose}</span>
            </li>
          ))}
        </ol>
      ) : (
        !error && <p className="lab__note">Loading the script …</p>
      )}
      <div className="lab__actions">
        <button type="button" className="btn btn--primary" disabled={!script} onClick={() => play("text")}>
          Play with script (text)
        </button>
        {voiceAvailable && (
          <button type="button" className="btn btn--secondary" disabled={!script} onClick={() => play("voice")}>
            Play with script (voice, teleprompter)
          </button>
        )}
      </div>
    </section>
  );
}
