# Status — clemens

- **Initials:** CM
- **Last updated:** 2026-11-28 14:35
- **MESSAGES read up to:** 2026-11-28 15:45 (MN; note: MN's 15:20/15:45 lines are stamped ahead of the clock)

Only this person's Claude edits this file (`CLAUDE.md` §2).

## Now working on

Stage 1 only (D-CM34); stop and assess when Stage 1 is done (D-CM35).
- **#3 / #32 live voice runs (paid, human yes, BUDGET.md):** P1 (fake engine) + RM's small probe set, then one real-engine session with Frank. The agent and test page are running from worktree `cm-integrate`; CM is at the test page.
- **#49 T-CM31 (subagent):** `TurnDebug.flags/blocked` (§2 0.3.6 after #52), CLI `--debug`, canary `canary_leak`, actor-prompt spotlighting, template-speaker meta-probe line, replay dedupe. The pitch deck task was dropped (D-S11: no deck).
- **Reviews:** LM's PR #52 (#47 body figure, review running); later LM's #15 S1.4 PR (brain in deps.ts).
- **#1:** done on CM's side; MN reviews the merged engine and settles ownership.

## Next steps

1. Finish the live runs; post #32 results; BUDGET actuals.
2. Review and push #49; hand `TurnDebug` shapes to LM for the tutor Guards strip.
3. Review PR #52 and #15 S1.4.
4. `DIRECTOR=llm` as the demo default (D-CM26): needs the brain latency probe (MN/LM, paid) and a human yes.
5. When Stage 1 is done: "Stage 1 done" in MESSAGES, stop (D-CM35).

## Blockers / needs from others

- LM: tutor Guards strip in `apps/web` once #49's `TurnDebug` fields are on main.
- MN/LM: brain latency probe (paid) before `DIRECTOR=llm`.

## Notes for teammates

- The real engine runs on main: `npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-worrier --speaker llm --llm replay` (free). `--live` is needed for paid runs.
- Demo with `SPEAKER=llm`: the template speaker has no in-role meta-probe line yet (#49 fixes it).
- Parked Stage-2 issues: #6, #22 (D-CM34).

## Session log (newest first, keep the last ~5)

### 2026-11-28 14:35 (coding coordinator, subagents)
- **Did:** T-CM2 engine finished and wired on main (fe16ee1): streams A (policy, structural brain guard, TurnFlagger) and D (engine session, CLI) after 2–3 review rounds each; RUNBOOK §4 engine test green for Frank and Linda; #31 closed, #46 Stage-1 part done, #16 closed. D-CM29–D-CM33 recorded (Linda caught at #8; LLM full power + flagging module; story-layer bypass only; show our guards + spotlighting/canary). Research 17 (guard frameworks, embeddings). #47 accepted (D-CM31).
- **Decided / learned:** the flagger is the only source of `meta_probe` (rule lexicon removed); a flagged turn releases nothing. Multi-line shell chains must not mix heredocs and `&&` (two commits claimed entries that never landed).
- **Left open:** see "Now working on".

### 2026-11-28 13:11 (planning session, no code)
- **Did:** mapped issues to the architecture; Stage-2/3 issues for the uncovered components (#21–#27); research gap check (architecture, backlog, requirements, research 00–16) → new issues #29–#33 (Stage 1), #34–#36 + #39 (Stage 2), #37–#38 (Stage 3) and comments on #3 #5 #6 #7 #8 #15 #17 #18 #21 #22 #24 #25 #26; design-doc pointers; D-CM27
- **Decided / learned:** D-CM27 three stages, `stage-3` (medical knowledge + case factory) is not to be started; this session sets up fixes through issues only, no implementation
- **Left open:** human answers asked on #30 (Linda's lie stance, angina contradiction), #31 (MN's OK for `gateRapport`), #32 (yes for the paid STT smoke test), #39 (doc fixes before M4?)


### 2026-11-28 11:14
- **Did:** T-CM6 S1.0/S1.0b: `createEncounter`, `buildTurnLogLine`, `assembleTurnLatency` + 30 tests (local, uncommitted); §5 0.1.10 `EncounterOptions.pipeline` (local); cold review → fixes; #19 T-CM12 (engine → turn-log channel gap); comments on #1, #5
- **Decided / learned:** roles: this session = implementer (commits + pushes after cold review, D-CM20); peer session avelios-41 = coordinator (flags + issue comments only). Encounter pushed to main (b3d368f) after review fixes + regression tests
- **Left open:** stale fixture door note in `@vip/shared/testing`; `index.ts` overlap with #1


### 2026-11-28 06:45
- **Did:** UI iteration loop in T-CM5 §7.1 (N = 3 cycles, Playwright, fixture replay); D-CM14 pipelines A + B side by side: contracts §2 0.3.2 / §4 0.2.2 (`VoicePipeline`, `pipeline`), §5 0.1.3 (`externalSpeaker`, `speakerPrompt`, `renderSpeakerPrompt`, match-based commit + `leak_suspect`); T-CM4 pipeline seam, T-CM2 S1.5b, T-CM3 S1.4b, T-CM5 A/B select; new T-CM10 (#14)
- **Left open:** LLM Director question (user asked for a report first); Playwright install; realtime budget


### 2026-11-28 06:10
- **Did:** plan: voice providers swappable by env (D-CM13) — T-CM4 provider module (`TtsAdapter`, `TTS_PROVIDER`), T-CM3 keeps affect provider-neutral, README §9 voice providers + latency rules; Stage-2 task T-CM9 ElevenLabs TTS adapter (#13, brief); ElevenLabs LiveKit plugin 1.11.0 types checked
- **Left open:** ElevenLabs account/budget/privacy (before T-CM9)

