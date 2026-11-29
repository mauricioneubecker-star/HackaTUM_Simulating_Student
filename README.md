# VIP: Virtual Interview Patient

A virtual patient that medical students talk to in order to practise history taking (*Anamnese*). It has a medical background and a personality, speaks English with emotion, and reveals facts only when asked the right question (Avelios challenge, hackaTUM 2026).

In the UI the product is called **LSD, Learn Simulate Diagnose** (D-LM2).

**Team:** Clemens Maerz, Mauricio Alexander Neubecker, Lucas Michel, Raffael Mühleisen.

**See it:** run `./start.sh free` (below, no key) and follow the 12-turn showcase script
[`docs/build/demo-showcase.md`](docs/build/demo-showcase.md); no recorded demo video is in the repo (D-CM36).

## Why

Standardised patients (trained actors) are expensive and scarce, and existing AI patients tend to volunteer too much,
contradict themselves, slip into the doctor's role, use jargon and stay unrealistically polite
([`docs/PROJECT_BRIEF.md`](docs/PROJECT_BRIEF.md)). VIP is built against exactly these failure modes: a student can
practise a full interview by voice, as often as they like, with patients who hold things back, have moods and can lie.

## What is new here

- **The voice never sees the case.** Medical facts are kept apart from speech: deterministic case rules decide what
  may be revealed, and the actor that speaks only gets the released wording, so it cannot leak what it was never
  given ([`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §3.2, §8).
- **Lies that can be caught.** A persona can hold a scripted untruth that a good follow-up question corrects, and the
  score card shows whether the student caught it.
- **A deterministic score card with quotes.** Medical-history and communication scores without a combined grade, every
  point backed by the turn and the quote it rests on, rebuilt from the turn log ([`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §6.1).

## How it works (5 points)

1. **Facts apart from voice.** An LLM *brain* proposes what the student's question addressed; deterministic *case
   rules* decide what may be revealed (teaching points, rapport gates, when a lie counts as caught). The *actor* that
   speaks never sees the case file, only the released wording.
2. **One case file, two personalities.** Each case holds one medical truth and two personas (for example stoic Frank
   and anxious Linda with the same stable angina). Affect is tracked per turn relative to the persona's baseline and
   drives the voice style, the face or the live avatar.
3. **Voice in real time.** LiveKit, local turn detection, OpenAI STT and expressive TTS, thinking sounds chosen by
   topic and mood; interruptions are committed as what the student actually heard. A text mode runs without any
   voice stack.
4. **Diagnostics and a score card.** Tests can be ordered by voice or menu (results and images are lookups from the
   case, never generated live). After "End" a deterministic score card shows medical-history and communication scores,
   every point with the turn and quote it rests on.
5. **New patients on demand.** The Case lab gives any authored person another disease (LLM binding + LLM audit + code
   lints, numbers never from the LLM) or builds patients from a persona dataset; cached cases replay for free.

Architecture in detail: **[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)** · roadmap: **[`docs/FUTURE.md`](docs/FUTURE.md)**.

## Status: built, optional, planned

- **Working on `main` today, free:** 4 hand-written cases × 2 personas, text interview (`./start.sh free`), diagnostic
  orders with a licensed image bank, the score card, the tutor view, the Case lab with cached (replayed) generated
  cases, and the offline eval harness.
- **Working but paid or optional:** voice (OpenAI STT / TTS, LLM brain and speaker; `./start.sh voice`), the Anam live
  avatar (`full`, needs a public LiveKit URL), live generation of uncached Case lab cases (capped spend), and the
  realtime speech-to-speech pipeline (built, experimental, A/B not run).
- **Planned** ([`docs/FUTURE.md`](docs/FUTURE.md)): real ECGs (today a placeholder that is never shown), a clinician
  review of the cases, streaming STT and a faster TTS, calibration targets per case and a validation study with
  students.

## Quick start for a first look (free)

```bash
npm ci                    # Node >= 22; after every pull, never `npm install`
cp .env.example .env      # secrets only; free mode needs none (settings are in the committed .env.shared; never commit .env)
./start.sh free           # text interview, rules brain, template speaker; ends with VIP_READY http://localhost:5173

# optional
npm run check             # typecheck + tests + web leakcheck, no paid calls
npm run agent:models      # voice / full only: after every npm ci (turn-detector model files, #155)
```

Always pass the mode. Without a mode argument `./start.sh` takes `VIP_MODE` from the settings, whose shared default is `voice` (paid; it asks "Type yes"). Pass `free` for a no-cost run.

Voice (`./start.sh voice`) needs an OpenAI key and LiveKit; `full` adds the Anam live avatar and a public LiveKit URL.
Both are paid and ask "Type yes" first. Details: [`STARTUP.md`](STARTUP.md). Demo script: [`docs/build/demo-showcase.md`](docs/build/demo-showcase.md) (migraine case, 12 turns) and [`docs/build/RUNBOOK.md`](docs/build/RUNBOOK.md) §4 (Frank vs Linda).

## Honest limits

Medical content is AI-reviewed against cited guidelines, not clinician-reviewed (D-CM67). Speech goes to OpenAI
(outside the EU) and, with the avatar, to Anam. Latency was measured at p50 4.6 s end of speech to first audio before
the latest end-of-turn cuts, which are not re-measured yet ([`docs/build/latency-analysis.md`](docs/build/latency-analysis.md)).
The target is p50 <= 2.0 s with the rules brain and <= 2.5 s with the LLM brain (1.3 s stretch, H-10 / D-CM17); the cuts
since then shorten the end-of-turn wait, the largest hop (cap 1000 ms, D-CM95; floor and VAD silence, D-CM94 / D-CM98).
A training tool, not medical advice; synthetic patients only.

## Where to read next

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): the system as built (canonical)
- [`docs/FUTURE.md`](docs/FUTURE.md): roadmap and future directions (canonical)
- [`STARTUP.md`](STARTUP.md): start modes, config, paid confirmation
- [`docs/build/README.md`](docs/build/README.md): build guide, layout, env vars, run commands
- [`docs/build/RUNBOOK.md`](docs/build/RUNBOOK.md): running the demo
- [`docs/build/demo-showcase.md`](docs/build/demo-showcase.md): the 12-turn showcase script
- [`docs/case-generation/README.md`](docs/case-generation/README.md): case generation (original plan, how it works today, future directions)
- [`docs/calibration/README.md`](docs/calibration/README.md): persona calibration (future research direction)
- [`docs/vip-design/`](docs/vip-design/architecture.md): original design, requirements, ideas backlog, research reports
- [`coordination/DECISIONS.md`](coordination/DECISIONS.md) and [`coordination/CONTRACTS.md`](coordination/CONTRACTS.md): decision record and interfaces
- [`docs/pitch/vip-pitch-deck.html`](docs/pitch/vip-pitch-deck.html): pitch deck *(older than this README and not yet
  refreshed: parts of its "future" list are built now; ARCHITECTURE.md and FUTURE.md are the current state)*
