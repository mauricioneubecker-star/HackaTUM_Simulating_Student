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
- **Status:** open

### OD-5 Selective disclosure strategy
- **Question:** How do we make sure the patient reveals facts only when asked?
- **Options:**
  - A) Prompt-only: all facts with reveal rules in the prompt.
  - B) Gated: hidden facts are fetched (e.g. via a tool call) only when the question matches.
  - C) Multi-agent: a separate component decides what may be revealed (research example: EasyMED, ACL 2026).
- **Recommendation so far:** start with A as a baseline, measure leak rate with the eval, then decide.
- **Status:** open

### OD-6 Embodiment
- **Options:** none · 2D · 3D in the browser (Three.js, e.g. TalkingHead library) · video-avatar service
- **Notes:** Ready Player Me shut down on 31 Jan 2026 — many tutorials still point to it. Pain highlights on a 3D body must only appear after the right question (otherwise the avatar leaks the answer).
- **Status:** open

### OD-7 Case format and validation
- **Options:** JSON + JSON Schema · YAML · Pydantic or Zod model as single source of truth
- **Status:** open

### OD-8 Evaluation approach
- **Question:** Which metrics, which judge, how do we validate the judge?
- **Candidates:** disclosure recall, leak rate, invented facts, contradictions, jargon rate, persona distinctness, latency p50/p95; judge checked against hand labels from our medical teammate.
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
```
