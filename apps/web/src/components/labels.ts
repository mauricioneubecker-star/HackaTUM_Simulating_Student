/** Display texts shared by several components. */
import type { DiagnosticMethod, ImagingRegion, Setting, Sex, VoicePipeline } from "@vip/shared";

const SETTING_LABELS: Record<Setting, string> = {
  GP: "GP practice",
  ED: "Emergency department",
  hospital: "Hospital ward",
};

const PIPELINE_LABELS: Record<VoicePipeline, string> = {
  cascade: "Cascade",
  realtime: "Realtime",
};

/**
 * Name of a voice pipeline as the tutor view shows it.
 * @param pipeline The pipeline asked for; null or undefined = the server's default.
 * @returns The label, e.g. "Realtime" or "Server default".
 */
export function pipelineLabel(pipeline: VoicePipeline | null | undefined): string {
  return pipeline ? PIPELINE_LABELS[pipeline] : "Server default";
}

/**
 * Human-readable name of a care setting.
 * @param setting Setting from the case summary.
 * @returns Label for the UI; unknown values are shown as they are.
 */
export function settingLabel(setting: Setting): string {
  return SETTING_LABELS[setting] ?? setting;
}

/**
 * Age and sex line of a persona card, e.g. "58 · male".
 * @param age Age in years.
 * @param sex Sex from the summary.
 * @returns The line.
 */
export function ageSexLabel(age: number, sex: Sex): string {
  return `${age} · ${sex}`;
}

/**
 * Initials of a name for the small round chat avatar (never the patient's face).
 * @param name Full name.
 * @returns Up to two upper-case letters.
 */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0]!, parts[parts.length - 1]!] : parts;
  return letters.map((p) => p[0]!.toUpperCase()).join("");
}

/** Agent states the call bar shows; a streaming text reply counts as speaking. */
export type CallState = "joining" | "listening" | "thinking" | "speaking";

const CALL_STATE_LABELS: Record<CallState, string> = {
  joining: "Patient is joining…",
  listening: "Patient is listening",
  thinking: "Patient is thinking…",
  speaking: "Patient is speaking",
};

/**
 * Words for an agent state in the call bar.
 * @param state The state.
 * @returns The label.
 */
export function callStateLabel(state: CallState): string {
  return CALL_STATE_LABELS[state];
}

const ORDER_LABELS: Record<DiagnosticMethod, string> = {
  xray: "X-ray",
  mri: "MRI",
  labs: "Blood count",
  ecg: "ECG",
};

/**
 * Name of a diagnostic method as the order menu shows it (result section title fallback).
 * @param method The method.
 * @returns The label, e.g. "X-ray" or "Blood count".
 */
export function orderLabel(method: DiagnosticMethod): string {
  return ORDER_LABELS[method];
}

/**
 * Text and accessible name of an order button.
 * @param method The method.
 * @returns The label, e.g. "Order X-ray" or "Order blood count".
 */
export function orderButtonLabel(method: DiagnosticMethod): string {
  const label = ORDER_LABELS[method];
  // "Blood count" reads as a noun phrase after "Order"; abbreviations keep their capitals.
  return `Order ${method === "labs" ? label.toLowerCase() : label}`;
}

const REGION_LABELS: Record<ImagingRegion, string> = {
  chest: "Chest",
  head: "Head",
  hand: "Hand",
  knee: "Knee",
  lumbar_spine: "Lumbar spine",
};

/**
 * Display name of an imaging region (#133): region picker buttons and result titles.
 * @param region The region.
 * @returns The label, e.g. "Chest" or "Lumbar spine"; an unknown value is shown as it is.
 */
export function regionLabel(region: ImagingRegion): string {
  return REGION_LABELS[region] ?? region;
}
