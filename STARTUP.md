# STARTUP: starting a local session

> *(2026-11-29 correction: the `CASE_FACTORY_LIVE` row below said voice blanks it; since D-CM100 (`scripts/session.ts` MODES) only `free` blanks it, so with the shared `CASE_FACTORY_LIVE=1` every voice / full start allows paid live case generation, capped by `CASE_FACTORY_MAX_USD` 0.25 per process and `CASE_FACTORY_MAX_USD_TOTAL` 1.0. `LIVEKIT_*` "from `.env`" is right because they are secrets. System overview: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).)*

> **Rule for every agent (CLAUDE.md §4, D-RM4).** Before you start the server / agent / web for a session, ask your
> human which mode they want:
>
> 1. **only with the voice and brain paid** → `voice`
> 2. **with all paid additions** (voice, brain and the Anam avatar) → `full`
>
> There is no free / rules-brain mode (D-CM106); the rule Director stays only as the engine's automatic fallback. Both modes are paid runs: they also need the human's explicit yes **for this run**, a planned BUDGET.md line
> before the start and the actuals after it (CLAUDE.md §4). Never pick a paid mode on your own.

## Start: `./start.sh` (since #195)

One command starts everything and ends with a website you can open:

```bash
./start.sh                  # mode from VIP_MODE (shell or local .env), else asks (voice / full); a paid mode asks "Type yes"
./start.sh voice --yes      # paid: --yes = your human said yes for this run
./start.sh full --yes --open  # paid, with the avatar; opens the browser when ready
./start.sh voice --dry-run  # print mode, processes and settings; start nothing
npm start -- voice          # the same through npm
```

What it does, in order:

1. **Mode.** Takes it from the argument, `VIP_MODE` in the environment or `VIP_MODE` in your local `.env`. Without one it asks in the terminal; with no
   terminal (an agent's background task) it refuses, so the human is always asked first.
2. **Paid check.** `voice` / `full` need `--yes`, or typing `yes` at the prompt.
3. **Basics.** Node >= 22, `node_modules` present (else it stops and asks you to run `npm ci`), `.env` with `OPENAI_API_KEY` (missing: it stops and points to `.env.example`; secrets only; settings come from `.env.shared`),
   ports 5173 and 8787 free on IPv4 and IPv6 (else a session is already running), `PORT` unset or 8787 (the web's
   `/api` proxy is fixed to it).
4. **Start.** Runs `scripts/session.ts` with `VIP_MODE=<mode>` (it sets everything else, see the tables below), logs to
   `$TMPDIR/vip-session/session-<time>-<mode>.log` (`/tmp` when `TMPDIR` is unset; on macOS a `/var/folders/…`
   path) and shows the log live.
5. **Ready.** Waits until <http://localhost:5173/api/health> answers through the web's proxy (web and server up) and,
   for `voice` / `full`, until the agent logged `registered worker`. Then it prints:

   ```text
   [start] VIP_READY http://localhost:5173  (mode: voice)
   ```

   Open <http://localhost:5173>. Not ready after 240 s (`--timeout <s>`), or a process died: it prints the last log
   lines, stops everything and exits 1.
6. **Stop.** Ctrl+C stops every process it started. An agent stops its background task (TERM). Even a hard kill of
   `start.sh` leaves nothing behind: a watchdog in the session's process group stops the session within about 2 s.
   After a paid mode it reminds you of `npm run usage -- --collect …` and the BUDGET.md actuals line.

## One variable: `VIP_MODE`

The mode is chosen by **one variable**, `VIP_MODE`. Everything else follows from it (`scripts/session.ts`).

| `VIP_MODE` | Ask as | Starts | Patient | Costs | Needs in `.env` |
|---|---|---|---|---|---|
| `voice` | "only voice and brain paid" | server + agent + web (+ `livekit-server --dev` if `LIVEKIT_URL` is local) | voice call, LLM brain + speaker, OpenAI STT / TTS, SVG face | OpenAI | `OPENAI_API_KEY`, `LIVEKIT_URL` / `_API_KEY` / `_API_SECRET` |
| `full` | "with all paid additions" | server + agent + web | like `voice`, plus the Anam live avatar (falls back to the SVG face) | OpenAI + Anam minutes (Free plan: 30 min/month, 3-min sessions) | as `voice` + a **public** `LIVEKIT_URL` (LiveKit Cloud) + `ANAM_API_KEY` |

Starting `voice` / `full` costs nothing until someone starts a **call** in the browser: OpenAI and Anam are billed per
call. The scripts refuse a paid mode without its keys, and `full` without a public LiveKit URL; they never print key
values.

## What the mode sets

The mode's values override `.env` **for this run only** (the apps' dotenv never overrides a variable that is already set):

