# Status — clemens

- **Initials:** CM
- **Last updated:** 2026-11-28 11:14
- **MESSAGES read up to:** 2026-11-28 11:30 (incl. MN 11:10)

Only this person's Claude edits this file (`CLAUDE.md` §2).

## Now working on

- T-CM6 (#5, status:doing): S1.0 + S1.0b Encounter implemented locally on branch `t-cm6-demo` (uncommitted, waiting for CM's review/commit). T-S3 (#8) in review.

## Next steps

1. CM: review + commit the Encounter (open review points in #5 comment: aborted `totalMs`, `handoffMs` incl. commit wait, `late_commit` lost at end); regression tests for the review fixes
2. Coordinate `packages/engine/src/index.ts` export line with MN (#1)
3. T-CM6 S1.1 install + `.env.example`, S1.1b demo-script questions (→ T-CM2)
4. Open questions: voice-dev budget, H-8/debrief in pitch, OD-5/6/7, medical review (#9), split T-CM5?

## Blockers / needs from others

- Two teammates must be added as repo collaborators (Mauricio) to self-assign issues

## Notes for teammates

- Case schema v0.2 is a breaking change from 0.1 (camelCase, medical/persona split). Example: `docs/vip-design/examples/angina-001.case.json` (unreviewed).
- Design docs and research: `docs/vip-design/` (start with requirements.md)

## Session log (newest first, keep the last ~5)

### 2026-11-28 11:14
- **Did:** T-CM6 S1.0/S1.0b: `createEncounter`, `buildTurnLogLine`, `assembleTurnLatency` + 30 tests (local, uncommitted); §5 0.1.10 `EncounterOptions.pipeline` (local); cold review → fixes; #19 T-CM12 (engine → turn-log channel gap); comments on #1, #5
- **Decided / learned:** agents don't commit code for CM; only coordination messages + issue comments
- **Left open:** review points in #5; stale fixture door note in `@vip/shared/testing`; `index.ts` overlap with #1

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
