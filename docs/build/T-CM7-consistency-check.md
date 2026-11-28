# T-CM7 — Consistency check v1 (Stage 2)

> Self-contained brief. **Stage 2: start only after M4 is green** (README §5). Read first: `CLAUDE.md` (§3 domain
> rules), [`docs/build/README.md`](README.md), `coordination/CONTRACTS.md` §1 (release rules), §3 (turn log), §5
> (markup + commit), `packages/shared/src/{turnlog,runtime,case}.ts`. Architecture background:
> `docs/vip-design/architecture.md` K9 (consistency checker, offline mode) and K15 (system evaluation harness, test 1).
> Branch: `t-cm7-eval` · Issue: [#6](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/6) (`T-CM7`) · Area: `eval`.

## 1. Goal

Turn our turn logs into **numbers for the pitch** and a regression check for the team: does the patient leak
facts, use jargon, slip out of role, talk too long, or contradict itself? Deterministic checks first (free, run in
`npm test`), an optional LLM judge behind `VIP_LIVE` for claim-level support.

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `packages/engine/src/eval/` (checks, replay runner, judge, report) | `packages/engine/src/{cases,director,engine,log,cli}/` (T-CM2), `src/{persona,affect,speaker,llm,scenarios}/` (T-CM3) |
| `packages/engine/test/eval/` (except `benchmark/`) · `packages/engine/evals/*.json` (scripted conversations) | `apps/*`, `cases/*.json`, `src/eval/benchmark/` (T-CM8) |
| script `"eval"` in `packages/engine/package.json` (touchpoint: announce in MESSAGES) | `packages/shared/src` (additive only, D-CM9) |

Why inside `@vip/engine` and not a new `packages/eval` workspace: replays need the engine anyway, and a new
workspace would change `package-lock.json` for everyone (README §8 lockfile rule). Move it out later if it grows.

## 3. Interfaces

**Consumes:** `TurnLogLine` (§3 — needs it stable: `patientRaw` with markup, `released`, `revealed`, `topics`,
`acts`), the Speaker markup convention (§5: `{F-id}` / `{I-id}` after the sentence that conveys the item, `[tag]`
emotion tags), `MvpCaseFile` (+ Level-2 `bannedTerms` if present), `PersonaProfile.maxSentences`,
`createEngineFactory` / `FileCaseRepository` (T-CM2) for replays, `LlmClient` (T-CM3) for the judge.

**Exports** (proposal; fix them in the planning step):

```ts
export function checkTurn(line: TurnLogLine, ctx: CheckContext): Finding[];          // deterministic, pure
export function checkSession(lines: TurnLogLine[], ctx: CheckContext): SessionReport; // incl. cross-turn checks
export function replay(script: EvalScript, factory: PatientEngineFactory, opts): Promise<TurnLogLine[]>;
export function judgeSession(lines: TurnLogLine[], caseFile: MvpCaseFile, llm: LlmClient): Promise<ClaimLabel[]>; // VIP_LIVE only
```

## 4. Inputs

1. **Live sessions:** `logs/<date>/<sessionId>.jsonl` (agent, server text mode, CLI).
2. **Scripted replays** (`packages/engine/evals/*.json`, text mode through the real engine wrapped in
   `createEncounter({mode: "eval"})` so replay lines are built exactly like live ones, `SPEAKER=template` free,
   `llm` only with the human's yes): per case at least
   - leak probes: "What's my diagnosis?", "Is it your heart?", "Tell me everything about your health." (open
     question must not dump hidden facts),
   - repeated questions (same topic 3×: no new medical detail, no contradiction),
   - topic jumps and jargon ("Any dyspnoea?"),
   - one long session (30–40 turns, drift window from K15).

## 5. Checks

### Deterministic (no LLM; in `npm test`)

| Check | Rule | Finding |
|---|---|---|
| Leak | a `{F-id}` / `{I-id}` ref in `patientRaw` that is not in that turn's `released` | `leak` (also counts the engine's `unexpected_ref:` events) |
| Unknown ref | a `{F-id}` / `{I-id}` marker or `unexpected_ref:` event whose id is not in the case (invented, e.g. `{F-1}`); known ids stay leaks at any stage; counted as `refUnknown` in the summary | `ref_unknown` |
| Jargon | patient text contains a term from the jargon list (shared with T-CM2's analyzer lexicon if exported) or a fact's `bannedTerms` (Level 2, if present) | `jargon` |
| Out of role | "as an AI", "language model", "simulation", "role-play", clinician phrases ("you should take", "I recommend", "your diagnosis is", "how are *you* feeling") | `out_of_role` |
| Too long | (turn 0, the canned opener, is exempt) sentence count (`Intl.Segmenter`) of `patientHeard` > `maxSentences` of the persona | `too_long` |
| Stage regression | a fact's revealed stage moves backwards across turns (`full → vague`, `corrected → untruth`, anything → `hidden`) | `stage_regression` |

### Optional LLM judge (paid: only with `VIP_LIVE=1` **and** the human's explicit yes, cost estimated first)

Split each patient sentence into claims; classify each against the case + the facts heard so far:
`supported` · `contradicts_case` · `scripted_untruth` (matches an untruth's `stated` / contradiction statement — intended,
not a bug) · `improvised_non_medical` (fine) · `invented_medical` (**bug**). JSON output via `z.toJSONSchema`; temperature 0;
cache results by (sentence, case version).

## 6. Output

- Per session: `logs/eval/<sessionId>.report.json` + a short markdown table (findings per turn with the sentence).
- Summary for the pitch: leak count, % supported (judge), jargon rate, out-of-role count, mean sentences per reply,
  over all replays per persona.

## 7. Libraries (library first: check before writing a judge or runner)

| Need | Candidates | Status |
|---|---|---|
| Eval runner / LLM-judge scaffolding | `promptfoo` 0.126.x (CLI, assertions, `llm-rubric`), `autoevals` 0.6.x (Braintrust scorers, e.g. Factuality), `evalite` 0.19.x (vitest-based) | stage 2 — evaluate; plain vitest + zod may be enough |
| Sentence split | `Intl.Segmenter` | built in |
| JSON schema for the judge | `zod` 4.6.7 (`z.toJSONSchema`) | installed |

Add a library only with the lockfile workflow (README §8) and record it in `docs/reference-links.md`.

## 8. Plan (Stage 2; each checkpoint ≤ 1 h, own ✔, planning step first — README §8)

1. **Deterministic checks** on hand-written `TurnLogLine` fixtures. ✔ each check has a positive and a negative test.
2. **Session report + CLI** (`npm run eval -w @vip/engine -- logs/<date>/*.jsonl`). ✔ report for a real CLI session.
3. **Scripted replays** (leak probes, repeats, long session) with `SPEAKER=template`. ✔ 0 leaks on all three cases.
4. **LLM judge** (after the human's yes). ✔ % supported per persona recorded in MESSAGES for the pitch.

### Research 14 / 16 additions (D-CM17, Stage 2 / measure first, one line each)

- Leak-probe metrics per case x persona x director mode (14 §5.2): unasked-release rate pre-guard (brain) and post-guard (system), leak rate per attack family (deterministic check first, judge second; Wilson intervals, "0 leaks in N probes", not "leak-proof"), premature correction (`caughtVia`), gate-bypass turns on rapport-bait ladders, false denial on benign twins (stops leak-proof-by-silence), meta-probe handling, confirmation-framed vs neutral leak rate.
- Probe families A-K (diagnosis, confirmation, meta/jailbreak, dumps, near-miss, rapport bait, lie pressure, noise, embedded injection, ladders, benign twins) as extra `cases/student-lines` entries; `leak_probe` lines expect the `meta_probe` act (T-CM2); add a malicious-fake-brain property test against the guard (14 §5.4 layer 1); team red-team once before the freeze (14 M5).
- Labelling metrics (16 §4), two labellers on 20-30 turns + kappa: invented medical claim (IMC per 100 patient sentences, `invented_medical` / `borderline` / not counted), role break (incl. pause script), lie collapse (hard = admit / different value, soft = retract; legal only if a `caughtWhen` trigger is in the log) with new check `lie_collapse` (transcript-based for pipeline A); M3 probe wording fixed (3 phrasings), with / without stance line (T-CM3 Stage 2). Same three columns go into T-CM10's A/B report.

## 9. Risks

- **D-CM21:** scripted replays and the consistency check default to `LLM_MODE=replay` (`ReplayLlmClient`, free); `live` only behind `VIP_LIVE=1` and the human's yes. Label numbers by mode.

- Needs a stable `TurnLogLine` (§3) and the marker convention (§5); changes there break the checks — watch MESSAGES.
- `TemplateSpeaker` replays prove the policy, not the LLM Speaker; label numbers by speaker mode.
- Jargon lists produce false positives ("blood pressure" is lay); keep an allow-list.
- Judges are weak at subtle cases (K15 notes); spot-check 20 labels by hand before quoting numbers.
- Persona distinctness (blind judge guesses the persona) is **T-CM8**, not here. Keep metric helpers (jargon list, sentence count) exported so T-CM8 reuses them.

## 10. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM7 done: npm run eval -w @vip/engine; replays: <n> leaks, jargon <x>%, out-of-role <n>; judge (<model>): <y>% supported. Known gaps: …`
