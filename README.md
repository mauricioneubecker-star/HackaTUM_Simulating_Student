# VIP: Virtual Interview Patient

A virtual patient that medical students talk to in order to practise history taking (*Anamnese*). It has a medical background and a personality, speaks English with emotion, and reveals facts only when asked the right question (Avelios challenge, hackaTUM 2026).

Disclosure policy: asked case-authored negatives get a direct qualified denial. Extra volunteering is limited to explicitly designated disease-unrelated facts, with one seeded 30% opportunity per eligible turn and at most one fact; no symptoms are invented, including when the case has no explicit negative. Direct answers and authored opening/open-question routes keep their disclosure rules ([D-RM5 / #180](coordination/DECISIONS.md)).

## Quick start

```bash
npm ci                    # Node >= 22; after every pull, never `npm install`
npm run agent:models      # voice: after every npm ci (turn-detector model files, #155)
cp .env.example .env      # secrets only (key from MN); settings are in the committed .env.shared; never commit .env
npm run check             # typecheck + tests + web leakcheck, no paid calls
./start.sh                # start a local session: asks free / voice / full, ends with VIP_READY http://localhost:5173 (STARTUP.md)
```

## Where to read next

- [`docs/build/README.md`](docs/build/README.md): build guide, layout, env vars, run commands
- [`docs/build/RUNBOOK.md`](docs/build/RUNBOOK.md): running the demo
- [`docs/case-generation/README.md`](docs/case-generation/README.md): case generation (original plan, how it works today, future directions)
- [`CLAUDE.md`](CLAUDE.md): project rules and team coordination (read first, also for agents)
