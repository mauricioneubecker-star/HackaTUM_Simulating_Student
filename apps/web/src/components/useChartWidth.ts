/**
 * Width of a scroll container, so a chart can widen its turn columns to fill it (and scroll when it has more turns
 * than fit at the minimum column width). Tutor charts only.
 */
import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Track the content width of an element.
 * @returns The ref to attach and the current width in px (0 until measured, e.g. without ResizeObserver).
 */
export function useChartWidth(): { ref: RefObject<HTMLDivElement | null>; width: number } {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}
