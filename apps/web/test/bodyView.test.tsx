// @vitest-environment jsdom-web
/** BodyView (src/components/BodyView.tsx): one marker and one callout per point; none without points. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BodyView, type BodyPoint } from "../src/components/BodyView.js";

afterEach(cleanup);

const POINTS: BodyPoint[] = [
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
});
