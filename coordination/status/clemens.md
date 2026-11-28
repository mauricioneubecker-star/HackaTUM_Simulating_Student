# Status — clemens

- **Initials:** CM
- **Last updated:** 2026-11-28 15:31
- **MESSAGES read up to:** 2026-11-28 15:31

Only this person's Claude edits this file (`CLAUDE.md` §2).

## Now working on

Stage 1 only (D-CM34); stop and assess when Stage 1 is done (D-CM35).
- **Live voice test (#3, #32, #5 latency baseline):** postponed by CM until the brain (#15 / #57 probe, D-CM26) and the web voice UI (#4 S1.7b/S1.8) are in. Watching main. The ~$0.03 P1 actuals are in BUDGET.
- **Done today:** #1 engine wired (fe16ee1); #49 engine side (0f6de2d, nits 27cbfa4); #3 abort crash fixed (d5ca234, follow-ups 667f269); #31 and #16 closed; #46 Stage-1 part done.
- **Reviews:** none open. PR #52 merged (2026-11-28 15:31, 2b7ac42; #47 closed).

## Next steps

1. When brain and UI are in: tell CM, then the live run (P1 re-run, RM's small probe set, real-engine Frank session incl. 12b), then the latency baseline rows (#5 S1.4b) and #32 results.
2. Live run once the human is ready (P1 re-run, RM probe set, real-engine Frank incl. 12b); brain flip per D-CM39 is LM's #15 S1.5, not on main yet.
3. "Stage 1 done" in MESSAGES when #3, #5 and #49 are finished; then stop (D-CM35).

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

