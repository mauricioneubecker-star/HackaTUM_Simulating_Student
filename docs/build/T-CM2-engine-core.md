# T-CM2 — Engine core (cases, Director, session, engine facade, CLI, turn log)

> Self-contained brief. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md),
> `coordination/CONTRACTS.md` §1, §3, §5, and `packages/shared/src/{case,runtime,turnlog}.ts`.
> Branch: `t-cm2-engine` · Board: `T-CM2` · Area: `patient-engine`.

## 1. Goal

A framework-free `PatientEngine` that plays one persona of one case: it loads and validates case
files, reads each student utterance with fast rules, decides deterministically which facts may be
said (release rules, below), builds the `SpeakerContext`, streams the Speaker's reply as clean
text, and advances fact stages only for what the student actually heard. Used by the agent and
server (T-CM4), the CLI and later the eval.

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `packages/engine/src/cases/` (Zod schema, `FileCaseRepository`, `toCaseSummary`) | `packages/engine/src/{persona,affect,speaker,llm,scenarios}/` (T-CM3) |
| `packages/engine/src/director/` (`RuleAnalyzer`, `LlmAnalyzer`, lexicon, `RuleDisclosurePolicy`) | `apps/*` (T-CM4, T-CM5) |
| `packages/engine/src/engine/` (session state, commit, `SpeakerContext` builder, `PatientEngine`, `createEngineFactory`, `deps.ts`, `stubs.ts`, config) | `packages/shared/src` (contract changes only via MESSAGES + CONTRACTS bump) |
| `packages/engine/src/log/` (turn-log writer) · `packages/engine/src/cli/` (chat REPL) · `packages/engine/src/index.ts` | `cases/*.json` content (report case defects to CM / medical teammate) |
| `packages/engine/test/{cases,director,engine,log}*.test.ts` | |
| Shared touchpoints: `packages/engine/package.json` (step 0), `.gitignore` (`logs/`) | |

## 3. Interfaces

**Implements** (all in `packages/shared/src/runtime.ts` unless noted):
`CaseRepository`, `TurnAnalyzer` (+ `AnalyzerContext`, `TurnAnalysis`, `StudentAct`), `SessionState`,
`FactState`, `IceState`, `SessionSnapshot`, `DisclosurePolicy` → `TurnPlan` (`FactRelease`, `IceRelease`,
`Deflection`), `SpeakerContext` builder, `PatientEngine`, `PatientEngineFactory`, `EngineConfig`,
`PatientReply`, `ReplyResult`, `SpokenReport`, `CommitResult`; `TurnLogLine` writer (`turnlog.ts`).

**Consumes via dependency injection** (implemented by T-CM3; stubs here until it lands):
`PersonaProfileFactory`, `AffectModel`, `VoiceStyler`, `Speaker`, `MarkupParser`, `LlmClient`.

**Exports from `@vip/engine`** (`src/index.ts`) — T-CM4 codes against these names:

```ts
export function createEngineFactory(deps?: Partial<EngineDeps>): PatientEngineFactory;
export class FileCaseRepository implements CaseRepository { constructor(dir: string) }
export function toCaseSummary(c: MvpCaseFile): CaseSummary;          // no hidden data (protocol.ts)
export function loadEngineConfig(env: NodeJS.ProcessEnv): EngineConfig & { speaker: "llm" | "template" };
export function createTurnLogger(opts: { dir: string; sessionId: string }): TurnLogger;
export interface TurnLogger { write(line: TurnLogLine): void; close(): Promise<void> }
export function buildTurnLogLine(args: {           // one place that maps engine results → TurnLogLine
  mode: TurnLogLine["mode"]; engine: string; models: TurnLogLine["models"];
  snapshot: SessionSnapshot; student: string; reply: PatientReply; result: ReplyResult;
  spoken: SpokenReport; commit: CommitResult; latency: TurnLatency; events?: string[];
}): TurnLogLine;
export { TemplateSpeaker } from "./engine/stubs.js"; // deterministic Speaker (SPEAKER=template)
// + re-exports of T-CM3: createOpenAiLlmClient, FakeLlmClient (once T-CM3 lands)
```

`EngineDeps` (in `src/engine/deps.ts`, engine-internal):

