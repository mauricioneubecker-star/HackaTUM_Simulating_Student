# Live voice demo, 2026-11-28 15:35–16:07 (main 5c93065)
Three sessions through the web UI with the real engine and the live speaker (gpt-5.4-mini). Raw turn logs are in `results/`.
- **Frank, `DIRECTOR=rules` (eda29501, 12 turns), and Tom, t2dm, rules (8c403ba4, 10 turns):**
  - no leaks, contradictions or doctor role
  - stock-phrase repetition (#64)
  - analyzer misreads "wife" and "chest discomfort" (#65)
  - first audio p50 about 3.1–3.4 s (endpointing, STT and TTS about 1 s each)
- **Frank, `DIRECTOR=llm` (e0e875c2, 22 turns):** `release_blocked:F-pain:illegal_step` ×3 plus onset / med-bp blocks. This is the #71 pattern, live.
- Cost about $0.25 (see meta.json). Analysis: the log-analysis report on #64 / #65 / #66. Text-mode follow-up: #70.
