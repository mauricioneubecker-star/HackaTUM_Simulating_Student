/** The post-binding constraint step looks at the binding (#221 task 2). Free. */
import { describe, expect, it } from "vitest";
import { bindingConstraints } from "../src/constraints/binding.js";
import type { Binding } from "../src/types.js";

const binding = (over: Partial<Binding> = {}): Binding => ({
  persona: "persona:r0-s7", disease: "disease:angina-stable", quality: "llm_drafted", opener: "x", mood: "x", innerMonologue: "x", exitLine: "x",
  ice: [], factOverrides: { "F-smoking": { lay: "a pack a day" } }, review: { status: "llm_drafted", scope: "medical" }, ...over,
});
const ids = ["F-smoking", "F-chest"];

describe("bindingConstraints", () => {
  it("passes a binding for the right person and disease with known fact ids", () => {
    const r = bindingConstraints({ personaId: "persona:r0-s7", diseaseId: "disease:angina-stable", factIds: ids }, binding());
    expect(r.every((x) => x.ok)).toBe(true);
  });
  it("rejects a binding of another person or disease", () => {
    const r = bindingConstraints({ personaId: "persona:r1-s7", diseaseId: "disease:angina-stable", factIds: ids }, binding());
    expect(r.find((x) => x.id === "binding.persona")?.ok).toBe(false);
    const d = bindingConstraints({ personaId: "persona:r0-s7", diseaseId: "disease:other", factIds: ids }, binding());
    expect(d.find((x) => x.id === "binding.disease")?.ok).toBe(false);
  });
  it("rejects an override for an unknown fact id", () => {
    const r = bindingConstraints({ personaId: "persona:r0-s7", diseaseId: "disease:angina-stable", factIds: ids }, binding({ factOverrides: { "F-invented": { lay: "x" } } }));
    expect(r.find((x) => x.id === "binding.fact-ids")?.ok).toBe(false);
  });
});
