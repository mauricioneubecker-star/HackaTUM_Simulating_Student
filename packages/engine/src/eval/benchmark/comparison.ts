import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BenchSample, EvidenceKind } from "./analysisTypes.js";
import { normalizePriMock57Directory, PRIMOCK57_COMMIT, PRIMOCK57_IDS } from "./download.js";
import { distribution, measureTranscript, QUESTION_FORMS, validateBenchTranscript, type Distribution } from "./metrics.js";

interface AvailableDistribution extends Distribution { unavailableReason: string | null }

export interface ComparisonGroup {
  source: BenchSample["transcript"]["source"];
  caseId?: string;
  personaId?: string;
  evidenceKind: EvidenceKind;
  transcripts: number;
  patientTurns: number;
  patientWords: number;
  provenance: {
    declaration: "source" | "caller";
    sessionIds: string[];
    sourceFiles: string[];
    sourceCommits: string[];
    sourceArchiveSha256s: string[];
    licences: string[];
    engines: string[];
    models: BenchSample["provenance"]["models"];
    modes: BenchSample["provenance"]["modes"];
    pipelines: BenchSample["provenance"]["pipelines"];
  };
  metrics: {
    answerWords: Distribution;
    answerSentences: Distribution;
    distinctJargonHits: number;
    distinctJargonHitsPer100PatientWords: number | null;
    disfluencyMatches: number;
    disfluencyMatchesPer100PatientWords: number | null;
    hedgeMatches: number;
    hedgeMatchesPer100PatientWords: number | null;
    responseGapMs: AvailableDistribution;
    patientTurnDurationMs: AvailableDistribution;
    negativeResponseGaps: number;
    negativeResponseGapShare: number | null;
    wordsByQuestionForm: Record<typeof QUESTION_FORMS[number], Distribution>;
    volunteeringRate: { value: null; reason: string };
    leakRate: { value: null; reason: string };
  };
}

export interface ComparisonReport {
  v: "benchmark-form-1";
  generatedAt: string;
  methods: string[];
  limitations: string[];
  attributions: { source: string; url: string; licence: string }[];
  groups: ComparisonGroup[];
}

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];
const per100 = (count: number, words: number): number | null => words ? count * 100 / words : null;

function validateSample(sample: BenchSample): void {
  validateBenchTranscript(sample.transcript);
  const provenance = sample.provenance;
  if (!provenance || !["human", "fake", "replay", "live"].includes(provenance.kind)) throw new Error("Invalid benchmark evidence kind");
  const human = sample.transcript.source !== "vip";
  if ((human && (provenance.kind !== "human" || provenance.declaredBy !== "source")) ||
      (!human && (provenance.kind === "human" || provenance.declaredBy !== "caller"))) {
    throw new Error("Benchmark source and evidence declaration disagree");
  }
  for (const key of ["sourceFiles", "engines", "modes", "pipelines"] as const) {
    if (!Array.isArray(provenance[key]) || provenance[key].some((value) => typeof value !== "string" || !value.trim())) {
      throw new Error(`Invalid benchmark provenance ${key}`);
    }
  }
  if (provenance.modes.some((mode) => !["text", "voice", "cli", "eval"].includes(mode)) ||
      provenance.pipelines.some((pipeline) => !["cascade", "realtime"].includes(pipeline))) throw new Error("Invalid benchmark mode/pipeline provenance");
  if (!Array.isArray(provenance.models) || provenance.models.some((model) => !model || typeof model !== "object" ||
      Array.isArray(model) || typeof model.speaker !== "string" || !model.speaker.trim() ||
      Object.values(model).some((value) => value !== undefined && (typeof value !== "string" || !value.trim())))) throw new Error("Invalid benchmark model provenance");
  if (provenance.sourceCommit !== undefined && (typeof provenance.sourceCommit !== "string" || !provenance.sourceCommit.trim())) {
    throw new Error("Invalid benchmark source commit");
  }
  if (provenance.sourceArchiveSha256 !== undefined && (typeof provenance.sourceArchiveSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(provenance.sourceArchiveSha256))) {
    throw new Error("Invalid benchmark source archive hash");
  }
}

