/** Dataset-independent input of the later shared benchmark metrics. Kept local until a second consumer needs it. */
export interface BenchTurn {
  role: "clinician" | "patient";
  text: string;
  startMs?: number;
  endMs?: number;
}

export interface BenchTranscript {
  source: "primock57" | "fareez" | "aci-bench" | "vip";
  id: string;
  caseId?: string;
  personaId?: string;
  licence: string;
  turns: BenchTurn[];
}

export interface TextGridInterval {
  start: number;
  end: number;
  text: string;
}

interface TierDomain {
  name: string;
  start: number;
  end: number;
}

export interface TextGridIntervalTier extends TierDomain {
  kind: "interval";
  intervals: TextGridInterval[];
}

export interface TextGridPointTier extends TierDomain {
  kind: "point";
  points: { time: number; text: string }[];
}

export interface TextGrid {
  start: number;
  end: number;
  tiers: (TextGridIntervalTier | TextGridPointTier)[];
}
