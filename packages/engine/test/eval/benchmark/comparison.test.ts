import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PersonaId } from "@vip/shared";
import type { BenchSample, VipEvidenceKind } from "../../../src/eval/benchmark/analysisTypes.js";
import { buildComparisonReport, renderComparisonMarkdown, writeComparisonReport } from "../../../src/eval/benchmark/comparison.js";
import { main } from "../../../src/eval/benchmark/cli.js";
import { normalizeVipLines } from "../../../src/eval/benchmark/vip.js";
import { makeLine } from "../fixtures.js";

const timestamp = "2026-11-28T12:00:00.000Z";
function human(id: string, text: string): BenchSample {
  return { transcript: { source: "primock57", id, licence: "CC BY 4.0", turns: [{ role: "patient", text }] },
    provenance: { kind: "human", declaredBy: "source", sourceFiles: [], engines: [], models: [], modes: [], pipelines: [] } };
}
const vip = (id: string, persona: PersonaId = "P-one", kind: VipEvidenceKind = "fake"): BenchSample => normalizeVipLines([
  makeLine({ sessionId: id, personaId: persona, student: "How are things?", patientRaw: "secret raw markup {F-hidden}", patientHeard: "I feel fine.", latency: { firstAudioMs: 5 } as never }),
], kind, `${id}.jsonl`)[0]!;

afterEach(() => vi.restoreAllMocks());