```ts
export interface EngineDeps {
  analyzer: (caseFile: MvpCaseFile, config: EngineConfig, llm: LlmClient) => TurnAnalyzer;
  policy: (caseFile: MvpCaseFile, personaId: PersonaId, profile: PersonaProfile) => DisclosurePolicy;
  personaFactory: PersonaProfileFactory;                 // T-CM3
  affectModel: (profile: PersonaProfile) => AffectModel;  // T-CM3
  voiceStyler: VoiceStyler;                               // T-CM3
  speaker: (llm: LlmClient, config: EngineConfig) => Speaker;          // T-CM3 (or TemplateSpeaker)
  markupParser: (allowedTags: EmotionTag[]) => MarkupParser;            // T-CM3
  now: () => number;                                      // injectable clock for tests
}
export function defaultDeps(): EngineDeps;               // stubs now; T-CM3 swaps in real parts
```

Stubs in `src/engine/stubs.ts`: profile like `fakeProfile` in `@vip/shared/testing`; affect model
that returns `prev` unchanged; styler that returns `voice.baseInstructions`; a simple regex
`MarkupParser`; **`TemplateSpeaker`** — deterministic, no LLM: opener on turn 0, then each
`factsNow[i].say` followed by ` {F-id}`, each `iceNow` text + ` {I-id}`, "Not that I've noticed."
for a `not_in_case` deflection, "I'd rather not say." for `rapport_too_low`, `end.exitLine` last,
"Mm." if nothing applies. It is the free mode for the CLI, voice dev and all engine tests.

## 4. Behaviour spec

### 4.1 Case loading and validation (`src/cases/`)

- Zod 4 schema mirroring `MvpCaseFile` exactly; Level-2 fields optional (`.passthrough()` or explicit optional fields, so `CaseFile`s also pass). Type-level check: `z.infer<typeof caseSchema>` assignable to `MvpCaseFile` (add a `satisfies`/assignability test).
- Rules 1–8 (CONTRACTS §1) as `superRefine` checks with clear messages (`"F-pain: rule 4: vague_then_full needs vague"`). Rule 8: every fact (after persona `factOverrides`) whose reveal is not `spontaneous`/`open_question` has ≥1 `specific_question:`/`follow_up:` trigger.
- Lint warnings (returned, not thrown): W1 persona `rules`/`opener`/`mood` mention a keyword of a non-spontaneous fact (leak risk) · W2 an `open_question` fact without topic triggers (reachable only via open questions) · W3 `allowedTags` not in `EMOTION_TAGS`.
- `FileCaseRepository(dir)`: reads `*.case.json`, validates, caches; `list()` returns `{cases, errors}` (invalid files reported, never thrown); `get(caseId)`.
- Keep `packages/shared/test/cases.test.ts` green; add `packages/engine/test/cases.test.ts` that runs the Zod schema over all `cases/` files and over hand-broken copies (one per rule).

### 4.2 Turn analysis (`src/director/`)

`RuleAnalyzer` (default, hot path, **≤ 30 ms**):

1. **Normalise:** lowercase, strip fillers ("um", "uh", "like"), expand contractions, lemmatise (compromise) so "smoked/smokes/smoking" → "smoke".
2. **Topics:** built-in lexicon `QuestionTopic → phrases` (`src/director/lexicon.ts`, e.g. `smoking: ["smoke","cigarette","tobacco","vape"]`, `pain_radiation: ["spread","radiate","go anywhere","move to"]`) merged with `AnalyzerContext.caseLexicon` (each fact's `keywords` mapped to that fact's topics). Exact phrase match first, then fuzzy token match (fuse.js, threshold ~0.3, tokens ≥ 4 chars) to survive STT errors ("cigarets").
3. **Elliptic follow-ups:** a short question (≤ 7 words) with no topic hit that contains a follow-up cue ("how many", "how much", "how long", "how often", "since when", "really", "what kind", "which one", "and?", "more about that") inherits `previousTopics`. Required for "How many a day?" after "Do you smoke?".
4. **Acts** (several allowed): `greeting`, `open_question` ("what brings you", "tell me (more) about", "can you describe", "how can I help", "anything else", "how have you been"), `closed_question` (starts with an auxiliary, ends with "?"), `empathy_statement` ("that sounds", "I can imagine", "must be (hard|difficult|worrying|scary)", "I'm sorry to hear", "I understand"), `reassurance`, `summary` ("to summarise", "let me recap", "so far you've told me"), `asks_medication_list`, `points_out_discrepancy` ("earlier you said", "but you said", "you just said"), `jargon` (medical term list, e.g. "angina", "dyspnoea", "myocardial", "hypertension", "pack-years", "radiate"), `repeat_question` (same non-empty topics as `previousTopics` and no new topic), `multi_question` (≥ 2 "?" or ≥ 2 question clauses on different topics), `closing`, `small_talk` (no topic, no question about health), `unclear` (empty / < 2 real words after normalisation).
5. Never throws for "no match": returns `topics: []` + `unclear` or `small_talk`.

