# Speaker notes

Notes for [`vip-pitch-deck.html`](vip-pitch-deck.html), one section per slide.

## Slide 1: LSD

Open with the slogan and the one-liner, then go straight to the problem. Whole pitch at most 3 minutes (D-S11). Product name per D-LM2.

## Slide 2: Architecture: what data goes where

Three phases. Before: person (demographics + OCEAN) plus disease module go into an LLM that writes the history; a second LLM call audits; the lie is set by code from personality. Each turn: the brain reads the whole case and proposes; code rules decide; the actor only gets released facts, so it cannot leak. After: the score card is code over the turn log; it uses the labels the brain gave each student turn, so it has no LLM call of its own.

## Slide 3: What makes LSD special, and what comes next

Left: all built and on main. Right: docs/FUTURE.md. Latency was 4.6 s p50 before the latest cuts.
