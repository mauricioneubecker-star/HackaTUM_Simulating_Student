# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-28 21:02
- **MESSAGES read up to:** 2026-11-28 20:39

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps
- OD-10 diagnostic orders: **#77, #78, #79 are done and on main** (#78: cca84b4, 2026-11-28 21:02). **Follow-up (D-LM4, plan approved by LM's human):** #132 T-LM6 imaging regions + indication levels + order log (in progress, worktree `t-lm6-regions`; touches `packages/shared/src/{case,protocol,turnlog,encounter}.ts`, `packages/engine/src/{diagnostics,cases,encounter}/`, `apps/agent/src/protocol.ts`, `apps/server/src/{schemas,routes}.ts`, `apps/web` orders code, `cases/*.case.json` `medical.diagnostics`); #135 T-LM9 orders by speech through the brain (waits for CM's OK on the brain files; fallback = deterministic matcher at Encounter level); #133 T-LM7 image bank + route + web image (after #132); #134 T-LM8 images (after #133). Cut line if time runs out: #132 → #135 detection → #133 → #135 ask-back → #134. Subagents: Fable, effort medium. UI files are committed only after LM's human has seen screenshots.

1. #4 T-CM5 (closed by CM for LM, MESSAGES 17:51; kept for reference): on main: server S1.1 / S1.2 / S1.5 / S1.9, web S1.3 / S1.4 (M1), V0 (brand "LSD"), S1.6 face, S1.7a transport, S1.7b voice wiring (voice is the default when the server reports voice). **Left:** S1.8 moved to CM's implementer session (MESSAGES 16:50; #67 too, 16:51), no longer LM's (was: End handshake over `vip.control`, typed input on `lk.chat`, dev replay source, tutor latency bars; plan = the "voice-first" plan comment on #4, §1 S1.8 / §4 "End flows"), then the live voice check (paid: LM's yes per run + BUDGET.md line) → M3.
2. #15 T-CM11 (closed by CM for LM, MESSAGES 17:51; kept for reference): S1.1–S1.4 on main (`brain: createBrain` in `defaultDeps()`, used only with `DIRECTOR=llm`). **Left:** S1.5 = MN runs the latency probe (split agreed on #15), LM's session signs off from the numbers. RM may change the one D-CM38 line in `brain/prompt.ts` (released on #15).
3. #47 T-LM1: PR #52 is updated with all five review points and merged with main; waiting for CM's approval, then merge and close #47.
4. D-CM35: when these are done, post "Stage 1 done" and stop.

## Blockers / needs from others

- **`npm run check` is red on this machine (Node 26.13.1), not from LM's changes:** `packages/engine/test/llm/keepAlive.test.ts` (#83, CM) fails 2 tests. Node 26 bundles undici 8: `Symbol.for("undici.globalDispatcher.1")` holds a `Dispatcher1Wrapper`, the Agent sits under `.2`, so `createKeepAliveDispatcher` returns undefined (safe fallback, but no keep-alive on Node 26). All other tests, typecheck and leakcheck are green. Reported on #83.

- PR #52: CM's approval.
- Live voice run: the OpenAI key from MN in the local `.env`, LM's yes for that run (D-MN1). `livekit-server` 1.13.11 and the turn-detector model are installed here.
- LM asked (15:00) for much lower token use: lean runs from now on (one implementer + one small reviewer per checkpoint, no parallel streams on the same files).

## Notes for teammates

- This session coordinates subagents (at most Opus 5.5 / effort high): one worktree per issue, deps linked with `scripts/link-worktree-deps.sh`; only the main session pulls and pushes.
- Machine: Ubuntu 26.04, Node 26.13.1 (nvm), npm 11.20. `npm run check` is green on main here (2030 tests, 15:05), so the lockfile works on Linux x64.
- Findings from planning that are not mine to fix are listed in the #4 plan comments and in MESSAGES (`→ CM`, 12:36).
