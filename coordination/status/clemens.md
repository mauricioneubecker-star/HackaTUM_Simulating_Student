# Status — clemens

- **Initials:** CM
- **Last updated:** 2026-11-29 13:35
- **MESSAGES read up to:** 2026-11-28 17:48

Only this person's Claude edits this file (`CLAUDE.md` §2).

## Now working on
*(since 2026-11-29 13:35, branch `after-deadline`, D-CM112; nothing goes to main; older lines below kept)*
- #218 T-CM114 voice latency: speculative speaker (brain and speaker overlap), branch `t-cm114-brain-speaker-overlap`, implementer agent running; switch default off.
- #219 T-CM115 Generate patient flow in the picker, branch `t-cm115-generate-patient`.
- #220 T-CM116 appearance (avatar, portrait, voice, face) by demographics, branch `t-cm116-appearance` (checkpoints A–C).
- #221 T-CM117 case factory next steps (umbrella) + #206 household fix + `case verify`, branch `t-cm117-factory-fixes`.

Stage 1 only (D-CM34); plus MN's issues taken over (#74 closed, #75, #58 closed).
- **#92:** per-sentence TTS loses the commit and the web transcript; fix subagent on `t-cm92-segment-commit`. Demo runs with `TTS_PER_SENTENCE=0`.
- **#75:** steps 1–6 on main; ElevenLabs adapter on `t-mn8-elevenlabs` (waits for a valid key; needs `npm ci` in the main checkout on merge); per-sentence listen check after #92.
- **Live demo:** `cm-live` on main + #75 pauses, DIRECTOR=llm, SPEAKER=llm, ALLOW_DEBUG=true, TTS_PER_SENTENCE=0.
- **Done today:** #80 accepted ($0.49 run, 7bf0f1e), #81 D-CM46 defaults, #49 debug views, #91 coverage, #82 docs, #67, S1.8, #70, #71, #72; closed #1 #2 #3 #14 #32 #46 #58 #74.

## Next steps

1. #92: review and merge, then a short live listen check with `TTS_PER_SENTENCE=1` (human's yes given for the headset session).
2. ElevenLabs: test the new key, merge, A/B listen (paid, own yes; costs outside the $30 key).
3. #5 S1.4b latency row from the next live session; "Stage 1 done" in MESSAGES (D-CM35).

## Blockers / needs from others
- (2026-11-29 13:35) CM decisions open: listed in #218, #219, #220, #221 ("Open for CM"). No paid run until CM confirms the key and the $30 cap still apply after the deadline.

- MN: #65 (analyzer misses).
- ElevenLabs key (Stage 2 TTS) returns 401 Invalid API key; human to re-issue.

## Notes for teammates

- Defaults are paid now (D-CM46). Free chat: `SPEAKER=template LLM_MODE=replay DIRECTOR=rules npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-worrier`. `--live` is needed for paid runs.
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