`LlmAnalyzer` (optional, only if `EngineConfig.analyzerModel` set): JSON output via `z.toJSONSchema` of the `TurnAnalysis` schema, run **in parallel** with the rules; if it answers within `analyzerTimeoutMs` (default 250) merge (union of topics/acts, `source: "rules+llm"`), else abort it and use rules (`events: ["analyzer_timeout"]`). Never on the hot path without the timeout.

### 4.3 Release rules (normative copy of CONTRACTS §1 "Release rules")

Definitions, per turn *t* (`state.turn` after increment), after applying persona `factOverrides`
(override fields `lay`/`vague`/`reveal`/`triggers`/`untruth` **replace** the base field):

- **Topics of a fact** = topics in its `specific_question:x` and `follow_up:x` triggers. ICE item: topics in its `unlock` triggers ∪ the item's type topic (`idea → ideas`, `concern → concerns`, `expectation → expectations`).
- **Addressed** in turn *t*: `analysis.topics ∩ topics(fact) ≠ ∅`, or a non-topic trigger of the fact fires: `open_question`, `empathy_statement`, `summary`, `asks_medication_list`, `points_out_discrepancy` (the act is in `analysis.acts`), `exam:X` (later). Record *t* in `FactState.addressedTurns` (engine, not policy).
- **`rapport>=x`** never fires alone. It gates: an addressed fact with such a trigger is released only if `rapport ≥ x`. In `caughtWhen`/`clarifiedWhen`/`resolvedWhen` it fires when the fact is addressed on a later turn and `rapport ≥ x`.
- **`follow_up:x`** fires when topic *x* is addressed in a turn after the one in which the fact's current stage was heard (`spokenAtTurn < t`).
- **Gate threshold** for `reveal: "rapport"`: the `x` of its `rapport>=x` trigger; default **0.6**. Rapport used = output of `AffectModel.onStudentTurn` for this turn.

Release by `reveal` (fact in stage `hidden` unless noted):

| reveal | Released when | Wording (`say`) → `toStage` |
|---|---|---|
| `spontaneous` | turn 0 (opener) or turn 1 if not yet heard; or when addressed | `lay` → `full` |
| `open_question` | act `open_question` (max **2** per turn, order `key > risk_factor > background > red_herring`, then file order), or when addressed | `lay` → `full` |
| `specific_question` | only when addressed | `lay` → `full` |
| `vague_then_full` | first addressed: vague; addressed again on a later turn after the vague was heard: full | `vague` → `vague`, then `lay` → `full` |
| `rapport` | addressed **and** rapport ≥ threshold | `lay` → `full`; else `Deflection{topic, reason:"rapport_too_low"}` |

Untruths (override the table above for facts with `untruth`):

| kind | First addressed | Later, when a resolve trigger fires | Cue |
|---|---|---|---|
| `lie` | `stated` → `untruth` | any `caughtWhen` fires → `lay` → `corrected` | `onCaught` |
| `honest_error` | `stated` → `untruth` | any `clarifiedWhen` fires → `lay` → `corrected` | `"corrects themselves"` |
| `contradiction` | `statements[0]` → `untruth` (`contradictionIndex 0`) | next address: `statements[i+1]` → `untruth`; `resolvedWhen` is checked **only after all statements were heard**; then `lay` → `corrected` | `"clarifies what they meant"` |

A fact in stage `untruth` that is addressed again without a resolve trigger is **not** re-released;
the Speaker repeats it from `factsSaid` (consistency). Gated reveal still applies to the first
address (a `rapport` fact with a lie: gate first, then the lie).

Turn caps and order:

