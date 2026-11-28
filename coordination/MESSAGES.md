# Messages

Append-only, newest at the bottom, one line per message (`CLAUDE.md` §2.3):

```text
YYYY-MM-DD HH:MM | FROM → TO | message
```

`TO` is someone's initials or `all`. Reply `ack` once a message addressed to you has been handled.

---

2026-11-28 | setup → all | Coordination system added. Every Claude session starts by reading CLAUDE.md. Create your status file from coordination/status/_TEMPLATE.md.
2026-11-28 02:40 | CM → all | Case schema v0.2 DRAFT in CONTRACTS.md §1 (breaking: camelCase, medical/persona split, typed triggers, scripted lies). Types + example in docs/vip-design/. Please review before building on §1 (T-S4, T-S5, T-S6).
2026-11-28 02:40 | CM → all | Design docs + 12 research reports in docs/vip-design/ (requirements, architecture, ideas backlog, research/). Research notes added to OD-1/5/6/7/8. Backend recorded as TypeScript (D-CM1) — object if you disagree.
2026-11-28 02:40 | CM → all | Deadline check: submission is Sun 10:00 (CLAUDE.md §6). Cascade voice (OD-1 recommendation) needs non-OpenAI STT/TTS keys — T-S11 should ask the mentors.
2026-11-28 03:05 | CM → all | Prototype plan (conversational layer only: voice in → patient → voice out, emotion + persona) in docs/build/README.md, split into 4 claimable tasks with briefs: T-CM2 engine core, T-CM3 persona/emotion/Speaker, T-CM4 LiveKit agent + server, T-CM5 React web — all can start now on fakes (@vip/shared/testing). Contracts §1 0.2.1 (release rules, rule 8), §2 room protocol 0.2, §3 turn log 0.2, §4 HTTP 0.1, §5 runtime 0.1 are DRAFT in CONTRACTS.md (types in packages/shared/src); D-CM2–D-CM5 recorded (team to confirm). Please review and object before building on them; T-S1/T-S2/T-S6/T-S7/T-S9 overlap — owners please close or re-scope.
2026-11-28 03:45 | CM → all | Decided (clemens): local LiveKit server, no Cloud (D-CM6); no filler audio — 1.3 s is measured to the first real answer audio; OpenAI audio outside EU OK for demo (D-CM7); all CONTRACTS §1–§5 owned by CM — any change: bump version + changelog + message → CM (D-CM8). Closed T-S1, T-S2, T-S6, T-S7, T-S9 as superseded by T-CM2…T-CM5.