/** Aggregate identical per-turn measures; corpus rates use total patient words, not an average of session rates. */
export function buildComparisonReport(samples: readonly BenchSample[], generatedAt = new Date().toISOString()): ComparisonReport {
  const identities = new Set<string>();
  const grouped = new Map<string, BenchSample[]>();
  for (const sample of samples) {
    validateSample(sample);
    const { transcript, provenance } = sample;
    const identity = JSON.stringify([transcript.source, transcript.id]);
    if (identities.has(identity)) throw new Error(`Duplicate benchmark transcript/session: ${transcript.id}`);
    identities.add(identity);
    const key = JSON.stringify([transcript.source, transcript.source === "vip" ? transcript.caseId : null,
      transcript.source === "vip" ? transcript.personaId : null, provenance.kind]);
    grouped.set(key, [...(grouped.get(key) ?? []), sample]);
  }
  const groups = [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, inputs]): ComparisonGroup => {
    const first = inputs[0]!;
    const measured = inputs.map((sample) => measureTranscript(sample.transcript));
    const sum = (key: "patientTurns" | "patientWords" | "distinctJargonHits" | "disfluencies" | "hedges"): number =>
      measured.reduce((total, item) => total + item[key], 0);
    const words = sum("patientWords");
    const gaps = measured.flatMap((item) => item.responseGapsMs);
    const durations = measured.flatMap((item) => item.patientDurationsMs);
    const models = new Map<string, BenchSample["provenance"]["models"][number]>();
    for (const model of inputs.flatMap((input) => input.provenance.models)) models.set(JSON.stringify(model), model);
    return {
      source: first.transcript.source,
      ...(first.transcript.source === "vip" ? { caseId: first.transcript.caseId, personaId: first.transcript.personaId } : {}),
      evidenceKind: first.provenance.kind,
      transcripts: inputs.length,
      patientTurns: sum("patientTurns"), patientWords: words,
      provenance: {
        declaration: first.provenance.declaredBy,
        sessionIds: inputs.map((input) => input.transcript.id),
        sourceFiles: unique(inputs.flatMap((input) => input.provenance.sourceFiles)),
        sourceCommits: unique(inputs.flatMap((input) => input.provenance.sourceCommit ? [input.provenance.sourceCommit] : [])),
        sourceArchiveSha256s: unique(inputs.flatMap((input) => input.provenance.sourceArchiveSha256 ? [input.provenance.sourceArchiveSha256] : [])),
        licences: unique(inputs.map((input) => input.transcript.licence)),
        engines: unique(inputs.flatMap((input) => input.provenance.engines)),
        models: [...models.values()], modes: unique(inputs.flatMap((input) => input.provenance.modes)),
        pipelines: unique(inputs.flatMap((input) => input.provenance.pipelines)),
      },
      metrics: {
        answerWords: distribution(measured.flatMap((item) => item.words)),
        answerSentences: distribution(measured.flatMap((item) => item.sentences)),
        distinctJargonHits: sum("distinctJargonHits"), distinctJargonHitsPer100PatientWords: per100(sum("distinctJargonHits"), words),
        disfluencyMatches: sum("disfluencies"), disfluencyMatchesPer100PatientWords: per100(sum("disfluencies"), words),
        hedgeMatches: sum("hedges"), hedgeMatchesPer100PatientWords: per100(sum("hedges"), words),
        responseGapMs: { ...distribution(gaps), unavailableReason: gaps.length ? null : "No adjacent clinician-end/patient-start interval timestamps supplied" },
        patientTurnDurationMs: { ...distribution(durations), unavailableReason: durations.length ? null : "No patient start/end interval timestamps supplied" },
        negativeResponseGaps: gaps.filter((gap) => gap < 0).length,
        negativeResponseGapShare: gaps.length ? gaps.filter((gap) => gap < 0).length / gaps.length : null,
        wordsByQuestionForm: Object.fromEntries(QUESTION_FORMS.map((form) =>
          [form, distribution(measured.flatMap((item) => item.questionWords[form]))])) as ComparisonGroup["metrics"]["wordsByQuestionForm"],
        volunteeringRate: { value: null, reason: "The shared analyzer classifies student utterances with case/context inputs; no context-free patient-topic comparison is defined" },
        leakRate: { value: null, reason: "Text-form metrics do not establish medical consistency or unasked disclosure" },
      },
    };
  });
  return {
    v: "benchmark-form-1", generatedAt,
    methods: [
      "The same measureTranscript function measures all sources; only nonempty patient text enters answer denominators, including unprompted openings.",
      "Words use English Intl.Segmenter; sentence counts use the shared T-CM7 countSentences helper. Quantiles interpolate at (n-1)*q.",
      "Distinct jargon hits use shared findJargon unchanged: each lexicon term is counted at most once per patient turn, with its lay allow-list. This is not an occurrence count.",
      "Disfluency matches: um, uh, erm, er, you know, I mean. Hedge matches: I think, I guess, maybe, perhaps, possibly, sort of, kind of, a bit, a little. These are descriptive lexical heuristics.",
      "Question forms are lexical wh/prompt, auxiliary, other or none; they are not validated clinical open/closed acts. A patient opening without a preceding clinician turn is none.",
      "The existing RuleAnalyzer is not applied to patient speech: its student-utterance contract requires case/context inputs and does not define a context-free volunteering metric.",
      "Response gaps use only an adjacent clinician end and patient start; negative gaps retain overlap. Duration is the supplied patient interval span, including pauses within a merged turn.",
      "VIP provenance is an explicit caller declaration (fake/replay/live), accompanied by recorded engine/model labels. Log write time and latency values are never converted into speech intervals.",
    ],
    limitations: [
      "These are speech-form distributions, not a realism score, medical-consistency validation, or evidence of zero leaks.",
      "Human mock GP consultations and VIP scripts can differ in setting, complaint, duration and question mix. This is not a matched or blinded comparison.",
      "PriMock57 joins adjacent same-speaker utterances and omits annotated unintelligible spans; VIP patient turns are committed replies. Segmentation and omitted speech affect the denominators.",
      ...(samples.some((sample) => sample.transcript.source === "fareez") ? [
        "Fareez transcripts were edited for grammar and punctuation and disfluencies were minimized; their filler rates do not measure raw spoken naturalness. Only the strict D:/P: accepted subset is included; ambiguous transcripts are excluded without role repair. No timing, case or persona metadata is inferred.",
      ] : []),
      "Fake/template runs test pipeline plumbing; replay wording is pregenerated. Neither establishes the quality or latency of a live model.",
      "Missing measurements remain null with sample counts/reasons. Volunteering and leak rates are not measured here. No paid judge or human ratings are included.",
    ],
    attributions: [
      ...(samples.some((sample) => sample.transcript.source === "primock57") ? [{ source: "PriMock57 — Papadopoulos Korfiatis et al. (2022), Babylon Health",
        url: `https://github.com/babylonhealth/primock57/tree/${PRIMOCK57_COMMIT}`, licence: "CC BY 4.0; normalized, with inaudible spans omitted" }] : []),
      ...(samples.some((sample) => sample.transcript.source === "fareez") ? [{ source: "Fareez et al. (2022) — simulated patient–physician interviews",
        url: "https://doi.org/10.6084/m9.figshare.16550013.v1", licence: "CC0 1.0; strict accepted subset of edited transcripts; cite the source" }] : []),
    ],
    groups,
  };
}

