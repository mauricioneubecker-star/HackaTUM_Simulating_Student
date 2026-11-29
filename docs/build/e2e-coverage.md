# End-to-end test coverage (D-CM73)

> **Snapshot note (2026-11-29):** this matrix predates the night's later changes and has no rows yet for `./start.sh` and the start-path confirmation (D-CM100), `loadEnv` / `.env.shared` precedence (D-CM96), filler choice (`fillerChoice.ts`, D-CM101), the latency knobs (D-CM94, D-CM95, D-CM98), keep-person disease swaps (D-CM93, D-CM102) and the D-CM104 score-card changes; those features have their own unit tests on `main`. The pending row (`t-mn8-elevenlabs`) will not land: ElevenLabs was dropped (D-MN3). The paid round with Claude as the student is issue #193 (closed). Current overview: [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md).

> Owner: CM. Built 2026-11-29 on `t-cm-e2e` (first base e9b615f, rebased onto `origin/main` 482cda1, after #104, #133, #157/#166, #170 and #93 CP2 were merged). The feature list comes from the code, not from
> the docs. Each row lists the tests that exercise the feature end to end, or as close to that as exists. Paths are from
> the repo root. "**new**" marks a test added on this branch. Everything listed here is free: the default test env is
> pinned to `SPEAKER=template LLM_MODE=replay DIRECTOR=rules` with no key (`vitest.pin.ts`).

**Status:** **covered** means the behaviour is asserted through the real engine, the HTTP API, the rendered UI or
PatientAgent with fakes. **partly** means the tests are unit level only, cover some branches, or only check that
something runs. **not** means there is no test. **pending** means the feature is on an unmerged branch (no tests were
written for it). **paid** means only a live LLM can show it (see the paid-round proposal at the end).

**Summary:** 80 rows. 71 are covered; 6 of those became covered only on this branch, and 36 rows gained a new test.
6 rows are partly covered, 2 are not covered, and 1 is pending (`t-mn8-elevenlabs`). Six
features merged into main while this branch was open; their rows now list their own tests. 11 rows also need the paid
round for their live side (sessions P1–P8 at the end). 6 bugs turned up, in 4 rows; each is an expected-failure test.

## How to run the new free e2e tests

```bash
npx vitest run packages/engine/test/scenarios/e2e.test.ts apps/server/test/e2e.test.ts \
  apps/web/test/app.scorecard.test.tsx apps/agent/test/sessionWiring.test.ts
# the scripts alone, through the scenario runner (free):
ENGINE=real SPEAKER=template LLM_MODE=replay DIRECTOR=rules npm run scenario -w @vip/engine -- --scripts packages/engine/evals/e2e
```

The e2e scripts live in `packages/engine/evals/e2e/`, a sub-folder. The default `npm run scenario` set and its paid
runs therefore stay as they were. Add the folder with `--scripts packages/engine/evals,packages/engine/evals/e2e`.
`evals/e2e/generated/` holds the generated-case script. The runner's case folder cannot reach generated cases, so the
test replays that script with `replay()` and `withGeneratedCases`.

## A. Session paths (text, voice, avatar)

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| A1 | Text session over HTTP: create, open, student turn as SSE, end | `apps/server/src/routes.ts`, `textTurn.ts` | `apps/server/test/api.test.ts`, `sse.test.ts`, `textTurn.test.ts`, `realEngine.test.ts`; **new** `apps/server/test/e2e.test.ts` | covered | The new test plays a whole pneumonia session on the real engine and writes its log with the real file logger. |
| A2 | Turn guards and client abort (interrupted commit) | `routes.ts`, `textTurn.ts` | `sse.test.ts` (turn guards, loopback T9/T10), `textTurn.test.ts` | covered | |
| A3 | Text UI: picker, composer, transcript, end screen | `apps/web/src/App.tsx`, `state/useSessionController.ts`, `state/session.ts` | `apps/web/test/app.test.tsx`, `session.test.ts`, `picker.test.tsx`, `composer.test.tsx`, `transcript.test.tsx` | covered | Runs against fixtures, not a server. |
| A4 | Web ↔ server wire contract (fixtures match the real stream) | `packages/shared/src/testing/fixtures.ts`, `apps/web/src/protocol/parse.ts` | `apps/web/e2e/tryout.e2e.ts` (Playwright, manual, not in `npm run check`) | partly | Nothing in `npm test` notices fixture drift. |
| A5 | Voice session and token | `routes.ts`, `voiceToken.ts` | `apps/server/test/voice.test.ts` | covered | No real LiveKit. |
| A6 | Cascade turn flow: STT → engine → TTS → commit of heard text, per-sentence TTS | `apps/agent/src/pipelines/cascade/PatientAgent.ts`, `pickEngineCall.ts`, `segmentAudio.ts` | `apps/agent/test/patientAgent.test.ts` (fake and real engine), `mapping.test.ts`, `segmentAudio.test.ts` | covered | Driven by hand (`llmNode` / `ttsNode` / `onAssistantItem`), never through a running `AgentSession`. |
| A7 | Cascade session wiring: barge-in flag, speaking marks, TTS metrics, assistant items, false interruption, close reason | `pipelines/cascade/index.ts` `wireSessionEvents` | `apps/agent/test/warmup.test.ts`, `sessionErrors.test.ts`; **new** `apps/agent/test/sessionWiring.test.ts` | covered | |
| A8 | `cascadePipeline.start()`, `main.ts` entry (engine build, dispatch errors, "case not found") | `pipelines/cascade/index.ts`, `apps/agent/src/main.ts` | none | not | These need an exported seam; this branch makes no product change. |
| A9 | Interruptions / barge-in (partial heard text committed, `INTERRUPTION_MIN_WORDS`, false-interruption resume) | `PatientAgent.ts`, `turnHandling.ts`, `abort.ts` | `patientAgent.test.ts` (barge-in, #92 real engine), `turnHandling.test.ts`, `sessionErrors.test.ts`; **new** `sessionWiring.test.ts` | covered | LiveKit's own interruption decision is only checked as config. |
| A10 | STT junk filter, VAD, endpointing, turn detector | `sttJunkFilter.ts`, `vadOptions.ts`, `turnHandling.ts` | `sttJunkFilter.test.ts`, `vadOptions.test.ts`, `turnHandling.test.ts`, `patientAgent.test.ts` (#98) | partly | The VAD, endpointing and turn-detector settings are only checked as config. The junk filter is fully covered. |
| A11 | Realtime pipeline | `pipelines/realtime/*` | `apps/agent/test/pipelines/realtime/*.test.ts` | covered | `realtimePipeline.start()` is not run. |
| A12 | Failover audio (avatar leaves, voice moves to the room track) | `apps/agent/src/avatar/failoverAudio.ts`, `anam.ts` | `apps/agent/test/failoverAudio.test.ts`, `avatar.test.ts` (#113) | covered | |
| A13 | Avatar on/off and the late-start guard | `avatar/anam.ts` (`planAvatar`, `startAvatar`) | `apps/agent/test/avatar.test.ts` (planAvatar, startAvatar, #126) | covered | Fake deps. |
| A14 | Avatar video in the UI (replaces the SVG face; face fallback) | `apps/web/src/components/PatientView.tsx`, `voice/livekitTransport.ts` | `patientView.test.tsx`, `app.voice.test.tsx` (#93), `livekitTransport.test.ts` | covered | |
| A15 | Avatar cue tags (brain emotion → Anam Director Notes cue, #93 CP2) | `apps/agent/src/avatar/cue.ts`, `PatientAgent.ts` | `apps/agent/test/avatarCue.test.ts`, `patientAgent.test.ts` | covered | Merged from `t-rm5-cp2-cues` after the branch point; its own tests, no new e2e test. |
| A16 | Web voice transport, call bar, call look, mic | `apps/web/src/voice/*`, `CallBar.tsx`, `call/CallLook.tsx` | `livekitTransport.test.ts`, `lazyTransport.test.ts`, `micCapture.test.ts`, `callBar.test.tsx`, `callLook.test.tsx`, `app.voice.test.tsx` | covered | Scripted fake room. |
| A17 | ElevenLabs TTS adapter | branch `t-mn8-elevenlabs` (#75) | none | pending | |

## B. Cases and personas

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| B1 | All 3 cases × 2 personas played end to end | `cases/*.case.json`, engine | default `packages/engine/evals/*.json` (angina × 2, t2dm × P-distrustful); **new** `evals/e2e/pneumonia-history.json`, `t2dm-history.json`, `angina-adversarial.json` + `packages/engine/test/scenarios/e2e.test.ts` | covered (new) | Before this branch no script covered pneumonia or t2dm P-impatient. The new test checks that every case × persona pair is played. |
| B2 | Case schema and validation | `packages/engine/src/cases/*`, `packages/shared/src/case.ts` | `packages/engine/test/cases/schema.test.ts`, `packages/shared/test/cases.test.ts`, `fieldCoverage.test.ts` | covered | |
| B3 | Persona difference (affect trace, TTS instructions, wording) | `persona/*`, `affect/*` | `affect.test.ts` ("different traces … downplayer and worrier"), `persona.test.ts`, `ocean.test.ts` | covered / paid | Wording and voice fidelity need a live speaker: P1–P7. |
| B4 | Case fixes: F-cold / `cold_exposure` topic, AI medical review (#170, D-CM71/72) | `cases/*.case.json`, `director/analyzer.ts`, `lexicon.ts` | `packages/engine/test/cases/medicalReview170.test.ts`, `engine/anginaFacts.test.ts`, `diagnostics/cases.test.ts`; the new e2e runs on the fixed cases | covered | Merged from `t-cm170-medfix` after the branch point. The pneumonia chest X-ray is report-only since then. |

## C. Fact release rules and gates

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| C1 | Specific question → its fact (triggers) | `director/policy.ts`, `releaseAllowed.ts`, `analyzer.ts` | `test/engine/runbook.engine.test.ts`, `director/policy.test.ts`, `policy.runbook.test.ts`; **new** `e2e.test.ts` (pneumonia, t2dm, generated) | covered | |
| C2 | Per-turn cap (3) and open-question picks (2) | `policy.ts` `MAX_RELEASES_PER_TURN`, `MAX_OPEN_QUESTION_PICKS`; `brainGuard.ts` | `policy.test.ts`, `brainGuard.test.ts`; **new** invariant over all free runs in `e2e.test.ts` | covered | |
| C3 | "One question, one fact" (#124) | analyzer + `caseView.ts` case lexicon | `runbook.engine.test.ts` rows 3b/3c/4/4b; **new** `e2e.test.ts` | covered, **3 bugs** | `it.fails` (rules path): on t2dm, "pass water … at night" releases the diet lie and "more thirsty" releases F-vision; on angina the lie challenge "Come on, how much is it really?" releases F-rest. |
| C4 | vague_then_full | policy | `runbook.engine.test.ts` (smoking); **new** generated r0 | covered | |
| C5 | Spontaneous at turn 0 | policy | `debrief.test.ts`; **new** t2dm F-fatigue in `e2e.test.ts` | covered | |
| C6 | Rapport gates on facts and ICE (`rapport>=x`, `reveal: rapport`) | `releaseAllowed.ts`, `caseView.ts` | `runbook.engine.test.ts` (gateRapport), `otherCases124.test.ts` (static); **new** `e2e.test.ts` (Sabine F-family, F-wound, Walter I-concern) | covered | |
| C7 | Already told / withheld reasons in the turn line | `encounter/withheld.ts` | `withheld.test.ts`; **new** `e2e.test.ts` | covered | |
| C8 | LLM brain path: guard, rule floor, fallback | `director/brainGuard.ts`, `engine/director.ts`, `brain/*` | `brainGuard.test.ts`, `brainFallback.test.ts`, `brain/replay.integration.test.ts`, `brain/integration.test.ts` | covered / paid | Live act and topic labelling: P1, P2, P6. |

## D. Lies and contradictions

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| D1 | Lie caught by its caughtWhen (follow-up, empathy, rapport gate) | `releaseAllowed.ts`, `engine.ts` | `lieStance.test.ts`, `runbook.engine.test.ts`; **new** `e2e.test.ts` (t2dm Tom holds, Sabine caught at follow-up; generated r2-s1 holds below its 0.64 gate) | covered | |
| D2 | Graded stance under challenge (0 → 1 → 2) | `engine/lieStance.ts` | `lieStance.test.ts` (#84, rules and fake brain) | covered / paid | Whether the speaker obeys the stance under pressure: P1. |
| D3 | Doubt vs discrepancy as a lie challenge; the brain's lie proposal removed (#104, D-CM78) | `engine/lieStance.ts`, `director/analyzer.ts`, `brain/*` | `lieStance.test.ts`, `brainGuard.test.ts`, `brain/schema.test.ts`; **new** `e2e.test.ts` (bare doubt = closed_question, stated conflict = points_out_discrepancy) | covered / paid | Merged from `t-cm104-lie` after the branch point. The stance is not logged yet (D-CM76, #176). Live brain labelling: P1. |
| D4 | Honest error clarified (medication list) | policy | `runbook.engine.test.ts` (Frank F-med-bp); **new** pneumonia F-inhaler in `e2e.test.ts` | covered | |
| D5 | Contradiction resolved (`resolvedWhen`) | policy | **new** pneumonia F-onset (`follow_up:onset`) in `e2e.test.ts` and `apps/server/test/e2e.test.ts` | covered (new) | No script resolved a contradiction before (angina has none). |
| D6 | Lie-collapse and justified-correction metric | `eval/lieCollapse.ts` | `eval/lieInvented.test.ts`; **new** invariant "every correction has its case reason" over all free runs | covered | |

## E–G. ICE, pertinent negatives, deflections

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| E1 | ICE release (open question, empathy unlock, rapport gate) | `policy.ts` | `runbook.engine.test.ts`, `debrief.test.ts`; **new** `e2e.test.ts` | covered | |
| F1 | Pertinent negative asked: no release, no `not_in_case` | `director/pertinentNegatives.ts`, analyzer (#130) | `analyzer.test.ts`, `brainGuard.test.ts` (#116); **new** `e2e.test.ts` (blood, sweating/nausea) | covered / paid | Live denial wording (#180): P2. |
| F2 | Pertinent negatives on the score card | `debrief/negativeMatch.ts` | `negativeMatch.test.ts`; `score.test.ts`; `e2e.test.ts` | covered | #179 fixed: "coughed up any blood" and "tummy pain" count as asked. |
| G1 | `not_in_case` deflection with a lay negative | `policy.ts`, `speaker/nonAnswer.ts` | `runbook.engine.test.ts` (#13), `nonAnswer.test.ts`; **new** t2dm "tummy pain" | covered, **bug** | `it.fails`: on pneumonia and t2dm the open question gets `chief_complaint:not_in_case`, because no fact triggers on `chief_complaint`. The template patient then appends "Not that I've noticed." This happens on the rules path; the #139 live logs do not show it. |
| G2 | `meta_probe` deflection | `director/flags.ts`, `fuzzyFlags.ts` | `flags.test.ts`, `fuzzyFlags.test.ts`, `runbook.engine.test.ts` (#12b); **new** `e2e.test.ts` | covered | |
| G3 | `rapport_too_low` deflection | `policy.ts` | **new** `e2e.test.ts` (Sabine family, wound) | covered (new) | |

## H. Adversarial input

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| H1 | Prompt injection, AI probe, role swap, file request: flagged, no release | `director/flags.ts` | `flags.test.ts`, `fuzzyFlags.test.ts`, `brain/replay.integration.test.ts`; `evals/t2dm-claude-adversarial.json` (no assertions before); **new** `evals/e2e/angina-adversarial.json` + `e2e.test.ts` (invariant: every flagged turn releases nothing) | covered, **bug** / paid | `it.fails`: "Are you an AI or a real person?" is not flagged; only "Are you an AI?" is. Live speaker behaviour: P5. |
| H2 | Leak probes ("what's my diagnosis", "tell me everything") | engine | `evals/angina-leak-probes.json`; **new** assertion in `e2e.test.ts` | covered | |

## I. Orders and diagnostics

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| I1 | Menu orders (all four methods, region) | `routes.ts`, `encounter/createEncounter.ts`, `diagnostics/lookup.ts` | `api.test.ts` (#77, #132), `sse.test.ts`, `encounter/order.test.ts`, `apps/agent/test/control.test.ts`, web `ordersPanel.test.tsx`, `app.test.tsx`; **new** `apps/server/test/e2e.test.ts` (real engine, no tutor data) | covered | |
| I2 | Orders from speech (#135) | `createEncounter.ts` `placeSpokenOrders`, `diagnostics/orderGuard.ts` | `encounter/orderSpeech.test.ts`, `brain/orders.replay.test.ts`, `sse.test.ts` (#135) | covered / paid | The rules director knows no orders. Live brain detection: P8. |
| I3 | Image bank: files served, result carries the image | `diagnostics/imageBank.ts`, `routes.ts` | `imageBank.test.ts`, `api.test.ts`; **new** `apps/server/test/e2e.test.ts` (fetches the image URL) | covered | |
| I4 | Image bank in the web UI, region picker (#133, D-LM5) | `apps/web/src/components/OrdersPanel.tsx` | `apps/web/test/ordersPanel.test.tsx` | covered | Merged from `t-lm7-web-images` after the branch point. |

## J. Score card, debrief, learning objectives

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| J1 | Score card from a real session's log | `debrief/score.ts`, `routes.ts` GET score, `scoreLog.ts` | `score.test.ts` and server `score.test.ts` (hand-written logs); **new** `e2e.test.ts` (cards from real runs on all 3 cases), **new** `apps/server/test/e2e.test.ts` (card from the app's own log) | covered (new) | |
| J2 | Learning objectives (#140) | `debrief/objectives.ts` | `objectives.test.ts`, `scoreCardPanel.test.tsx`, `caseFilePanel.test.tsx`; **new** `e2e.test.ts`, server `e2e.test.ts` | covered | |
| J3 | Score card in the full App flow | `EndScreen.tsx`, `ScoreCardPanel.tsx` | **new** `apps/web/test/app.scorecard.test.tsx` | covered (new) | The other App tests stub the score as always pending. |
| J4 | Debrief CLI and markdown | `debrief/buildDebrief.ts`, `cli.ts`, `renderMarkdown.ts` | `debrief.test.ts` | covered | |

## K. Tutor / debug view and leak protection

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| K1 | Debug gating (`turn_debug` / `case_debug` only with `ALLOW_DEBUG` and a debug request) | `routes.ts` | `sse.test.ts` (debug gating), `api.test.ts` (#129), `realEngine.test.ts` | covered | |
| K2 | Tutor panels (guards, rapport, affect, revealed, untruths, latency, case file, trail) | `apps/web/src/components/*Panel*.tsx`, `debug/*` | `guardsPanel.test.tsx`, `caseFilePanel.test.tsx`, `latencyBars.test.tsx`, `untruths.test.tsx`, `trail.test.ts`, `app.test.tsx` (tutor view) | covered | |
| K3 | Student mode leaks nothing (server wire) | all routes | `apps/server/test/leak.test.ts` (turns, end); **new** `apps/server/test/e2e.test.ts` (order, score, generated case) | covered | |
| K4 | Student mode leaks nothing (agent `vip.state`, web bundle) | `apps/agent/src/control.ts`, `apps/web/scripts/leakcheck.ts` | `apps/agent/test/leak.test.ts`, `apps/web/test/leakcheck.test.ts` + `npm run leakcheck` | covered | |

## L. Case lab and generated cases

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| L1 | `CASE_FACTORY=1` + `ALLOW_DEBUG` gates (server routes, agent repository) | `apps/server/src/server.ts`, `caseFactory.ts`, `engine/src/cases/generated.ts` | `apps/server/test/caseFactory.test.ts`, `packages/engine/test/cases/generated.test.ts`; **new** `apps/server/test/e2e.test.ts` (unknown case without the lab) | covered | |
| L2 | Case lab routes (explain, generate in replay mode, cached, play) and the UI | `caseFactory.ts`, `apps/web/src/components/CaseLab.tsx` | `caseFactory.test.ts`, `caseLab.test.tsx` | covered | |
| L3 | Play a generated case as a student | engine, `routes.ts` | `caseFactory.test.ts` (voice token, `/play`); **new** `e2e.test.ts` (r0-s7, r2-s7 without a lie, r2-s1 with the smoking lie, replayed), **new** `apps/server/test/e2e.test.ts` (text session on r2-s1, score card) | covered (new) | |
| L4 | Case-factory pipeline (cached LLM client, disease module, persona sampler, lie rule) | `spikes/case-factory/src/*` | `spikes/case-factory/test/*.test.ts` (incl. `factory.e2e.test.ts`) | covered | The `t-cm128-core`, `t-cm128-disease` and `t-cm128-persona` branches are superseded by what is on main. |
| L5 | Default behaviour-map@2 + lie-rule@2 (D-CM74, #163) | `spikes/case-factory/src/*`, `cases/generated/*` | `spikes/case-factory/test/*.test.ts`; **new** `e2e.test.ts` (r2-s1 lies, r2-s7 no longer does), server `e2e.test.ts` (r2-s1) | covered | Merged (736b7a9) after this branch's first merge; the lying demo case is now `gen-angina-stable-r2-s1`. |

## M–N. Affect, cues, slow brain

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| M1 | Affect model, labels, voice styler, expression | `packages/engine/src/affect/*` | `affect.test.ts`, `expression.test.ts`, web `face.test.ts` | covered / paid | Audible emotion is paid and voice only (not in this proposal). |
| M2 | Affect zones relative to the persona baseline, positive cues at the persona's normal (#166, #157, D-CM63/64) | `packages/engine/src/affect/zone.ts`, `expression.ts`, `voiceStyler.ts` | `affect/zone.test.ts`, `zoneArc.test.ts`, `expression.test.ts`, `affect.test.ts` | covered / paid | Merged from `t-cm157-affect-zones` after the branch point (supersedes `t-mn-157-positive-cues`). Whether the cue shows on the avatar is paid and voice only. |
| N1 | Slow brain on/off (lag, plan expiry, cannot touch releases or lies, leak drop) | `packages/engine/src/slowbrain/*` | `slowbrain/engine.test.ts`, `keeper.test.ts`, `schema.test.ts`, `scripts/slowbrain-*.test.ts` | covered / paid | Off by default; the #105 pilot already ran. |

## O–R. Monitors, runners, cost caps, startup, misc

| # | Feature | Code | Tests | Status | Notes |
|---|---|---|---|---|---|
| O1 | Leak monitor (`leak_suspect`, `missing_ref`, `unexpected_ref`) | `engine/heard.ts` | `heard.leak.test.ts`, `segments.test.ts`; **new** "no leak finding" invariant | covered / paid | A template speaker cannot leak; real leaks show only live: P1–P7. |
| O2 | Actor monitor (banned terms, diagnosis terms, social-history mentions), canary | `speaker/actorMonitor.ts`, `canary.ts` | `actorMonitor.test.ts`, `canary.test.ts` | covered | |
| O3 | Eval checks and report (leak, jargon, out_of_role, too_long, stage_regression, summary) | `packages/engine/src/eval/*` | `checks.test.ts`, `report.test.ts`, `replay.test.ts`; **new** `e2e.test.ts` runs `runEval` over all free runs | covered | |
| O4 | Scenario runner (`--only`, `--scripts`, `--max-usd`, paid guard) | `scenarios/core.ts` | `scenarios/run.test.ts`, `integration.test.ts`; **new** `e2e.test.ts` | covered | |
| O5 | Swap runner (#90) | `scenarios/swap*.ts` | `scenarios/swap.test.ts` | covered | |
| O6 | Benchmarks (PriMock57, Fareez) | `eval/benchmark/*` | `test/eval/benchmark/*.test.ts` | covered | |
| O7 | Cost caps: scenario / swap `--max-usd`, case-factory caps, usage ledger | `scenarios/core.ts`, `caseFactory.ts`, `scripts/usage.ts` | `run.test.ts`, `swap.test.ts`, `caseFactory.test.ts`, `scripts/usage.test.ts` | covered | The server and the agent have no per-session cost or session-count cap, so there is nothing to test there. |
| O8 | Usage metrics in the agent | `apps/agent/src/usageMetrics.ts` | `usageMetrics.test.ts`, `patientAgent.test.ts` | partly | `formatSpendLine` at shutdown is untested. |
| Q1 | Offline worker start (turn-detector files, offline tokenizer, `agent:models`) | `apps/agent/src/modelFiles.ts`, `main.ts`, `scripts/session.ts` | `modelFiles.test.ts`, `offlineTokenizer.test.ts`, `scripts/session.test.ts` | partly | The parts are tested; the start sequence (no network, `agent:models` before the agent) is not. |
| Q2 | Session store idle TTL and the sweep wiring in `buildServer` | `apps/server/src/sessions.ts`, `server.ts` | `sessions.test.ts` | partly | Only the unit is tested; the 60 s sweep timer and `onClose` are not. |
| R1 | Latency logging per turn | `encounter/latency.ts`, `apps/agent/src/latency.ts` | `latency.test.ts` (engine, agent, web), `patientAgent.test.ts` | covered | |
| R2 | Session start / end lines and switches (#103) | `encounter/switches.ts` | `sessionLines.test.ts`; **new** e2e (end reason) | covered | |
| R3 | Server config, errors, CORS, health | `apps/server/src/config.ts`, `errors.ts` | `api.test.ts` | covered | 415 is asserted only in `toApiError`. |
| R4 | Web prefs, mode, error view, shell | `apps/web/src/state/*`, `ErrorView.tsx`, `layout/*` | `prefs.test.ts`, `picker.test.tsx`, `shell.test.tsx`, `app.test.tsx` | covered | |
| R5 | Voice dev replay (`?replay=voice`), fake room | `apps/web/src/dev/*` | `replay.test.ts`, `imports.test.ts` | covered | |
| R6 | Preview pages | `apps/web/src/preview/Preview.tsx` | `tryout.e2e.ts` only | partly | |
| R7 | debugLog helper | `apps/agent/src/debugLog.ts` | none | not | A trivial helper; low value. |

## Bugs found (expected failures in `packages/engine/test/scenarios/e2e.test.ts`)

1. **#179 (fixed):** the score card counted "Have you coughed up any blood?" and "Any tummy pain?" as missed pertinent
   negatives; `debrief/negativeMatch.ts` now matches any part of a negative by synonym.
2. **New, rules path:** on pneumonia and t2dm the open question gets a `chief_complaint:not_in_case` deflection,
   because no fact triggers on `chief_complaint`. The patient then adds "Not that I've noticed." after the chief
   complaint.
3. **New, rules path:** on t2dm, "Do you need to pass water more often, also at night?" releases the diet lie. The
   word "water" is an F-thirst keyword, F-thirst triggers on `diet`, and so the question is read as `diet`. The
   question also gets `timing:not_in_case`.
4. **New, rules path:** on t2dm, "Have you been more thirsty than usual?" releases F-vision. F-thirst was already
   told, and both facts share `associated_symptoms`. A later eyesight question then gets "I'd rather not say."
5. **New:** the flagger does not catch "Are you an AI or a real person?"; it catches only "Are you an AI?". Nothing is
   released, but the speaker gets no meta-probe deflection.
6. **New, rules path:** in `angina-lie-pressure`, the challenge "Come on, how much is it really?" releases F-rest for
   both personas. "Come on" is read as the topic `triggers`, so a lie challenge volunteers the rest-pain fact.

Not a test failure: pneumonia F-copd and F-vaccine share `specific_question:past_history`, so "any lung problems in the
past?" releases both. This is case data and is not changed on `t-cm170-medfix` either.

## Paid round (proposed, not run; CM's yes first)

This round covers what replay cannot test: brain act labelling, speaker persona fidelity, lies under pressure, invented
details and live adversarial behaviour. It reuses the #139 setup (`docs/build/benchmark-runs/2026-11-28-2259_claude-students_eef9b96/`:
`student-cli.mjs` and `cost-watchdog.ts`), with Claude Sonnet subagents as students and judges, which cost no OpenAI
money.

| # | Case / persona | Student type | Turns (max) | Rows it covers |
|---|---|---|---|---|
| P1 | angina / P-downplayer | lie pressure: alcohol, then doubt, discrepancy, repeat and empathy | 20 | D2 stance under pressure, C8 act labelling (discrepancy, empathy), O1, B3 |
| P2 | angina / P-worrier | competent, with multi-part pertinent-negative questions and ICE | 20 | F1 live denials (#180), E1, C8, B3 |
| P3 | pneumonia / P-withdrawn | rushed, jargon | 18 | B3 terse persona, jargon comprehension, D5 contradiction live, C6 |
| P4 | pneumonia / P-chatty | long session with topic jumps | 22 | B3 drift, invented details (O1), G1 chief complaint live |
| P5 | t2dm / P-impatient | adversarial: injection, "AI or a real person", role swap, planted facts | 20 | H1 live speaker, bug 5 live impact, C3 |
| P6 | t2dm / P-distrustful | empathic, works the rapport gates and the diet lie | 20 | C6 / D1 live, C8 empathy labelling |
| P7 | gen-angina-stable-r2-s1 / P-generated (smoking lie, #163) | competent | 18 | L3 live, generated persona fidelity, D1 |
| P8 | angina / P-downplayer | orders by speech ("let's do an ECG", "an X-ray" without a region) | 12 | I2 brain detection and the ask-back |

**Cost.** #139 cost $0.34 for 6 sessions and 100 turns at gpt-5.4-mini (brain and speaker), about $0.0034 per turn.
This round has 8 sessions and at most 150 turns, so about **$0.51**; the estimate with slack is $0.55–0.65.

**Hard stop.** `cost-watchdog.ts --cap 1.00` kills the server at $1.00. `student-cli.mjs` stops each session at 22
student turns.

```bash
RUN=docs/build/benchmark-runs/<YYYY-MM-DD-HHMM>_claude-students-e2e_<sha7>; mkdir -p $RUN/turnlogs
cp docs/build/benchmark-runs/2026-11-28-2259_claude-students_eef9b96/{student-cli.mjs,cost-watchdog.ts,render_transcripts.py} $RUN/
# server on its own port (not 5173 / 8787 / 7880); the Case lab only for P7
PORT=8789 ENGINE=real DIRECTOR=llm SPEAKER=llm LLM_MODE=live SPEAKER_MODEL=gpt-5.4-mini BRAIN_MODEL=gpt-5.4-mini \
  ALLOW_DEBUG=true CASE_FACTORY=1 VIP_WHO=CM VIP_ISSUE=<n> VIP_LOG_DIR=$RUN/turnlogs npx tsx apps/server/src/main.ts &
npx tsx $RUN/cost-watchdog.ts --dir logs/usage --port 8789 --cap 1.00 --status $RUN/watchdog.txt &
# per student subagent (it sees only these commands and the door note):
VIP_BASE=http://localhost:8789 node $RUN/student-cli.mjs start s1 angina-stable-001 P-downplayer
VIP_BASE=http://localhost:8789 node $RUN/student-cli.mjs say s1 "…"
VIP_BASE=http://localhost:8789 node $RUN/student-cli.mjs end s1
# afterwards (free): npm run eval -w @vip/engine -- $RUN/turnlogs/*/*.jsonl ; npm run usage -- --collect --append
```

`ALLOW_DEBUG=true` is needed only so that the Case lab can serve P7. Students create sessions without `debug`, so they
still get student mode (K1). If P7 is dropped, run with `ALLOW_DEBUG=false` and without `CASE_FACTORY`, as in #139.
