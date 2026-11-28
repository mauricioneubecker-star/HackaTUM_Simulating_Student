# STARTUP: starting a local session

> **Rule for every agent (CLAUDE.md §4, D-RM4).** Before you start the server / agent / web for a session, ask your
> human which mode they want:
>
> 1. **without any paid additions** → `free`
> 2. **only with the voice and brain paid** → `voice`
> 3. **with all paid additions** (voice, brain and the Anam avatar) → `full`
>
> `voice` and `full` are paid runs: they also need the human's explicit yes **for this run**, a planned BUDGET.md line
> before the start and the actuals after it (CLAUDE.md §4). Never pick a paid mode on your own.

## One variable: `VIP_MODE`

The mode is chosen by **one variable**, `VIP_MODE`. Everything else follows from it (`scripts/session.ts`).

| `VIP_MODE` | Ask as | Starts | Patient | Costs | Needs in `.env` |
|---|---|---|---|---|---|
| `free` (default) | "without any paid additions" | server + web | text interview, rules brain, template speaker, SVG face; no voice | nothing | nothing |
| `voice` | "only voice and brain paid" | server + agent + web (+ `livekit-server --dev` if `LIVEKIT_URL` is local) | voice call, LLM brain + speaker, OpenAI STT / TTS, SVG face | OpenAI | `OPENAI_API_KEY`, `LIVEKIT_URL` / `_API_KEY` / `_API_SECRET` |
| `full` | "with all paid additions" | server + agent + web | like `voice`, plus the Anam live avatar (falls back to the SVG face) | OpenAI + Anam minutes (Free plan: 30 min/month, 3-min sessions) | as `voice` + a **public** `LIVEKIT_URL` (LiveKit Cloud) + `ANAM_API_KEY` |

## Start and stop

```bash
VIP_MODE=voice npm run session      # recommended: the mode for this run only
npm run session                     # VIP_MODE from .env (keep it at free there; a paid default makes every start paid)
npm run session -- --dry-run        # print mode, processes and settings; start nothing
```

Open <http://localhost:5173>. Stop with Ctrl+C (agents: stop the background task). The script refuses to start a paid
mode without its keys, and `full` without a public LiveKit URL; it never prints key values.

## What the mode sets

The mode's values override `.env` **for this run only** (the apps' dotenv never overrides a variable that is already set):

| Variable | `free` | `voice` | `full` |
|---|---|---|---|
| `ENGINE` | real | real | real |
| `SPEAKER` | template | llm | llm |
| `DIRECTOR` | rules | llm | llm |
| `LLM_MODE` | replay | live | live |
| `AVATAR` | none | none | anam |
| `LIVEKIT_URL` / `_API_KEY` / `_API_SECRET` | blank (text only) | from `.env` | from `.env` |
| `VOICE_PIPELINE` | (no voice) | cascade | cascade (the avatar needs it) |
| `CASE_FACTORY_LIVE` (Case lab live generate, paid) | blank (off) | blank (off) | from `.env` |

For `voice` and `full` the script first runs `npm run agent:models` (the turn-detector model that `npm ci` wipes, #155).
Other settings (`ALLOW_DEBUG` for the tutor view, `TTS_PER_SENTENCE`, `VIP_WHO`, models) still come from `.env`.

## Agent checklist

1. Ask your human the three options above (verbatim is fine) and wait for the answer.
2. Paid mode: state what runs and the estimated cost, get the yes, append the planned BUDGET.md line, check `VIP_WHO` in `.env`.
3. Start `VIP_MODE=<mode> npm run session` in the background; wait for `[server] … config loaded`, `[web] … Local:` and,
   for voice, `[agent] … registered worker`.
4. Afterwards: stop it, `npm run usage -- --collect --who XX --issue "#n" --append`, add the actuals line to BUDGET.md,
   commit the session logs (D-CM42).

Older commands still work (`npm run demo`, `npm run dev -w …`, `docs/build/RUNBOOK.md`); they use `.env` as it is.