- Max releases per turn = `min(3, profile.maxSentences)`, ordered: addressed facts first (by relevance as above), then open-question picks, then spontaneous. The rest are **held** (stay releasable; released when addressed again).
- ICE: same rules with `unlock` as triggers; max **1** ICE item per turn from `open_question` (order idea, expectation, concern); spontaneous ICE on turn 0/1.
- Turn 0 (opener): max 1 spontaneous fact + 1 spontaneous ICE item.

Deflections (closed world):

- `not_in_case`: a topic in `analysis.topics` that **no** fact or ICE item of this persona has → `Deflection{topic, reason:"not_in_case"}` (Speaker gives a lay negative; `negatives` = `pertinentNegatives` are always in the context).
- `rapport_too_low`: only for a topic where a gated fact was withheld **and** no other fact of that topic is released this turn (otherwise withhold silently).
- No deflection for a topic whose facts are all already heard (Speaker repeats from `factsSaid`).

End triggers: when `persona.endTriggers[i].if` fires (act or topic, same semantics) → `TurnPlan.end = {exitLine}`. `SessionState.ended = true` once that reply is committed.

`because` (debug/log only): e.g. `"addressed:smoking"`, `"open_question#1"`, `"spontaneous:t0"`, `"lie_caught:follow_up:alcohol"`, `"rapport>=0.6 (0.64)"`.

`DisclosurePolicy.plan` is **pure** (no mutation, no I/O, deterministic for equal input).

### 4.4 Session state, respond and commit (`src/engine/`)

`respond(studentText, {signal, studentInterrupted})`:

