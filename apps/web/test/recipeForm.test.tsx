// @vitest-environment jsdom-web
/** RecipeForm (#219): slots drawn or pinned; "Like" and "Keep" are separate, labelled options. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryCatalogResponse } from "@vip/shared";
import { RecipeForm } from "../src/components/RecipeForm.js";
import type { UseRecipe } from "../src/state/useRecipe.js";
import { CATALOG, drawn } from "./support/generatePatient.js";

afterEach(cleanup);

/**
 * A recipe stand-in with spies.
 * @param over State replacements.
 * @returns The recipe.
 */
function recipeOf(over: Partial<UseRecipe> = {}): UseRecipe {
  return { request: { seed: 7 }, drawn: null, status: "ready", pin: vi.fn(), unpin: vi.fn(), redraw: vi.fn(), setSeed: vi.fn(), ...over };
}

/**
 * Render the form.
 * @param recipe Recipe stand-in.
 * @param catalog Catalog.
 * @returns Nothing.
 */
const show = (recipe: UseRecipe, catalog: CaseFactoryCatalogResponse = CATALOG): void => void render(<RecipeForm catalog={catalog} recipe={recipe} />);

describe("RecipeForm", () => {
  it("pins and unpins the disease", () => {
    const recipe = recipeOf();
    show(recipe);
    fireEvent.change(screen.getByLabelText("Disease"), { target: { value: "angina-stable" } });
    expect(recipe.pin).toHaveBeenCalledWith("disease", "angina-stable");
    fireEvent.change(screen.getByLabelText("Disease"), { target: { value: "" } });
    expect(recipe.unpin).toHaveBeenCalledWith("disease");
  });

  it("offers Like <name> (OCEAN and behaviour) and Keep <name> (whole person) as separate labelled options", () => {
    show(recipeOf());
    expect(screen.getByRole("option", { name: "Like Frank Miller" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Keep Frank Miller" })).toBeTruthy();
    expect(screen.getByRole("group", { name: /Like a named person \(OCEAN and behaviour only\)/ })).toBeTruthy();
    expect(screen.getByRole("group", { name: /Keep a named person \(the whole person\)/ })).toBeTruthy();
  });

  it("pins a persona personality as { kind: persona }", () => {
    const recipe = recipeOf();
    show(recipe);
    fireEvent.change(screen.getByLabelText("Personality"), { target: { value: "like:angina-stable-001|P-frank" } });
    expect(recipe.pin).toHaveBeenCalledWith("personality", { kind: "persona", caseId: "angina-stable-001", personaId: "P-frank" });
  });

  it("pins a preset by the catalog's name and shows the catalog's label", () => {
    const recipe = recipeOf();
    show(recipe);
    expect(screen.getByRole("option", { name: "Overanxious" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Personality"), { target: { value: "preset:overanxious" } });
    expect(recipe.pin).toHaveBeenCalledWith("personality", { kind: "preset", preset: "overanxious" });
  });

  it("custom starts from the drawn scores and shows five sliders that pin the scores", () => {
    const recipe = recipeOf({ drawn: drawn({ personality: { ocean: { O: 41, C: 42, E: 43, A: 44, N: 45 }, behaviour: drawn().personality.behaviour, salient: [] } }) });
    show(recipe);
    fireEvent.change(screen.getByLabelText("Personality"), { target: { value: "custom" } });
    expect(recipe.pin).toHaveBeenCalledWith("personality", { kind: "ocean", ocean: { O: 41, C: 42, E: 43, A: 44, N: 45 } });
    cleanup();
    const pinned = recipeOf({ request: { seed: 7, personality: { kind: "ocean", ocean: { O: 41, C: 42, E: 43, A: 44, N: 45 } } } });
    show(pinned);
    fireEvent.change(screen.getByRole("slider", { name: "Neuroticism" }), { target: { value: "70" } });
    expect(pinned.pin).toHaveBeenCalledWith("personality", { kind: "ocean", ocean: { O: 41, C: 42, E: 43, A: 44, N: 70 } });
    expect(screen.getAllByRole("slider")).toHaveLength(5);
  });

  it("keeping a person drops the personality pin and locks the personality slot", () => {
    const recipe = recipeOf();
    show(recipe);
    fireEvent.change(screen.getByLabelText("Person"), { target: { value: "keep:angina-stable-001|P-frank" } });
    expect(recipe.pin).toHaveBeenCalledWith("person", { kind: "keep", caseId: "angina-stable-001", personaId: "P-frank" });
    expect(recipe.unpin).toHaveBeenCalledWith("personality");
    cleanup();
    show(recipeOf({ request: { seed: 7, person: { kind: "keep", caseId: "angina-stable-001", personaId: "P-frank" } } }));
    expect((screen.getByLabelText("Personality") as HTMLSelectElement).disabled).toBe(true);
  });

  it("person filter and row inputs pin the person", () => {
    const recipe = recipeOf();
    show(recipe);
    fireEvent.change(screen.getByLabelText("Person"), { target: { value: "filter" } });
    expect(recipe.pin).toHaveBeenCalledWith("person", { kind: "filter" });
    cleanup();
    const withFilter = recipeOf({ request: { seed: 7, person: { kind: "filter" } } });
    show(withFilter);
    fireEvent.change(screen.getByLabelText("Sex"), { target: { value: "female" } });
    expect(withFilter.pin).toHaveBeenCalledWith("person", { kind: "filter", sex: "female" });
  });

  it("seed field, Draw again and the copyable recipe code", () => {
    const recipe = recipeOf({ drawn: drawn({ recipe: { ...drawn().recipe, code: "v1:angina-stable:7:r0:drawn" } }) });
    show(recipe);
    fireEvent.change(screen.getByLabelText("Seed"), { target: { value: "42" } });
    expect(recipe.setSeed).toHaveBeenCalledWith(42);
    fireEvent.click(screen.getByRole("button", { name: "Draw again" }));
    expect(recipe.redraw).toHaveBeenCalled();
    expect(screen.getByText("v1:angina-stable:7:r0:drawn")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy recipe" })).toBeTruthy();
  });
});
