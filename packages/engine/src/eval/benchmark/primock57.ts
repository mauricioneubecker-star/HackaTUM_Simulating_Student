import { parseTextGrid } from "./textGrid.js";
import type { BenchTranscript, BenchTurn } from "./types.js";

/** Retain uncertain speech; omit documented UNIN and the source-observed INAUDIBLE_SPEECH alias. */
function cleanText(text: string): string {
  return text.replace(/<\/?UNSURE>/g, "").replace(/<(?:UNIN|INAUDIBLE_SPEECH)\/>/g, " ").replace(/\s+/gu, " ").trim();
}

function speakerTurns(text: string, name: "Doctor" | "Patient", role: BenchTurn["role"]): BenchTurn[] {
  const grid = parseTextGrid(text);
  const intervalTiers = grid.tiers.filter((tier) => tier.kind === "interval");
  // Most source files use "Speaker"; the paired filename supplies its explicit doctor/patient role.
  const candidates = intervalTiers.filter((tier) => [name.toLowerCase(), "speaker"].includes(tier.name.trim().toLowerCase()));
  if (candidates.length !== 1) throw new Error(`Expected exactly one ${name} interval tier`);
  const tier = candidates[0]!;
  if (tier.name.trim().toLowerCase() === "speaker" && intervalTiers.length !== 1) {
    throw new Error(`Ambiguous generic Speaker tier for ${name}`);
  }
  if (tier.kind !== "interval") throw new Error(`Expected a ${name} interval tier`);
  return tier.intervals.flatMap((interval) => {
    const clean = cleanText(interval.text);
    return clean ? [{ role, text: clean, startMs: interval.start * 1000, endMs: interval.end * 1000 }] : [];
  });
}

/**
 * Interleave paired utterance files, then join adjacent utterances by the same speaker into a conversational turn.
 * Keep cross-speaker overlap: no timestamp is truncated to force a strict alternating conversation.
 */
export function normalizePriMock57(id: string, doctor: string, patient: string): BenchTranscript {
  if (!id.trim()) throw new Error("PriMock57 transcript id must not be empty");
  const utterances = [...speakerTurns(doctor, "Doctor", "clinician"), ...speakerTurns(patient, "Patient", "patient")];
  utterances.sort((a, b) => a.startMs! - b.startMs! || a.endMs! - b.endMs! || a.role.localeCompare(b.role));
  const turns: BenchTurn[] = [];
  for (const utterance of utterances) {
    const previous = turns.at(-1);
    if (previous?.role === utterance.role) {
      previous.text += ` ${utterance.text}`;
      previous.endMs = Math.max(previous.endMs!, utterance.endMs!);
    } else {
      turns.push({ ...utterance });
    }
  }
  if (!turns.length) throw new Error(`PriMock57 transcript ${id} has no intelligible speech`);
  return { source: "primock57", id, licence: "CC BY 4.0", turns };
}
