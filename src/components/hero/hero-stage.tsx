"use client";

import { useEffect, useRef, useState } from "react";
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
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<HeroEngine | null>(null);
  const [ui, setUi] = useState<HeroUiState>({ ready: false, hint: false });

  // Latest callbacks/theme without re-creating the engine.
  const cb = useRef({ onProgress, onStart, onFail });
  cb.current = { onProgress, onStart, onFail };
  const darkRef = useRef(dark);
  darkRef.current = dark;

  useEffect(() => {
    const canvas = canvasRef.current,
      section = sectionRef.current;
    if (!canvas || !section) return;
    const mobile = Math.min(innerWidth, innerHeight) < 700 || /Mobi|Android/i.test(navigator.userAgent);
    let engine: HeroEngine;
    try {
      engine = createHeroEngine({
        canvas,
        scrollRoot: section,
        dark: darkRef.current,
        reduceMotion,
        mobile,
        loaderStart,
        onProgress: (p) => cb.current.onProgress(p),
        onStart: () => cb.current.onStart(),
        onUi: setUi,
        onError: (err) => {
          console.error("[hero]", err);
          cb.current.onFail();
        },
      });
    } catch (err) {
      console.error("[hero] WebGL unavailable", err);
      cb.current.onFail();
      return;
    }
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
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
      <canvas
        ref={canvasRef}
        className="absolute inset-0 block size-full"
        aria-label="Particles assemble into the Data Science Club logo, then form the colourful mosaic brain from the club mural"
      />
      <button
        type="button"
        onClick={scrollToEnd}
        tabIndex={ui.hint ? 0 : -1}
        aria-hidden={!ui.hint}
        className={`${control} absolute bottom-[26px] left-1/2 z-[3] flex -translate-x-1/2 flex-col items-center gap-2 border-0 bg-transparent transition-opacity duration-800 max-[600px]:hidden ${ui.hint ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        Scroll to open the mind
        <i className="hero-drop block h-[34px] w-px bg-gradient-to-b from-[var(--ink)] to-transparent" />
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