const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const value = (number: number | null): string => number === null ? "unavailable" : number.toFixed(2);

export function renderComparisonMarkdown(report: ComparisonReport): string {
  const lines = ["# Conversation form benchmark", "", `Generated: ${report.generatedAt}`, "",
    "Evidence labels are explicit. Fake/template and replay outputs do not establish live-model quality.", "",
    "| Source / persona | Evidence | Sessions | Patient turns | Patient words | Answer words median / p90 | Sentences median / p90 | Distinct jargon hits / 100 words | Disfluency matches / 100 words |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|"];
  for (const group of report.groups) lines.push(`| ${cell([group.source, group.caseId, group.personaId].filter(Boolean).join(" / "))} | ${group.evidenceKind} | ${group.transcripts} | ${group.patientTurns} | ${group.patientWords} | ${value(group.metrics.answerWords.median)} / ${value(group.metrics.answerWords.p90)} | ${value(group.metrics.answerSentences.median)} / ${value(group.metrics.answerSentences.p90)} | ${value(group.metrics.distinctJargonHitsPer100PatientWords)} | ${value(group.metrics.disfluencyMatchesPer100PatientWords)} |`);
  lines.push("", "## Timing and lexical question forms", "");
  for (const group of report.groups) {
    lines.push(`### ${cell([group.source, group.caseId, group.personaId, group.evidenceKind].filter(Boolean).join(" / "))}`, "",
      `Response gap: n=${group.metrics.responseGapMs.n}, median=${value(group.metrics.responseGapMs.median)} ms, p90=${value(group.metrics.responseGapMs.p90)} ms. ${group.metrics.responseGapMs.unavailableReason ?? "Negative gaps preserve overlap."}`,
      `Patient duration: n=${group.metrics.patientTurnDurationMs.n}, median=${value(group.metrics.patientTurnDurationMs.median)} ms, p90=${value(group.metrics.patientTurnDurationMs.p90)} ms. ${group.metrics.patientTurnDurationMs.unavailableReason ?? "Interval spans include pauses within merged turns."}`,
      `Hedge matches / 100 patient words: ${value(group.metrics.hedgeMatchesPer100PatientWords)}.`, "",
      "| Lexical form | Answers (n) | Words median | Words p90 |", "|---|---:|---:|---:|");
    for (const form of QUESTION_FORMS) { const metric = group.metrics.wordsByQuestionForm[form]; lines.push(`| ${form} | ${metric.n} | ${value(metric.median)} | ${value(metric.p90)} |`); }
    lines.push("", `Volunteering: unavailable — ${group.metrics.volunteeringRate.reason}.`, `Leak rate: unavailable — ${group.metrics.leakRate.reason}.`, "");
  }
  lines.push("## Methods", "", ...report.methods.map((method) => `- ${method}`), "", "## Limits", "", ...report.limitations.map((limit) => `- ${limit}`), "", "## Attribution", "");
  for (const attribution of report.attributions) lines.push(`- [${cell(attribution.source)}](${attribution.url}) — ${cell(attribution.licence)}.`);
  if (!report.attributions.length) lines.push("No external human transcript source included.");
  return `${lines.join("\n")}\n`;
}

/** Rebuild from hash-checked raw files before analysis; edited derived JSON cannot silently change this source. */
export async function loadPriMock57Samples(dataRoot: string): Promise<BenchSample[]> {
  await normalizePriMock57Directory(dataRoot);
  return Promise.all(PRIMOCK57_IDS.map(async (id): Promise<BenchSample> => {
    const path = join(dataRoot, "primock57", "normalized", `${id}.json`);
    const transcript: unknown = JSON.parse(await readFile(path, "utf8"));
    validateBenchTranscript(transcript);
    if (transcript.source !== "primock57" || transcript.id !== id) throw new Error(`Unexpected PriMock57 derived identity: ${id}`);
    return { transcript, provenance: { kind: "human", declaredBy: "source", sourceFiles: [path], sourceCommit: PRIMOCK57_COMMIT,
      engines: [], models: [], modes: [], pipelines: [] } };
  }));
}

export async function writeComparisonReport(report: ComparisonReport, outDir: string): Promise<{ json: string; markdown: string }> {
  await mkdir(outDir, { recursive: true });
  const json = join(outDir, "report.json");
  const markdown = join(outDir, "report.md");
  await writeFile(json, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(markdown, renderComparisonMarkdown(report));
  return { json, markdown };
}