| Variable | `voice` | `full` |
|---|---|---|
| `ENGINE` | real | real |
| `SPEAKER` | llm | llm |
| `DIRECTOR` | llm | llm |
| `LLM_MODE` | live | live |
| `AVATAR` | none | anam |
| `LIVEKIT_URL` / `_API_KEY` / `_API_SECRET` | from `.env` | from `.env` |
| `VOICE_PIPELINE` | cascade | cascade (the avatar needs it) |
| `CASE_FACTORY_LIVE` (Case lab live generate, paid) | from `.env` / `.env.shared` | from `.env` / `.env.shared` |

For `voice` and `full` the session first runs `npm run agent:models` (the turn-detector model that `npm ci` wipes, #155).
Tutor view and Case lab: since 2026-11-29 `npm run session` / `./start.sh` set `ALLOW_DEBUG=true` and `CASE_FACTORY=1` in every mode (MN); always on, there is no student-only run (D-CM107). (Was: `ALLOW_DEBUG` came from `.env`, kept as history.) Other settings (`TTS_PER_SENTENCE`, models) come from the committed `.env.shared` (#210; override in your `.env`, which prints a warning naming the key); `.env` holds the secrets and `VIP_WHO`.

## Agent checklist

1. Ask your human the two options above (verbatim is fine) and wait for the answer.
2. Paid mode: state what runs and the estimated cost, get the yes, append the planned BUDGET.md line, check `VIP_WHO` in `.env`.
3. Start `./start.sh <mode>` (paid: `./start.sh <mode> --yes`) as a **background** task and wait for the line
   `VIP_READY http://localhost:5173`; then give your human the URL.
4. Afterwards: stop the task, `npm run usage -- --collect --who XX --issue "#n" --append`, add the actuals line to
   BUDGET.md, do not commit live session logs (D-CM111; was D-CM42).

## Without start.sh

`start.sh` is a wrapper; underneath it runs the same `npm run session` as before #195, which still works on its own
(no mode picker, no readiness wait, no watchdog; a paid mode still asks, D-CM100):

```bash
VIP_MODE=voice npm run session      # the mode for this run only (asks for the yes)
npm run session                     # VIP_MODE from the shell or .env, else voice; a paid mode asks "Type yes"
npm run session -- --yes            # skip the question (your human said yes for this run); without a terminal --yes is required
npm run session -- --dry-run        # print mode, processes and settings; start nothing
```

Stop with Ctrl+C. Older commands still work too (`npm run demo`, `npm run dev -w …`, `docs/build/RUNBOOK.md`); they use
`.env` as it is.

## Start paths and where they take their mode from (D-CM100)

Env files: `loadEnv` = process env > `.env` > `.env.shared` (`@vip/shared/loadEnv`). `.env.shared` sets no `VIP_MODE` (D-CM108); `session.ts` defaults to `voice` when none is set.

| Start path | Mode source | Env files read | Paid? | Prompts? |
|---|---|---|---|---|
| `./start.sh [mode]` | argument, else shell `VIP_MODE`, else local `.env`, else asks (voice / full) | `.env`, `.env.shared` (via `session.ts`) | `voice` / `full` | Both modes paid: "Type yes" unless `--yes`; no terminal and no `--yes`: refuses |
| `npm run session` | shell `VIP_MODE`, else local `.env`, else `voice` | `.env`, `.env.shared` | `voice` / `full` | Both modes paid: "Type yes" unless `--yes`; no terminal and no `--yes`: refuses |
| `npm run demo`, `npm run demo:voice` | none: no `VIP_MODE`; the settings as they are (voice stack) | `.env`, `.env.shared` | yes, once a call starts | no |
| `npm run dev -w <ws>` | none: the settings as they are | `.env`, `.env.shared` | per the settings (`LLM_MODE`, `SPEAKER`, ...) | no |
| engine CLIs (`npm run chat` etc. in `packages/engine`) | none: engine settings (`LLM_MODE`) | `.env`, `.env.shared` where the CLI calls `loadEnv` | only with `LLM_MODE=live` | no |
| `npm run case` (Case factory CLI), `npm run latency:brain` | none; live only with the CLI's own flags | `.env`, `.env.shared` where the CLI calls `loadEnv` | only live / probe runs | no |

`CASE_FACTORY_LIVE` (Case lab live generation, D-CM97) follows the settings in `voice` / `full`.

The rules brain (`DIRECTOR=rules`) is not a start option (D-CM106). It remains only as the engine's automatic fallback (brain timeout or error, `brain_fallback` event) and as an explicit setting for tests, fakes and the engine CLIs (`chat.ts --rules`, `DIRECTOR=rules npm run chat -w @vip/engine`).
