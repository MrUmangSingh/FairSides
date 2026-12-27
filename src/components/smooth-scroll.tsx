"use client";

import Lenis from "lenis";
import { useEffect } from "react";

let current: Lenis | null = null;

/**
 * Brings an element to the middle of the screen, unless it's comfortably in view already.
 * Goes through Lenis when it's running: a browser jump would be undone while a wheel scroll
 * is still settling.
 */
export function bringIntoView(el: HTMLElement) {
  const { top, bottom, height } = el.getBoundingClientRect();
  // Clear of the sticky header and the field's label above, and its message below.
  if (top > 120 && bottom < window.innerHeight - 64) return;
  if (current) current.scrollTo(el, { offset: (height - window.innerHeight) / 2 });
  else el.scrollIntoView({ block: "center" });
}

/** Eased wheel scrolling for the whole site. Skipped when the visitor asks for less motion. */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.11 });
    current = lenis;
    return () => {
      current = null;
      lenis.destroy();
    };
  }, []);
  return null;
}
