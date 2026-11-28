# Status — clemens

- **Initials:** CM
- **Last updated:** 2026-11-28 03:30

Only this person's Claude edits this file (`CLAUDE.md` §2).

## Now working on

- T-CM1 done: prototype plan (docs/build/), interfaces (packages/shared), 3 test cases, test suite. T-S3 (case schema) still in review.

## Next steps

1. Team review of CONTRACTS §1–§5 (DRAFT) and decisions D-CM2…D-CM5 → mark AGREED
2. Claim one of T-CM2…T-CM5 (or hand them to subagents/teammates)
3. Answer open questions in docs/build/README.md §9 (LiveKit Cloud vs local, Speaker model, …)

## Blockers / needs from others

- Team review of contracts; LiveKit server choice + keys

## Notes for teammates

- Case schema v0.2 is a breaking change from 0.1 (camelCase, medical/persona split). Example: `docs/vip-design/examples/angina-001.case.json` (unreviewed).
- Design docs and research: `docs/vip-design/` (start with requirements.md)

## Session log (newest first, keep the last ~5)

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
