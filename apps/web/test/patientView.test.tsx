// @vitest-environment jsdom-web
/** PatientView (src/components/PatientView.tsx): the only component that renders the patient. */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PatientView } from "../src/components/PatientView.js";
import { NEUTRAL_FACE, faceParams, facePaths } from "../src/face/faceParams.js";

afterEach(cleanup);

describe("PatientView", () => {
  it("renders the face without an avatar track", () => {
    const { container } = render(<PatientView emotion={null} speaking={false} />);
    expect(container.querySelector("svg")).toBeTruthy();
  });

  it("#93: shows the avatar video instead of the face, attached once and detached on unmount", () => {
    const video = { attach: vi.fn(), detach: vi.fn() };
    const { container, unmount } = render(
      <PatientView emotion={{ label: "sad", intensity: 0.5 }} speaking avatarVideo={video} />,
    );
    const el = container.querySelector("video");
    expect(container.querySelector("svg")).toBeNull();
    expect(el?.className).toBe("patient-view__avatar");
    expect(el?.muted).toBe(true); // audio plays through RoomAudioRenderer
    expect(el?.style.transform).toBe(""); // never mirrored or rotated inline
    expect(video.attach).toHaveBeenCalledExactlyOnceWith(el);
    const root = container.querySelector("[data-avatar]");
    expect(root?.getAttribute("data-emotion")).toBe("sad");
    expect(root?.getAttribute("data-speaking")).toBe("true");
    unmount();
    expect(video.detach).toHaveBeenCalledExactlyOnceWith(el);
  });

  it("#93: falls back to the face when the avatar video goes away", () => {
    const video = { attach: vi.fn(), detach: vi.fn() };
    const { container, rerender } = render(<PatientView emotion={null} speaking={false} avatarVideo={video} />);
    rerender(<PatientView emotion={null} speaking={false} />);
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("svg")).toBeTruthy();
    expect(video.detach).toHaveBeenCalledOnce();
  });

  it("shows the neutral face when there is no emotion yet", () => {
    const { container } = render(<PatientView emotion={null} speaking={false} />);
    expect(container.querySelector("[data-emotion]")?.getAttribute("data-emotion")).toBe("neutral");
  });

  it("reflects the emotion label and speaking state", () => {
    const { container } = render(<PatientView emotion={{ label: "concerned", intensity: 0.4 }} speaking />);
    const root = container.querySelector("[data-emotion]");
    expect(root?.getAttribute("data-emotion")).toBe("concerned");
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

  /**
   * Read the drawn expression.
   * @param container Rendered container.
   * @returns Brow and mouth path data and the lid transform.
   */
  function drawn(container: HTMLElement) {
    const browL = container.querySelector(".face__brow--l")?.getAttribute("d");
    const browR = container.querySelector(".face__brow--r")?.getAttribute("d");
    const mouth = container.querySelector(".face__mouth")?.getAttribute("d");
    const lids = [...container.querySelectorAll<SVGGElement>(".face__lid")].map((g) => g.style.transform);
    return { browL, browR, mouth, lids };
  }

  it("draws the neutral expression before the first emotion", () => {
    const { container } = render(<PatientView emotion={null} speaking={false} />);
    const want = facePaths(NEUTRAL_FACE);
    expect(drawn(container)).toEqual({
      browL: want.browL,
      browR: want.browR,
      mouth: want.mouth,
      lids: [`translateY(${want.lidOffset}px)`, `translateY(${want.lidOffset}px)`],
    });
  });

  it("draws calm at intensity 0 exactly like neutral", () => {
    const a = render(<PatientView emotion={null} speaking={false} />);
    const neutral = drawn(a.container);
    cleanup();
    const b = render(<PatientView emotion={{ label: "neutral", intensity: 0 }} speaking={false} />);
    expect(drawn(b.container)).toEqual(neutral);
  });

  it("draws the expression of faceParams for the emotion", () => {
    const { container } = render(<PatientView emotion={{ label: "sad", intensity: 1 }} speaking={false} />);
    const want = facePaths(faceParams("sad", 1));
    const got = drawn(container);
    expect(got.browL).toBe(want.browL);
    expect(got.browR).toBe(want.browR);
    expect(got.mouth).toBe(want.mouth);
    expect(got.mouth).not.toBe(facePaths(NEUTRAL_FACE).mouth);
  });

  it("updates the expression when the emotion changes", () => {
    const { container, rerender } = render(<PatientView emotion={null} speaking={false} />);
    const before = drawn(container);
    rerender(<PatientView emotion={{ label: "distressed", intensity: 0.8 }} speaking={false} />);
    const after = drawn(container);
    expect(after.mouth).toBe(facePaths(faceParams("distressed", 0.8)).mouth);
    expect(after.browL).not.toBe(before.browL);
    expect(after.lids).not.toEqual(before.lids);
  });

  it("flushes the cheeks only for the happy cues (#97)", () => {
    const opacity = (c: HTMLElement) =>
      [...c.querySelectorAll<SVGCircleElement>(".face__cheek")].map((e) => Number(e.style.opacity));
    const calm = render(<PatientView emotion={{ label: "neutral", intensity: 1 }} speaking={false} />);
    expect(opacity(calm.container)).toEqual([0, 0]);
    cleanup();
    const worried = render(<PatientView emotion={{ label: "concerned", intensity: 1 }} speaking={false} />);
    expect(opacity(worried.container)).toEqual([0, 0]);
    cleanup();
    const laughing = render(<PatientView emotion={{ label: "laughter", intensity: 1 }} speaking={false} />);
    for (const o of opacity(laughing.container)) expect(o).toBeGreaterThan(0);
  });

  it("covers the lid seam with a skin-coloured rim on top of each eye (UI loop S1.6 cycle 1)", () => {
    const { container } = render(<PatientView emotion={{ label: "distressed", intensity: 1 }} speaking={false} />);
    const rims = container.querySelectorAll(".face__eye-rim");
    expect(rims).toHaveLength(2);
    for (const rim of rims) {
      const eye = rim.previousElementSibling;
      expect(eye?.getAttribute("clip-path")).toMatch(/^url\(#/);
    }
  });

  it("uses a per-instance blush gradient", () => {
    const { container } = render(
      <>
        <PatientView emotion={null} speaking={false} />
        <PatientView emotion={null} speaking={false} />
      </>,
    );
    const ids = [...container.querySelectorAll("radialGradient")].map((g) => g.id);
    expect(new Set(ids).size).toBe(2);
    const fill = container.querySelector(".face__cheek")?.getAttribute("fill");
    expect(fill).toBe(`url(#${ids[0]})`);
  });

  it("animates the mouth only while speaking", () => {
    const { container, rerender } = render(<PatientView emotion={null} speaking={false} />);
    expect(container.querySelector("svg.face")?.classList.contains("is-speaking")).toBe(false);
    rerender(<PatientView emotion={null} speaking />);
    expect(container.querySelector("svg.face")?.classList.contains("is-speaking")).toBe(true);
    const talk = container.querySelector(".face__talk");
    expect(Number(talk?.getAttribute("cy"))).toBe(facePaths(NEUTRAL_FACE).talk.cy);
  });

  it("shows no case data, only the label and the drawing", () => {
    const { container } = render(<PatientView emotion={{ label: "neutral", intensity: 0.7 }} speaking={false} />);
    expect(container.textContent).toBe("");
    expect(container.innerHTML).not.toMatch(/F-[a-z]/);
  });

  it("shows the persona portrait without an avatar, and the face when the image fails or the persona is unknown", () => {
    const { container, rerender } = render(<PatientView emotion={null} speaking personaId="P-worrier" personaName="Linda" />);
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toMatch(/personas\/P-worrier\.webp$/);
    expect(img?.getAttribute("alt")).toBe("Linda");
    expect(container.querySelector("[data-avatar]")?.getAttribute("data-speaking")).toBe("true");
    expect(container.querySelector("svg")).toBeNull();
    fireEvent.error(img!);
    expect(container.querySelector("svg")).toBeTruthy();
    rerender(<PatientView emotion={null} speaking={false} personaId="P-generated" personaName="X" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).toBeTruthy();
  });
});
