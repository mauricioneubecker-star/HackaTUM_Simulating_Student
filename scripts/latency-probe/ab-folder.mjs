// Builds the run folder of the #83 latency A/B from the two raw probe logs (levers off = A, defaults = B).
// Usage: node scripts/latency-probe/ab-folder.mjs <A.json> <B.json> <outDir> <sha7> <actualUsd>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const [a, b, out, sha, usd] = process.argv.slice(2);
const A = JSON.parse(readFileSync(a, "utf8"));
const B = JSON.parse(readFileSync(b, "utf8"));

/** Nearest-rank percentile. */
const pct = (v, p) => {
  const s = [...v].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
};

/** Stats of one probe log (one LLM call per turn, so calls[i] belongs to turns[i]). */
const stat = (j) => {
  const ms = j.turns.map((t) => t.brainMs);
  const lead = j.turns.map((t, i) => j.calls[i].ms - t.brainMs);
  return {
    p50: pct(ms, 50),
    p95: pct(ms, 95),
    max: Math.max(...ms),
    over1200: ms.filter((x) => x > 1200).length,
    ftP50: pct(j.calls.map((c) => c.firstTokenMs).filter(Boolean), 50),
    callP50: pct(j.calls.map((c) => c.ms), 50),
    earlyLead50: pct(lead, 50),
    resolvedBeforeCallEnd: lead.filter((x) => x > 50).length,
    earlyEvents: j.turns.filter((t) => t.early).length,
    fallbacks: j.summaries[0].fallbacks,
    cached: j.summaries[0].cachedTokens,
  };
};
const sa = stat(A);
const sb = stat(B);
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/results.json`, JSON.stringify({ A_levers_off: { ...A, stat: sa }, B_defaults: { ...B, stat: sb } }, null, 2));
const r = Math.round;
const d = (k) => `${sb[k] - sa[k] >= 0 ? "+" : ""}${r(sb[k] - sa[k])}`;
const when = new Date().toISOString().slice(0, 16).replace("T", " ");
writeFileSync(
  `${out}/summary.md`,
  `# #83 latency A/B, brain probe, levers off vs on (${when} UTC)

\`brain.ts --live --models gpt-5.4-mini --max-usd 0.3 --gap-ms 6000\` at \`${sha}\`, run back to back from one laptop. A = \`BRAIN_EARLY_RESOLVE=0 LLM_KEEPALIVE_MS=0 LLM_WARMUP=0\`, B = defaults. 28 brain calls each. Cost $${usd} (list prices, both runs). Curated: [latency-baseline.md](../../latency-baseline.md) "P2 #83 A/B".

| | A off | B on | delta |
|---|---|---|---|
| brainMs p50 / p95 / max (ms) | ${r(sa.p50)} / ${r(sa.p95)} / ${r(sa.max)} | ${r(sb.p50)} / ${r(sb.p95)} / ${r(sb.max)} | ${d("p50")} / ${d("p95")} / ${d("max")} |
| > 1200 ms | ${sa.over1200} | ${sb.over1200} | |
| first token p50 (ms) | ${r(sa.ftP50)} | ${r(sb.ftP50)} | ${d("ftP50")} |
| whole LLM call p50 (ms) | ${r(sa.callP50)} | ${r(sb.callP50)} | ${d("callP50")} |
| turns resolved >50 ms before the stream ended (early resolve) | ${sa.resolvedBeforeCallEnd} | ${sb.resolvedBeforeCallEnd} | |
| llm / fallback | ${28 - sa.fallbacks} / ${sa.fallbacks} | ${28 - sb.fallbacks} / ${sb.fallbacks} | |

Caveats: n = 28 per arm, one pair of runs, one network, so the model's own variance (first token alone moved ${d("ftP50")} ms) is mixed into the delta; treat it as direction, not a precise gain. The probe does not surface the \`brain_early\` event (0 counted in both), so early resolve is shown indirectly: in B brainMs ended a median ${r(sb.earlyLead50)} ms before the call finished, on ${sb.resolvedBeforeCallEnd}/28 turns; in A on ${sa.resolvedBeforeCallEnd}. \`brain_early_mismatch\`: 0 in both console logs. New connections are not measurable in the probe (no hook). Warm-up (\`LLM_WARMUP\`) is an agent session hook and is not exercised; keep-alive is exercised (6 s gaps, above Node's 4 s default). Cached input tokens differ by chance (A ${sa.cached}, B ${sb.cached}).
`,
);
writeFileSync(
  `${out}/meta.json`,
  JSON.stringify(
    {
      kind: "latency-brain-ab",
      issue: "#83",
      gitSha: sha,
      models: ["gpt-5.4-mini"],
      maxUsdPerRun: 0.3,
      command:
        "BRAIN_EARLY_RESOLVE=0 LLM_KEEPALIVE_MS=0 LLM_WARMUP=0 npm run latency:brain -- --live --models gpt-5.4-mini --max-usd 0.3 --gap-ms 6000 (A); same without the env (B)",
      env: { DIRECTOR: "llm", SPEAKER: "template", LLM_MODE: "live", BRAIN_TIMEOUT_MS: 10000, GAP_MS: 6000 },
      caseId: "angina-stable-001",
      personas: ["P-downplayer", "P-worrier"],
      rawLogs: [a, b].map((f) => "logs/latency-probe/" + f.split("/").pop()),
      upperBoundUsdPerRun: 0.18,
      actualUsd: Number(usd),
      budgetLine: "coordination/BUDGET.md #83 latency A/B",
      builtBy: "scripts/latency-probe/ab-folder.mjs",
    },
    null,
    2,
  ),
);
