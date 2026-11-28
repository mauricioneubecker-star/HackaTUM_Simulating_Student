// @vitest-environment jsdom-web
/** BodyView (src/components/BodyView.tsx): one marker and one callout per point; none without points. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BodyView, markersFromPoints, type BodyMarker } from "../src/components/BodyView.js";

afterEach(cleanup);

const POINTS: BodyMarker[] = [
  { id: "p1", region: "chest", label: "Chest", items: ["Tightness", "Comes on with exertion"] },
  { id: "p2", region: "left_arm", label: "Left arm", items: ["Heaviness"] },
];

describe("BodyView", () => {
  it("renders one marker and one callout per point", () => {
    const { container } = render(<BodyView points={POINTS} />);
    expect(container.querySelectorAll("[data-point-marker]")).toHaveLength(2);
    const callouts = screen.getAllByRole("note");
    expect(callouts).toHaveLength(2);
    expect(callouts[0]!.textContent).toContain("Chest");
    expect(callouts[0]!.textContent).toContain("Tightness");
    expect(callouts[0]!.textContent).toContain("Comes on with exertion");
    expect(callouts[1]!.textContent).toContain("Heaviness");
  });

  it("renders the figure without markers and with a hint when there are no points", () => {
    const { container } = render(<BodyView points={[]} />);
    expect(container.querySelector("svg")).toBeTruthy();
    expect(container.querySelectorAll("[data-point-marker]")).toHaveLength(0);
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(screen.getByText("Findings appear here during the interview.")).toBeTruthy();
  });

  it("markersFromPoints: one marker per region, titled with the region, the felt texts as items", () => {
    const markers = markersFromPoints([
      { region: "chest", felt: ["Like a tight band", "Only when I'm moving"] },
      { region: "left_arm", felt: ["Down into my left arm"] },
    ]);
    expect(markers).toEqual([
      { id: "chest", region: "chest", label: "Chest", items: ["Like a tight band", "Only when I'm moving"] },
      { id: "left_arm", region: "left_arm", label: "Left arm", items: ["Down into my left arm"] },
    ]);
    const { container } = render(<BodyView points={markers} />);
    expect(container.querySelector('[data-point-marker="chest"]')).toBeTruthy();
    expect(screen.getAllByRole("note")[1]!.textContent).toContain("Down into my left arm");
  });
});
