// @vitest-environment jsdom-web
/** PatientView (src/components/PatientView.tsx): the only component that renders the patient. */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PatientView } from "../src/components/PatientView.js";

afterEach(cleanup);

describe("PatientView", () => {
  it("renders the face without an avatar track", () => {
    const { container } = render(<PatientView emotion={null} speaking={false} />);
    expect(container.querySelector("svg")).toBeTruthy();
  });

  it("shows the neutral face when there is no emotion yet", () => {
    const { container } = render(<PatientView emotion={null} speaking={false} />);
    expect(container.querySelector("[data-emotion]")?.getAttribute("data-emotion")).toBe("neutral");
  });

  it("reflects the emotion label and speaking state", () => {
    const { container } = render(<PatientView emotion={{ label: "anxious", intensity: 0.4 }} speaking />);
    const root = container.querySelector("[data-emotion]");
    expect(root?.getAttribute("data-emotion")).toBe("anxious");
    expect(root?.getAttribute("data-speaking")).toBe("true");
  });

  it("gives each instance its own clip-path ids", () => {
    const { container } = render(
      <>
        <PatientView emotion={null} speaking={false} />
        <PatientView emotion={null} speaking={false} />
      </>,
    );
    const ids = [...container.querySelectorAll("clipPath")].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
