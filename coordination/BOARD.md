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

T-S1 | todo | — | Agree on repo layout and record it (OD-9) | area:infra | files: coordination/DECISIONS.md
T-S2 | todo | — | Spike voice pipeline options, measure latency, prepare decision OD-1/OD-2 | area:voice | files: spikes/voice/
T-S3 | review | @clemens 2026-11-28 02:14 | Draft case schema v0.1 → agree → mark CONTRACTS.md §1 as AGREED | area:case-data | files: coordination/CONTRACTS.md, docs/vip-design/
T-S4 | todo | — | Write first patient case (needs medical review) | area:case-data | files: cases/ (after T-S1)
T-S5 | todo | — | Second persona for the same case (personality demo) | area:case-data | files: cases/ (after T-S4)
T-S6 | todo | — | Keyword-based mock patient (works without API key) | area:patient-engine | files: spikes/mock-patient/
T-S7 | todo | — | Agree on turn log format incl. latency + token usage (CONTRACTS.md §3) | area:infra | files: coordination/CONTRACTS.md
T-S8 | todo | — | Eval harness skeleton: simulated students against the mock | area:eval | files: spikes/eval/
T-S9 | todo | — | UI shell: case select → conversation → report | area:ui | files: (after T-S1)
T-S10 | todo | — | Avatar spike, prepare decision OD-6 | area:avatar | files: spikes/avatar/
T-S11 | todo | — | Ask Avelios mentors: pitch length, live vs. video, weight of evaluation, other APIs allowed? Write answers to DECISIONS.md | area:demo | files: coordination/DECISIONS.md
T-S12 | todo | — | Record backup demo video (before Sun 29 Nov, 10:00) | area:demo | files: —
T-CM1 | doing | @clemens 2026-11-28 03:30 | Prototype plan: split conversational-layer prototype into 4 build tasks, shared interfaces (packages/shared), test cases, contracts §2–§5 | area:infra | files: packages/shared/, cases/, docs/build/, coordination/CONTRACTS.md
