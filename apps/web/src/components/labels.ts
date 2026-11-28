/** Display texts shared by several components. */
import type { Setting, Sex } from "@vip/shared";

const SETTING_LABELS: Record<Setting, string> = {
  GP: "GP practice",
  ED: "Emergency department",
  hospital: "Hospital ward",
};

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
