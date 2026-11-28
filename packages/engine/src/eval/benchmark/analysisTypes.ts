import type { TurnLogLine } from "@vip/shared";
import type { BenchTranscript } from "./types.js";

export type VipEvidenceKind = "fake" | "replay" | "live";
export type EvidenceKind = "human" | VipEvidenceKind;

/** Provenance is declared by the input adapter; model names alone do not establish that a run was live. */
export interface BenchSample {
  transcript: BenchTranscript;
  provenance: {
    kind: EvidenceKind;
    declaredBy: "source" | "caller";
    sourceFiles: string[];
    engines: string[];
    models: TurnLogLine["models"][];
    modes: TurnLogLine["mode"][];
    pipelines: NonNullable<TurnLogLine["pipeline"]>[];
    sourceCommit?: string;
    sourceArchiveSha256?: string;
  };
}

/** Generic IDs are printable, nonempty and unpadded; persona adapters also enforce the shared P- prefix. */
export function validId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value === value.trim() && !/[\p{Cc}\p{Cf}]/u.test(value);
}
