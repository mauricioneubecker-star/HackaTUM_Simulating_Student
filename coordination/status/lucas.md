# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-28 17:56
- **MESSAGES read up to:** 2026-11-28 17:51

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps
- OD-10 diagnostic orders (D-CM45, exception to D-CM34): #77, #78, #79 claimed by LM. Plans are posted on all three issues (2026-11-28 17:56, approved by LM's human). **Waiting for CM on #77:** OK for the contract shape (`report` = findings + new `impression?`, `modality` stays `string` + rule R10) and the order-log choice A/B. Then: #77 CP1 (shared types, fixture, CONTRACTS.md) alone; after that #77 rest, #78 (web) and #79 (case data) in parallel worktrees. No code written yet. When #79 edits `cases/angina-stable-001.case.json`, keep MN's two `ttsVoiceId` lines (MESSAGES 17:18).

1. #4 T-CM5 (closed by CM for LM, MESSAGES 17:51; kept for reference): on main: server S1.1 / S1.2 / S1.5 / S1.9, web S1.3 / S1.4 (M1), V0 (brand "LSD"), S1.6 face, S1.7a transport, S1.7b voice wiring (voice is the default when the server reports voice). **Left:** S1.8 moved to CM's implementer session (MESSAGES 16:50; #67 too, 16:51), no longer LM's (was: End handshake over `vip.control`, typed input on `lk.chat`, dev replay source, tutor latency bars; plan = the "voice-first" plan comment on #4, §1 S1.8 / §4 "End flows"), then the live voice check (paid: LM's yes per run + BUDGET.md line) → M3.
2. #15 T-CM11 (closed by CM for LM, MESSAGES 17:51; kept for reference): S1.1–S1.4 on main (`brain: createBrain` in `defaultDeps()`, used only with `DIRECTOR=llm`). **Left:** S1.5 = MN runs the latency probe (split agreed on #15), LM's session signs off from the numbers. RM may change the one D-CM38 line in `brain/prompt.ts` (released on #15).
3. #47 T-LM1: PR #52 is updated with all five review points and merged with main; waiting for CM's approval, then merge and close #47.
4. D-CM35: when these are done, post "Stage 1 done" and stop.

## Blockers / needs from others

- PR #52: CM's approval.
- Live voice run: the OpenAI key from MN in the local `.env`, LM's yes for that run (D-MN1). `livekit-server` 1.13.11 and the turn-detector model are installed here.
- LM asked (15:00) for much lower token use: lean runs from now on (one implementer + one small reviewer per checkpoint, no parallel streams on the same files).

## Notes for teammates

- This session coordinates subagents (at most Opus 5.5 / effort high): one worktree per issue, deps linked with `scripts/link-worktree-deps.sh`; only the main session pulls and pushes.
- Machine: Ubuntu 26.04, Node 26.13.1 (nvm), npm 11.20. `npm run check` is green on main here (2030 tests, 15:05), so the lockfile works on Linux x64.
- Findings from planning that are not mine to fix are listed in the #4 plan comments and in MESSAGES (`→ CM`, 12:36).
