# Decisions

How this file works (`CLAUDE.md` §2.4):

- **Open decisions** are questions the team still has to answer. Anyone can add options,
  trade-offs, spike results or a recommendation. **Humans decide.**
- Once decided, add an entry to the **Decision log** (append-only, newest at the bottom) and
  mark the open decision as `→ decided in D-XX`.
- Decision IDs: `D-` + initials + number (`D-MN1`); seed entries use `D-S1`, `D-S2`, …

---

## Open decisions

### OD-1 Voice pipeline
- **Question:** How does speech get in and out?
- **Options:**
  - A) Speech-to-speech model (e.g. OpenAI Realtime): lowest latency, built-in turn-taking and interruptions; less control between hearing and answering.
  - B) Cascade speech-to-text → LLM → text-to-speech: more control (e.g. check disclosure between steps), more latency, own turn-taking needed.
  - C) Text first, voice later: fastest start, but misses the "talk to" core of the challenge.
- **Notes:** Avelios provides a capped OpenAI key. Measure latency in any spike.
- **Research (CM, 2026-11-28):** recommends **B, cascade** on LiveKit Agents or Pipecat (streaming STT → our LLM → expressive TTS, est. 0.8–1.3 s); keeps a controlled text step for disclosure. The only published voice virtual-patient study (speech-to-speech, Nova Sonic) found role confusion and oversharing. Needs STT/TTS keys besides OpenAI (see T-S11). Details: `docs/vip-design/research/06-voice-emotion-avatar.md`, `docs/vip-design/research/11-voice-privacy-vendor-checks.md`.
- **Status:** open

### OD-2 Voice transport
- **Question:** If we use a realtime model, how does the browser connect?
- **Options:** A) WebRTC directly from the browser with a short-lived token from our backend · B) WebSocket relayed through our backend (raw audio easier to access for lip-sync and logging, one extra hop).
- **Status:** open (depends on OD-1)

### OD-3 Frontend stack
- **Options:** React (Vite) · Next.js · plain HTML/JS · other
- **Status:** open

### OD-4 Backend
- **Options:** Python (FastAPI) · Node (Express/Fastify) · minimal serverless function only for issuing tokens
- **Status:** → decided in D-CM1 (TypeScript)

### OD-5 Selective disclosure strategy
- **Question:** How do we make sure the patient reveals facts only when asked?
- **Options:**
  - A) Prompt-only: all facts with reveal rules in the prompt.
  - B) Gated: hidden facts are fetched (e.g. via a tool call) only when the question matches.
  - C) Multi-agent: a separate component decides what may be revealed (research example: EasyMED, ACL 2026).
- **Recommendation so far:** start with A as a baseline, measure leak rate with the eval, then decide.
- **Research (CM, 2026-11-28):** prior work (EasyMED, MedConceal, PatientSim) supports **C**: a Director decides what may be said, the speaking model only sees released facts (built into case schema v0.2 as `SpeakerContext`). A is still a useful baseline to measure leak rate against. Details: `docs/vip-design/research/01-simulated-patients-prior-art.md`, `docs/vip-design/research/02-personas-roleplay.md`.
- **Status:** open

### OD-6 Embodiment
- **Options:** none · 2D · 3D in the browser (Three.js, e.g. TalkingHead library) · video-avatar service
- **Notes:** Ready Player Me shut down on 31 Jan 2026 — many tutorials still point to it. Pain highlights on a 3D body must only appear after the right question (otherwise the avatar leaks the answer).
- **Research (CM, 2026-11-28):** no study shows a face improves history-taking learning; failures in practice are behavioural. Suggestion: voice first, optional stylised 2D face from emotion tags; live-generated avatar as phase 2. Details: `docs/vip-design/research/06-voice-emotion-avatar.md`.
- **Status:** open

### OD-7 Case format and validation
- **Options:** JSON + JSON Schema · YAML · Pydantic or Zod model as single source of truth
- **Recommendation (CM, 2026-11-28):** JSON files typed by the v0.2 types (CONTRACTS §1), validated at runtime with **Zod** as single source of truth (backend is TypeScript, D-CM1); Zod can also export a JSON Schema for LLM structured output.
- **Status:** open

### OD-8 Evaluation approach
- **Question:** Which metrics, which judge, how do we validate the judge?
- **Candidates:** disclosure recall, leak rate, invented facts, contradictions, jargon rate, persona distinctness, latency p50/p95; judge checked against hand labels from our medical teammate.
- **Research (CM, 2026-11-28):** no validated realism scale for LLM patients exists. Proposed package: consistency regression with leak probes, blinded persona-distinctness test, A/B against human transcripts (PriMock57 CC BY 4.0, Fareez CC0), adapted MaSP authenticity items. Details: `docs/vip-design/research/01-simulated-patients-prior-art.md`, `docs/vip-design/research/12-nemotron-and-dataset-licences.md`.
- **Status:** open

### OD-9 Repo layout
- **Example proposal:** `web/` · `server/` · `cases/` · `eval/` · `docs/` · `spikes/` · `coordination/`
- **Status:** open

---

## Decision log

```text
ID   | date       | decision                                                        | reason                                              | decided by
D-S1 | 2026-11-28 | Coordinate via files in this repo (CLAUDE.md + coordination/)   | Works with every Claude access, no extra setup       | team
D-S2 | 2026-11-28 | Repo artifacts (code, docs, commits) and patient dialogue in English | Matches the patient language, readable for everyone | team
D-CM1 | 2026-11-28 | Backend language: TypeScript (Node)                            | Case types and runtime validation (Zod) shared across the stack; frontend still open (OD-3) | clemens (team to confirm)
```
