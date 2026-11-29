// @vitest-environment jsdom-web
/** OceanRadar (#219): pure SVG pentagon with the 50 ring and an aria-label that lists the five scores. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OceanRadar, radarPoint } from "../src/components/OceanRadar.js";

afterEach(cleanup);

const OCEAN = { O: 62, C: 48, E: 30, A: 75, N: 20 };

describe("OceanRadar", () => {
  it("is an image whose label lists the five scores", () => {
    render(<OceanRadar ocean={OCEAN} />);
    const label = screen.getByRole("img").getAttribute("aria-label")!;
    for (const part of ["Openness 62", "Conscientiousness 48", "Extraversion 30", "Agreeableness 75", "Neuroticism 20"]) expect(label).toContain(part);
  });

  it("draws the 50 ring and one polygon per profile; compare adds a second outline and its scores to the label", () => {
    const { container, rerender } = render(<OceanRadar ocean={OCEAN} />);
    expect(screen.getByTestId("ocean-radar-50")).toBeTruthy();
    expect(container.querySelectorAll(".ocean-radar__shape")).toHaveLength(1);
    expect(container.querySelectorAll(".ocean-radar__compare")).toHaveLength(0);
    rerender(<OceanRadar ocean={OCEAN} compare={{ O: 50, C: 50, E: 50, A: 50, N: 50 }} />);
    expect(container.querySelectorAll(".ocean-radar__compare")).toHaveLength(1);
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("Compared with");
  });

  it("maps scores to the radius: 50 is half way, 20 the centre, scores are clamped to 20..80", () => {
    expect(radarPoint(0, 80, 100, 100)).toBe("100.0,0.0");
    expect(radarPoint(0, 50, 100, 100)).toBe("100.0,50.0");
    expect(radarPoint(0, 20, 100, 100)).toBe("100.0,100.0");
    expect(radarPoint(0, 200, 100, 100)).toBe(radarPoint(0, 80, 100, 100));
    expect(radarPoint(0, -5, 100, 100)).toBe(radarPoint(0, 20, 100, 100));
  });

  it("labels every axis with its letter and score, with the full trait name as title text", () => {
    const { container } = render(<OceanRadar ocean={OCEAN} />);
    const texts = [...container.querySelectorAll("text")].map((t) => t.textContent);
    expect(texts).toEqual(["Openness: 62O 62", "Conscientiousness: 48C 48", "Extraversion: 30E 30", "Agreeableness: 75A 75", "Neuroticism: 20N 20"]);
    expect(container.querySelector("text title")?.textContent).toBe("Openness: 62");
  });

  it("honours size", () => {
    const { container } = render(<OceanRadar ocean={OCEAN} size={240} />);
    expect(container.querySelector("svg")!.getAttribute("width")).toBe("240");
  });
});
