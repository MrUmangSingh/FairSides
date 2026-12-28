"use client";

import dynamic from "next/dynamic";
import { useState, useSyncExternalStore } from "react";
import type { Drill } from "@/lib/domain/drills";
import { PageLoader } from "./page-loader";

const DrillScene = dynamic(() => import("./drill-scene"), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 grid place-items-center">
      <PageLoader label="" compact />
    </div>
  ),
});

const REDUCED = "(prefers-reduced-motion: reduce)";
const useReducedMotion = () =>
  useSyncExternalStore(
    (l) => {
      const q = window.matchMedia(REDUCED);
      q.addEventListener("change", l);
      return () => q.removeEventListener("change", l);
    },
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );

const SPEEDS = [
  ["Pause", 0],
  ["Slow", 0.45],
  ["Full speed", 1],
] as const;

/** The drill being played on the pitch. With no demo to play, its steps are shown there instead. */
export function DrillStage({ drill, webgl, children }: { drill: Drill; webgl: boolean; children?: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [picked, setPicked] = useState<number | null>(null);
  const speed = picked ?? (reduced ? 0 : 1);
  const scene = (webgl && drill.scene) || null;
  const partner = scene?.actors.some((a) => a.kind === "mate");

  return (
    <div className="stage drill-stage" data-flat={!webgl}>
      {webgl ? (
        <DrillScene
          id={drill.id}
          scene={scene}
          speed={speed}
          label={scene ? `3D demo of ${drill.name}. The steps are written below.` : "An empty pitch under floodlights"}
          className="absolute inset-0"
        />
      ) : null}
      {scene ? null : (
        <ol className="drill-stage-steps">
          {drill.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      )}
      <div className="drill-stage-bar">
        <div className="min-w-0">
          <h2 className="text-[clamp(1.5rem,3.2vw,2.5rem)]">{drill.name}</h2>
          {partner ? (
            <p className="mt-2 flex gap-4 text-xs text-chalk-dim">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-full bg-chalk ring-2 ring-glow" /> You
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-full bg-[#5cb4ff]" /> The other player
              </span>
            </p>
          ) : null}
        </div>
        {scene ? (
          <div className="seg shrink-0" role="group" aria-label="Demo speed">
            {SPEEDS.map(([name, value]) => (
              <button key={name} type="button" aria-pressed={speed === value} onClick={() => setPicked(value)}>
                {name}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {children}
    </div>
  );
}