- [`CLAUDE.md`](CLAUDE.md): project rules and team coordination (read first, also for agents)

---

# Developer reference (team)

The sections below are the team's working notes; the jury-facing part ends above.

## Disclosure policy

Disclosure policy: asked case-authored negatives get a direct qualified denial. Extra volunteering is limited to explicitly designated disease-unrelated facts, with one seeded 30% opportunity per eligible turn and at most one fact; no symptoms are invented, including when the case has no explicit negative. Direct answers and authored opening/open-question routes keep their disclosure rules ([D-RM5 / #180](coordination/DECISIONS.md)).

## Quick start

*(Merged into "Quick start for a first look" above; the team's full block is kept here.)*

```bash
npm ci                    # Node >= 22; after every pull, never `npm install`
npm run agent:models      # voice: after every npm ci (turn-detector model files, #155)
cp .env.example .env      # secrets only (key from MN); settings are in the committed .env.shared; never commit .env
npm run check             # typecheck + tests + web leakcheck, no paid calls
./start.sh                # start a local session: asks free / voice / full, ends with VIP_READY http://localhost:5173 (STARTUP.md)
```

Note: without a mode argument `./start.sh` takes `VIP_MODE` from the settings, whose shared default is `voice` (paid; it asks "Type yes"). Pass `free` for a no-cost run.
