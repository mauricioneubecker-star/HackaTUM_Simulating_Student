# Board

One task per line (rules: `CLAUDE.md` §2.2):

```text
ID | status | owner + claim time | description | area:<tag> | files: <paths>
```

Status: `todo` · `doing` · `blocked` · `review` · `done`
Areas: `patient-engine` · `voice` · `case-data` · `tracking` · `feedback` · `eval` · `ui` · `avatar` · `case-creator` · `infra` · `demo`

Claim a task by editing **only its line**, then commit and push immediately:
`chore(board): claim T-S3`.

## Tasks

T-S1 | done | — | Agree on repo layout and record it (OD-9) (closed: superseded by D-CM5 (repo layout)) | area:infra | files: coordination/DECISIONS.md
T-S2 | done | — | Spike voice pipeline options, measure latency, prepare decision OD-1/OD-2 (closed: superseded by D-CM2/D-CM6; latency measured in T-CM4) | area:voice | files: spikes/voice/
T-S3 | review | @clemens 2026-11-28 02:14 | Draft case schema v0.1 → agree → mark CONTRACTS.md §1 as AGREED | area:case-data | files: coordination/CONTRACTS.md, docs/vip-design/
T-S4 | todo | — | Write first patient case (needs medical review) | area:case-data | files: cases/ (after T-S1)
T-S5 | todo | — | Second persona for the same case (personality demo) | area:case-data | files: cases/ (after T-S4)
T-S6 | done | — | Keyword-based mock patient (works without API key) (closed: superseded by FakePatientEngine (@vip/shared/testing)) | area:patient-engine | files: spikes/mock-patient/
T-S7 | done | — | Agree on turn log format incl. latency + token usage (CONTRACTS.md §3) (closed: superseded by CONTRACTS §3 v0.2 (turnlog.ts)) | area:infra | files: coordination/CONTRACTS.md
T-S8 | todo | — | Eval harness skeleton: simulated students against the mock | area:eval | files: spikes/eval/
T-S9 | done | — | UI shell: case select → conversation → report (closed: superseded by T-CM5) | area:ui | files: (after T-S1)
T-S10 | todo | — | Avatar spike, prepare decision OD-6 | area:avatar | files: spikes/avatar/
T-S11 | todo | — | Ask Avelios mentors: pitch length, live vs. video, weight of evaluation, other APIs allowed? Write answers to DECISIONS.md | area:demo | files: coordination/DECISIONS.md
T-S12 | todo | — | Record backup demo video (before Sun 29 Nov, 10:00) | area:demo | files: —
T-CM1 | done | @clemens 2026-11-28 03:30 | Prototype plan: split conversational-layer prototype into 4 build tasks, shared interfaces (packages/shared), test cases, contracts §2–§5 | area:infra | files: packages/shared/, cases/, docs/build/, coordination/CONTRACTS.md
T-CM2 | todo | — | Engine core: Zod cases + FileCaseRepository, RuleAnalyzer, release rules (DisclosurePolicy), session/commit, SpeakerContext, PatientEngine factory, CLI, turn log — brief docs/build/T-CM2-engine-core.md | area:patient-engine | files: packages/engine/src/{cases,director,engine,log,cli}/, packages/engine/test/
T-CM3 | todo | — | Persona, emotion & Speaker: PersonaProfileFactory, AffectModel, VoiceStyler, Speaker prompt + MarkupParser, OpenAI/Fake LlmClient, scenario runner — brief docs/build/T-CM3-persona-emotion-speaker.md | area:patient-engine | files: packages/engine/src/{persona,affect,speaker,llm,scenarios}/, packages/engine/scenarios/
T-CM4 | todo | — | Voice backend: LiveKit Agents worker (engine hooks, per-reply TTS instructions, persona timing, latency) + Fastify server (cases, sessions/tokens, text mode SSE) — brief docs/build/T-CM4-voice-backend.md | area:voice | files: apps/agent/, apps/server/, .env.example
T-CM5 | todo | — | Frontend: React+Vite picker, voice + text mode, 2D face from patient_emotion, tutor debug panel, end screen — brief docs/build/T-CM5-frontend.md | area:ui | files: apps/web/
