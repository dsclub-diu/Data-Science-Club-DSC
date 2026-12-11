"use client";

import { useEffect, useRef, useState } from "react";
import { resetWatermark, setWatermark } from "@/lib/watermark";
import { createHeroEngine, type HeroEngine, type HeroUiState } from "./engine";

export type HeroStageProps = {
  /** The tall hero <section>; its scroll position drives the story. */
  sectionRef: React.RefObject<HTMLElement | null>;
  dark: boolean;
  reduceMotion: boolean;
  loaderStart: number;
  onProgress: (p: number) => void;
  onStart: () => void;
  onFail: () => void;
};

const CANVAS_LABEL =
  "Particles assemble into the Data Science Club logo, then form the colourful mosaic brain from the club mural";

/** A brand-new canvas per engine: a canvas whose context was disposed can't be reused. */
function freshCanvas() {
  const c = document.createElement("canvas");
  c.className = "absolute inset-0 block size-full";
  c.setAttribute("role", "img");
  c.setAttribute("aria-label", CANVAS_LABEL);
  return c;
}

/** True if this browser can create a WebGL context at all (probe on a throwaway canvas). */
function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") ?? c.getContext("webgl")) as WebGLRenderingContext | null;
    gl?.getExtension("WEBGL_lose_context")?.loseContext(); // release the probe's context right away
    return !!gl;
  } catch {
    return false;
  }
}

const control =
  "font-heading min-h-11 cursor-pointer rounded-full text-sm font-medium text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[var(--ink)]";

/** WebGL stage + its controls. Loaded with next/dynamic (ssr: false). */
export default function HeroStage({
  sectionRef,
  dark,
  reduceMotion,
  loaderStart,
  onProgress,
  onStart,
  onFail,
}: HeroStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<HeroEngine | null>(null);
  const [ui, setUi] = useState<HeroUiState>({ ready: false, hint: false });

  // Latest callbacks/theme without re-creating the engine.
  const cb = useRef({ onProgress, onStart, onFail });
  cb.current = { onProgress, onStart, onFail };
  const darkRef = useRef(dark);
  darkRef.current = dark;

  useEffect(() => {
    const container = containerRef.current,
      section = sectionRef.current;
    if (!container || !section) return;

    // Guard against double init: tear down anything a previous run left behind.
    engineRef.current?.dispose();
    engineRef.current = null;
    container.replaceChildren();

    // Phones and low-end devices (≤4 cores or ≤4 GB RAM) get the lighter settings:
    // lower pixel ratio, fewer particles, softer bloom.
    const nav = navigator as Navigator & { deviceMemory?: number };
    const lowEnd = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
    const mobile = Math.min(innerWidth, innerHeight) < 700 || /Mobi|Android/i.test(navigator.userAgent) || lowEnd;
    let active = true;
    const canvases: HTMLCanvasElement[] = []; // every canvas this run created
    const removeCanvases = () => canvases.forEach((c) => c.remove());

    const start = (): HeroEngine => {
      const canvas = freshCanvas();
      canvases.push(canvas);
      container.appendChild(canvas);
      return createHeroEngine({
        canvas,
        scrollRoot: section,
        dark: darkRef.current,
        reduceMotion,
        mobile,
        loaderStart,
        onProgress: (p) => active && cb.current.onProgress(p),
        onStart: () => active && cb.current.onStart(),
        onUi: (s) => active && setUi(s),
        // Direct DOM writes (every frame while scrolling), no React state.
        onHandoff: ({ handedOff, t, sizeT }) => {
          if (!active) return;
          section.dataset.handoff = String(handedOff);
          setWatermark({ on: handedOff, t, sizeT });
        },
        onError: (err) => {
          if (!active) return;
          console.error("[hero]", err);
          resetWatermark();
          cb.current.onFail();
        },
      });
    };

    let engine: HeroEngine | null = null;
    try {
      engine = start();
    } catch (err) {
      removeCanvases();
      if (!webglAvailable()) {
        resetWatermark();
        console.warn("[hero] WebGL unavailable; showing fallback", err);
        cb.current.onFail();
        return;
      }
      // WebGL works in this browser, so this was a one-off: retry once on another fresh canvas.
      console.error("[hero] renderer init failed; retrying", err);
      try {
        engine = start();
      } catch (err2) {
        removeCanvases();
        resetWatermark();
        console.error("[hero] renderer init failed again", err2);
        cb.current.onFail();
        return;
      }
    }

    engineRef.current = engine;
    return () => {
      active = false;
      engine?.dispose();
      if (engineRef.current === engine) engineRef.current = null;
      removeCanvases();
      delete section.dataset.handoff;
      resetWatermark(); // other pages get the default resting watermark
    };
  }, [sectionRef, reduceMotion, loaderStart]);

  useEffect(() => {
    engineRef.current?.setTheme(dark);
  }, [dark]);

  const scrollToEnd = () => {
    const section = sectionRef.current,
      engine = engineRef.current;
    if (!section || !engine) return;
    const top = section.getBoundingClientRect().top + scrollY + engine.endScrollOffset();
    scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
  };

  const replay = () => {
    const section = sectionRef.current;
    if (section) scrollTo({ top: section.getBoundingClientRect().top + scrollY });
    engineRef.current?.replay();
  };

  return (
    <>
      {/* The engine appends its own fresh <canvas> here on every mount. */}
      <div ref={containerRef} className="absolute inset-0" />
      <button
        type="button"
        onClick={scrollToEnd}
        tabIndex={ui.hint ? 0 : -1}
        aria-hidden={!ui.hint}
        aria-label="Welcome to Data Science Club"
        // Fades in once with the intro (time); after that its opacity is the
        // scroll-driven --hero-hint set by the engine, so it reverses exactly.
        className={`${control} absolute bottom-[26px] left-1/2 z-[3] -translate-x-1/2 border-0 bg-transparent transition-opacity duration-800 max-[600px]:hidden ${ui.ready ? "opacity-100" : "opacity-0"} ${ui.hint ? "" : "pointer-events-none"}`}
      >
        <span className="font-heading block text-lg font-bold tracking-tight opacity-[var(--hero-hint,1)] md:text-xl">
          Welcome to Data Science Club
        </span>
      </button>
      <div
        className={`absolute bottom-[22px] left-[max(4vw,16px)] z-[3] flex flex-wrap gap-2.5 transition-opacity duration-800 ${ui.ready ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <button
          type="button"
          onClick={replay}
          tabIndex={ui.ready ? 0 : -1}
          className={`${control} border border-[color-mix(in_srgb,var(--ink)_40%,transparent)] bg-[color-mix(in_srgb,var(--void)_60%,transparent)] px-[18px] py-2.5`}
        >
          Replay intro
        </button>
      </div>
    </>
  );
}
