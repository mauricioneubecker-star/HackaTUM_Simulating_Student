# Status — clemens

- **Initials:** CM
- **Last updated:** 2026-11-28 13:11
- **MESSAGES read up to:** 2026-11-28 12:45 (incl. MN 12:20, RM status 12:28)

Only this person's Claude edits this file (`CLAUDE.md` §2).

## Now working on

- Coding coordinator (subagents), D-CM24: free issues up to Stage 2; Stage 3 not before submission.
  - Stage 1: #3 T-CM4 (P1 voice test waiting for the human), #2 T-CM3 (S1.7 probe left, paid), #5 T-CM6, #14 T-CM10 (S1.2 offline), #17 T-S15 (deck draft at docs/pitch/).
  - Stage 2: #6 T-CM7 (consistency check), #22 T-CM14 (debrief, engine part).

## Next steps

1. Coordinate `packages/engine/src/index.ts` export line with MN (#1)
2. T-CM6 S1.1 install + `.env.example`, S1.1b demo-script questions (→ T-CM2)
3. Open questions: voice-dev budget, H-8/debrief in pitch, OD-5/6/7, medical review (#9), split T-CM5?

## Blockers / needs from others

- Two teammates must be added as repo collaborators (Mauricio) to self-assign issues

## Notes for teammates

- Case schema v0.2 is a breaking change from 0.1 (camelCase, medical/persona split). Example: `docs/vip-design/examples/angina-001.case.json` (unreviewed).
- Design docs and research: `docs/vip-design/` (start with requirements.md)

## Session log (newest first, keep the last ~5)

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

### 2026-11-28 05:40
- **Did:** two cold reviews of the build plan + fixes (stage 1/2, T-CM4 agent-only with voice slice first, T-CM5 server+web, new T-CM6 encounter/demo, T-CM7 consistency, T-CM8 benchmark, extension points incl. live avatar, lockfile guard); architecture §0b prototype deviations; board moved to GitHub Issues #1–#12 with labels + milestones (D-CM12)
- **Decided / learned:** D-CM6…D-CM12; npm 11 drops native bindings from the lockfile → npm ci only
- **Left open:** budget, H-8/debrief, OD-5/6/7, medical review, T-CM5 split

### 2026-11-28 03:30
- **Did:** cold architecture review (findings folded into the design); packages/shared contracts (case schema moved here, runtime §5, protocol §2/§4, turn log §3, fake engine); npm workspaces with pinned deps; 3 MVP test cases × 2 personas; vitest suite (28 tests); docs/build/ plan + 4 briefs T-CM2…T-CM5; D-CM2…D-CM5; restored and losslessly merged the full design docs (they had been shortened and deleted)
- **Decided / learned:** LiveKit Agents (Node) + OpenAI STT/TTS/LLM, React+Vite, repo layout (clemens); gpt-4o-mini-tts has no inline tags → emotion via per-reply TTS instructions; rule-based analyzer on the hot path
- **Left open:** team review of contracts; README §9 questions

### 2026-11-28 02:40
- **Did:** case schema v0.2 DRAFT in CONTRACTS §1; types `docs/vip-design/case-schema.v0.2.ts` + example (type-checked with tsc --strict); design docs (requirements, architecture, ideas backlog) and 12 research reports in `docs/vip-design/`; research notes on OD-1/5/6/7/8; D-CM1 backend TypeScript; messages → all
- **Decided / learned:** backend TypeScript (clemens); submission is Sun 10:00
- **Left open:** team review of §1, OD-7 (push access now works)

### 2026-11-28 02:14
- **Did:** claimed T-S3, created status file
- **Decided / learned:** —
- **Left open:** —