describe("benchmark comparison reports", () => {
  it("aggregates corpus denominators and separates VIP persona/evidence kinds", () => {
    const report = buildComparisonReport([human("h1", "Angina."), human("h2", "Hello you there fine."),
      vip("f1"), vip("f2"), vip("r1", "P-one", "replay"), vip("f3", "P-two")], timestamp);
    expect(report.groups).toHaveLength(4);
    const people = report.groups.find((group) => group.source === "primock57")!;
    expect(people.transcripts).toBe(2);
    expect(people.patientTurns).toBe(2);
    expect(people.patientWords).toBe(5);
    expect(people.metrics.distinctJargonHitsPer100PatientWords).toBe(20);
    expect(people.metrics.answerWords).toEqual({ n: 2, median: 2.5, p90: 3.7 });
    const fake = report.groups.find((group) => group.personaId === "P-one" && group.evidenceKind === "fake")!;
    expect(fake.transcripts).toBe(2);
    expect(fake.provenance.engines).toEqual(["engine@test"]);
    expect(fake.provenance.models).toEqual([{ speaker: "template" }]);
    expect(fake.provenance.declaration).toBe("caller");
    expect(fake.metrics.responseGapMs).toMatchObject({ n: 0, median: null, p90: null });
    expect(fake.metrics.responseGapMs.unavailableReason).toContain("No adjacent");
    expect(fake.metrics.leakRate.value).toBeNull();
    expect(fake.metrics.volunteeringRate.value).toBeNull();
    expect(JSON.stringify(report)).not.toContain("secret raw markup");
  });

  it("preserves supplied timing and measured zeroes without fabricating empty evidence", () => {
    const timed = human("timed", "Hello.");
    timed.transcript.turns = [{ role: "clinician", text: "How are you?", startMs: 0, endMs: 100 },
      { role: "patient", text: "Hello.", startMs: 100, endMs: 200 }];
    const group = buildComparisonReport([timed], timestamp).groups[0]!;
    expect(group.metrics.responseGapMs).toEqual({ n: 1, median: 0, p90: 0, unavailableReason: null });
    expect(group.metrics.patientTurnDurationMs.median).toBe(100);
    expect(group.metrics.negativeResponseGapShare).toBe(0);
    expect(group.metrics.disfluencyMatchesPer100PatientWords).toBe(0);
    const empty = human("empty", " ");
    const emptyGroup = buildComparisonReport([empty], timestamp).groups[0]!;
    expect(emptyGroup.patientTurns).toBe(0);
    expect(emptyGroup.metrics.answerWords).toEqual({ n: 0, median: null, p90: null });
    expect(emptyGroup.metrics.distinctJargonHitsPer100PatientWords).toBeNull();
    expect(emptyGroup.metrics.negativeResponseGapShare).toBeNull();
    expect(buildComparisonReport([], timestamp).groups).toEqual([]);
  });

  it("rejects duplicate interview/session identity even if evidence labels differ", () => {
    expect(() => buildComparisonReport([human("same", "Hello."), human("same", "Hi.")])).toThrow(/Duplicate/);
    expect(() => buildComparisonReport([vip("same"), vip("same", "P-two", "live")])).toThrow(/Duplicate/);
  });

  it("does not mix human and VIP provenance or invalid source fields", () => {
    const claimedLive = human("h", "Hello.");
    claimedLive.provenance.kind = "live";
    expect(() => buildComparisonReport([claimedLive])).toThrow(/disagree/);
    const missingLabel = vip("f");
    missingLabel.provenance.kind = undefined as never;
    expect(() => buildComparisonReport([missingLabel])).toThrow(/evidence kind/);
    const missingIdentity = vip("f");
    missingIdentity.transcript.personaId = "";
    expect(() => buildComparisonReport([missingIdentity])).toThrow(/personaId/);
  });

  it("writes only descriptive statistics, methods and attribution, with unavailable metrics explicit", async () => {
    const root = await mkdtemp(join(tmpdir(), "vip-benchmark-report-"));
    try {
      const report = buildComparisonReport([human("h", "Hello."), vip("f")], timestamp);
      const paths = await writeComparisonReport(report, root);
      expect(JSON.parse(await readFile(paths.json, "utf8"))).toEqual(report);
      const markdown = await readFile(paths.markdown, "utf8");
      expect(markdown).toBe(renderComparisonMarkdown(report));
      expect(markdown.toLowerCase()).toContain("distinct jargon hits");
      expect(markdown).toContain("caller declaration");
      expect(markdown).toContain("fake");
      expect(markdown).toContain("Volunteering: unavailable");
      expect(markdown).toContain("Leak rate: unavailable");
      expect(markdown).toContain("student-utterance contract");
      expect(markdown).toContain("patient-topic comparison");
      expect(markdown).toContain("CC BY 4.0");
      expect(markdown).not.toMatch(/NaN|Infinity/);
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it.each([
    ["compare", "primock57"], ["compare", "primock57", "--vip-log", "a.jsonl"],
    ["compare", "primock57", "--vip-kind", "guess", "--vip-log", "a.jsonl"],
    ["compare", "primock57", "--vip-kind", "fake", "--vip-log"],
    ["compare", "primock57", "--vip-kind", "fake", "--vip-log", "a.jsonl", "--unknown", "x"],
    ["compare", "constructor", "--vip-kind", "fake", "--vip-log", "a.jsonl"],
  ].map((args) => ({ args })))("rejects malformed comparison args $args before touching data", async ({ args }) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await main(args)).toBe(2);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("usage:"));
  });

  it("rejects repeated resolved log paths before any data load", async () => {
    await expect(main(["compare", "primock57", "--vip-kind", "fake", "--vip-log", "a.jsonl", "--vip-log", "./a.jsonl"])).rejects.toThrow(/Duplicate benchmark log/);
  });

  it("rejects symlink aliases of the same log before any transcript read", async () => {
    const root = await mkdtemp(join(tmpdir(), "vip-benchmark-alias-"));
    try {
      const file = join(root, "session.jsonl");
      const alias = join(root, "alias.jsonl");
      await writeFile(file, "Deliberately not a valid turn log");
      await symlink(file, alias);
      await expect(main(["compare", "primock57", "--vip-kind", "fake", "--vip-log", file,
        "--vip-log", alias, "--data-dir", join(root, "missing-data")])).rejects.toThrow(/same canonical file/);
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("rejects an empty VIP log instead of silently producing a human-only comparison", async () => {
    const root = await mkdtemp(join(tmpdir(), "vip-benchmark-empty-"));
    try {
      const file = join(root, "empty.jsonl");
      await writeFile(file, "\n");
      await expect(main(["compare", "primock57", "--vip-kind", "fake", "--vip-log", file,
        "--data-dir", join(root, "missing-data")])).rejects.toThrow(/contains no sessions/);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
