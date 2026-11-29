# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-29 03:39
- **MESSAGES read up to:** 2026-11-29 03:36

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Now working on
- **2026-11-29 03:39:** #211 T-LM16 done (def61b0): score card shows each quote's feedback label as a bold pill (red for mistakes: several questions at once, missed cue, lay-language jargon; objective miss reasons red too); with the tutor builder strip the picker scrolls instead of fitting the window (photos fixed 240 px). Dev preview `?preview=end&score=1`. Open: #187, #188.
- **2026-11-29 02:41:** Lucas's voice test stack stopped at ~02:38 (SIGTERM from outside this session); BUDGET ACTUALS for the 23:41 line recorded ($0.159), session logs committed. Open: #187 (credits page), #188.
- **2026-11-29 01:33:** #190 merged (3f42014) and #192 merged (157f272), both closed; worktrees removed. Open: #187 credits page (port from local WIP `t-lm6-web`), #188 keepAlive on Node 26. Voice test session for Lucas running (BUDGET actuals when it stops).
- **2026-11-29 01:13:** #190 T-LM13 spoken X-ray / MRI orders (matcher fallback, region guard, lenient acts): branch t-lm13-order-speech-fallback in worktree `.claude/worktrees/wf_fd5e58d7-41a-1`, review round 3 running, then merge. #192 (X-ray head + lumbar spine images) merged; MRI lumbar spine has no image. D-LM5, D-LM6 (+ addendum) recorded.
- **#194 T-LM15 done (2026-11-29 00:54, 028449b, closed):** image bank +4 Commons images (male normal chest ib-0fe9, t2dm knee X-ray ib-c4d2 + MRI ib-58c7, normal hand MRI ib-0439), AI-reviewed (D-CM67); films follow the persona's sex (`sex` / `counterpart`, CONTRACTS §2 0.4.5, D-LM7); pneumonia shows ib-b90c to Margaret, report only to Walter. No normal chest MRI found (report only).
- **#133 web part merged to main (2026-11-29 00:02, branch t-lm7-web-images):** X-ray / MRI results show the image-bank image with its credit line, and X-ray / MRI ask for the region (text + voice). CC BY-SA images (3 of 6) show a placeholder until the credits page exists (CONTRACTS §2). Two review rounds (a cold review, then a 3-lens workflow with verification); all findings fixed.
- **Next (LM's human decided, 2026-11-29):** #187 T-LM11, port the image credits page + results keyed by method + region from the local WIP branch `t-lm6-web` (7b1fa08, never pushed) onto main. That unlocks the CC BY-SA images. Mind MN's d3b02a7 (#135).
- #188 T-LM12: keep-alive tests are red on Node 26 (see Blockers); not mine to fix right now.
- (2026-11-29 02:41: stopped, actuals recorded; kept.) A voice test session was running for Lucas (VIP_MODE=voice, BUDGET line 2026-11-28 23:4x, actuals pending until it stops).

## Next steps
- (2026-11-29: the paragraph below is superseded for #133 by "Now working on"; kept.) OD-10 diagnostic orders: #77–#79 done. Follow-up (D-LM4 / D-CM53), state 2026-11-28 22:41: **on main:** #132 engine part (regions, indications, order log), #133 / #134 image bank (6 images, route, lookup fallback), #135 orders by speech through the brain + the patient's ask-back. **Not on main yet (uncommitted in worktree `t-lm6-web`, only `apps/web` + the credits route in `apps/server/src/routes.ts`):** region chips, results keyed by method + region, results shown without a client order (needed for spoken orders), image + attribution in the result card, image credits, leak check for images. Waiting for LM's human to see the screenshots, then commit, merge, close #132 / #133 / #134 / #135. Open after that: medical check of images, texts and indication levels (#165 T-LM10, needs a human); optional paid check of the live brain's order detection (~$0.09, needs LM's yes); manual voice check in a LiveKit room.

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