1. If a reply is uncommitted: commit it as fully heard, add event `"autocommit"`.
2. `turn += 1`; push student `DialogueTurn`; analyze (with `AnalyzerContext` from previous topics, case lexicon, last patient line).
3. `AffectModel.onStudentTurn` → rapport; `policy.plan(state, analysis, rapport)`; record `addressedTurns`; `AffectModel.onReleases(snapshot, plan.releases, plan.iceReleases)` → final `TurnPlan.rapport/affect`; write rapport/affect to state.
4. Build `SpeakerContext` (only from released wording: `factsNow` = releases, `factsSaid` = all facts with stage ≠ hidden using the wording of their current stage, ICE likewise, `history` = last `historyTurns` (default 8) heard turns, `negatives`, `deflections`, `end`). Never put `truth`, `label`, diagnosis or unreleased facts in it (add a test that serialises the context and greps for every hidden fact's `truth`).
5. `tts = { voice: profile.voice.ttsVoice, speed: profile.voice.speed, instructions: voiceStyler.instructions(profile.voice, affect) }`.
6. Start `speaker.stream(ctx, signal)`; pipe raw deltas through `MarkupParser.push`; expose clean deltas as `PatientReply.text`; `done` resolves with raw, clean, sentences, usage, `timings` (`analyzeMs`, `planMs`, `speakerFirstTokenMs`, `speakerTotalMs`), `aborted`.
7. `open()` = same with turn 0, `isOpening: true`, `opener`.

`commit(replyId, {heardText, interrupted})`:

- `interrupted: false` → every sentence counts as heard.
- `interrupted: true` → a sentence counts as heard only if it is completely contained in `heardText` (compare whitespace-normalised clean text; heard if the normalised heard text covers the sentence's end offset). A release counts as heard if a heard sentence carries its `{F-id}`/`{I-id}` ref.
- Released fact without any ref in the reply (Speaker forgot the marker): heard if not interrupted, else unheard; add event `"missing_ref:F-x"`. Refs to facts not released this turn: ignored, event `"unexpected_ref:F-x"` (leak signal for eval).
- Heard releases: `stage = toStage`, `spokenAtTurn = turn`, `contradictionIndex` advanced. Unheard: unchanged, returned in `unheard` (releasable again).
- Push the patient `DialogueTurn` with the heard text and `interrupted` flag. Unknown `replyId` → empty result.

### 4.5 Turn log (`src/log/`)

`createTurnLogger` writes one `TurnLogLine` (v0.2) per committed patient turn to
`${VIP_LOG_DIR}/<YYYY-MM-DD>/<sessionId>.jsonl` with pino (`pino.destination({dest, mkdir: true, sync: false})`,
`base: null`, `timestamp: false`, level/msg fields removed via `formatters` — check pino docs; the line must equal the `TurnLogLine` object).
`engine` field: `"engine@" + short git SHA` (read once via `git rev-parse --short HEAD`, fallback `"engine@dev"`).

### 4.6 CLI (`src/cli/chat.ts`, `npm run chat -w @vip/engine`)

`node:util parseArgs`: `--case`, `--persona`, `--speaker template|llm` (default `template`), `--debug`.
`node:readline` loop: prints opener, then for each line: streamed patient text, and with `--debug`
the plan (topics, acts, releases with `because`, deflections, rapport, affect, timings). `/state`
prints the snapshot, `/quit` exits. Commits with full text. Writes turn logs (`mode: "cli"`).

## 5. Libraries (check for a library before writing new code)

| Need | Use | Status |
|---|---|---|
| Case validation, env config, LLM analyzer JSON schema | `zod` 4.6.7 (`z.toJSONSchema` built in) | installed (hoisted) — add to engine deps |
| OpenAI (LLM analyzer only; client itself comes from T-CM3) | `openai` 6.49.0 | installed (hoisted, used by LiveKit plugin) — add `openai@6.49.0` to engine deps so there is one SDK version |
| Normalisation, lemmas, question detection | `compromise` 14.x (alt.: `wink-nlp`) | to add; evaluate in checkpoint 2, drop if plain regex is enough |
| Fuzzy keyword match (STT errors) | `fuse.js` 7.x | to add |
| JSONL turn log | `pino` 10.x (10.4.0 is already in the tree under fastify) | to add |
| Env | `dotenv` 18.0.10 (callers load it) + zod | installed |
| CLI | `node:util` `parseArgs`, `node:readline` | built in |
| IDs | `crypto.randomUUID()` | built in |
| Seeded choice (if any) | `pure-rand` 8.x | to add only if needed |

Step 0 (**done by T-CM1**): `@vip/shared`, `zod@4.6.7`, `openai@6.49.0`, `pino@^10`, `fuse.js@^7` are installed in
`@vip/engine`, `logs/` is in `.gitignore`. Still to do if needed: `npm i -w @vip/engine compromise` (if chosen) and
the script `"scenario": "tsx src/scenarios/run.ts"` (for T-CM3); commit + push such lockfile changes immediately.

## 6. Plan with checkpoints (each ≤ ~1–2 h, push at each)

> **Before each checkpoint: fine-grained planning step** (README §8): files, functions with signatures, tests first,
> library check, risks → written down and OK'd by your human (subagents: by the coordinating session), then implement.

1. **Step 0 + Zod schema + repository** (1.5 h): schema, rules 1–8, lint W1–W3, `FileCaseRepository`, `toCaseSummary`, tests. ✔ all 3 cases load; each broken copy fails with the right rule.
2. **RuleAnalyzer** (1.5 h): lexicon, acts, follow-up inheritance, fuzzy match; table-driven tests (≥ 40 utterances). ✔ p95 < 30 ms over the table.
3. **RuleDisclosurePolicy** (2 h): release rules incl. untruths, gates, caps, deflections, end triggers; table tests per rule. ✔ every row of §4.3 has a test.
4. **Engine + stubs + TemplateSpeaker** (2 h): `respond`/`open`/`commit`/`snapshot`, `SpeakerContext` builder, autocommit, `createEngineFactory`, contract tests (§7). ✔ contract suite green with `TemplateSpeaker`.
5. **Turn log + CLI** (1 h): `createTurnLogger`, `buildTurnLogLine`, `chat.ts`. ✔ manual: 10-turn CLI chat on angina/P-downplayer, log file has 11 valid lines. **→ M2 (fake LLM)**
6. **Integrate T-CM3** (0.5–1 h, with T-CM3): `defaultDeps()` uses real parts; CLI with `--speaker llm` after the human's yes. Optional: `LlmAnalyzer` with timeout (1 h).

## 7. Test plan (all without network)

- `cases.test.ts`: all cases valid; one broken copy per rule 1–8; lint W1/W2 found where expected.
- `analyzer.test.ts` (table): "Do you smoke?" → `[smoking]`, closed_question · "How many a day?" with previousTopics `[smoking]` → `[smoking]` · "What brings you in today?" → open_question · "That sounds really worrying." → empathy_statement · "Does the pain go anywhere, like your arm?" → `[pain_radiation]` · "Do you smoke and drink?" → `[smoking, alcohol]`, multi_question · "Any dyspnoea on exertion?" → jargon · "Do you smoak?" → `[smoking]` (fuzzy) · "" → unclear · "Nice weather today" → small_talk · "Earlier you said a glass at the weekend" → points_out_discrepancy.
- `policy.test.ts` (angina, P-downplayer unless noted): spontaneous `F-headache` released on turn 0 · open question releases ≤ 2 open_question facts, `F-pain` first · `F-radiation` hidden until `pain_radiation` asked · `F-smoking` vague → full on a later turn · same-turn double ask does not jump to full · `F-alcohol` lie → `untruth` → caught on `follow_up:alcohol` → `corrected` with cue · P-worrier `F-alcohol` caught by `empathy_statement` · P-worrier `F-smoking` override: `specific_question`, full at once · `F-med-bp` honest_error clarified by `asks_medication_list` · pneumonia `F-onset` contradiction: statement 0, statement 1, then resolved (not resolved before statement 1 was heard) · t2dm `F-wound` gated: rapport 0.4 → withheld (deflection only if no other associated_symptoms fact released), rapport 0.65 → released · `travel` asked in angina → `not_in_case` · `I-concern` (P-downplayer) needs empathy + rapport ≥ 0.6 · end trigger `summary` → `plan.end.exitLine` · cap: 5 addressed facts → 3 released, 2 held · plan is pure (deep-frozen state passes).
- `engine.contract.test.ts`: copy the 5 behaviours of `packages/shared/test/fakeEngine.test.ts` and run them against `createEngineFactory()` with `TemplateSpeaker` (exact texts may differ; assert stages and refs). Plus: interrupted mid-sentence → fact in that sentence unheard, earlier sentence heard · respond without commit → autocommit event · abort signal → `done.aborted = true` and no stage change until commit · `SpeakerContext` contains no hidden `truth`/`label`/unreleased `lay` (serialise + search) · scripted `FakeLlmClient` output with markup is parsed into clean text + refs.
- `log.test.ts`: `buildTurnLogLine` output validates against a Zod mirror of `TurnLogLine`; logger writes to a temp dir, one parseable line per call, no extra pino fields.

## 8. Acceptance criteria

- `npm run check` green; engine tests run in < 10 s, no network.
- All cases load through `FileCaseRepository` with zero errors.
- Contract suite passes against the real engine (TemplateSpeaker and FakeLlmClient).
- `analyze + plan` p95 ≤ 30 ms on the analyzer table (logged by a test).
- CLI chat works offline (`--speaker template`) and writes valid turn logs.
- Exports in §3 exist with JSDoc; T-CM4 can switch `ENGINE=real` without code changes beyond imports.

## 9. Risks and gotchas

- **Topic coverage is the quality bottleneck.** Missing lexicon entries turn into `not_in_case` → "Not that I've noticed" for a real symptom (worst failure). Prefer recall over precision; log `topics: []` turns and grow the lexicon from CLI sessions. A missed topic must lead to "no deflection", not to a false negative: emit `not_in_case` only for topics the analyzer actually detected.
- Persona overrides replace whole fields; `reveal` override without `vague` on a `vague_then_full` base is fine (base `vague` ignored).
- `follow_up` must compare against `spokenAtTurn` (heard), not the release turn; otherwise an interrupted vague answer jumps to full.
- Contradiction vs `follow_up:x` in `resolvedWhen`: statements first, then resolution (pneumonia `F-onset`).
- `MARKUP_PATTERNS` regexes are global (`/g`): use `matchAll` or `new RegExp(src, flags)`; never `.test()` on the shared instance (stateful `lastIndex`).
- Timing: `analyzeMs`/`planMs` via `performance.now()`; inject `now` for tests.
- The engine must not import LiveKit or Fastify (keep it framework-free; T-CM4 depends on it, not the other way round).

## 10. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM2 done: @vip/engine exports createEngineFactory, FileCaseRepository, toCaseSummary, loadEngineConfig, createTurnLogger, buildTurnLogLine, TemplateSpeaker; release rules per CONTRACTS §1 0.2.1; ENGINE=real ready for T-CM4; CLI: npm run chat -w @vip/engine. Known gaps: …`
