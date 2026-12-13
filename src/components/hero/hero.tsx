"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { HERO_ASSETS, LOGO_SIZE } from "./assets";

// three.js only ever loads in the browser, in its own chunk.
const HeroStage = dynamic(() => import("./hero-stage"), { ssr: false });

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeReduce(cb: () => void) {
  const mq = matchMedia(REDUCE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const useReducedMotion = () =>
  useSyncExternalStore(subscribeReduce, () => matchMedia(REDUCE_QUERY).matches, () => false);

type LoaderPhase = "loading" | "fading" | "gone";
/** pending: server render / first paint (poster in the loader); 3d: WebGL stage; poster: static poster only. */
type Mode = "pending" | "3d" | "poster";

/** Phones, low-power devices, Save-Data and reduced motion get the static poster, never three.js. */
function posterOnly(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  return (
    matchMedia(REDUCE_QUERY).matches ||
    Math.min(innerWidth, innerHeight) < 700 ||
    /Mobi|Android/i.test(navigator.userAgent) ||
    (nav.hardwareConcurrency ?? 8) <= 4 ||
    !!nav.connection?.saveData
  );
}

/** The logo poster (light/dark by CSS), same size and centre as the 3D intro's first frame. */
function Poster({ breathe = false }: { breathe?: boolean }) {
  return (
    <>
      {(["light", "dark"] as const).map((v) => (
        <Image
          key={v}
          src={v === "light" ? HERO_ASSETS.logo : HERO_ASSETS.logoDark}
          width={LOGO_SIZE.w}
          height={LOGO_SIZE.h}
          alt=""
          priority
          sizes="84vw"
          className={`${breathe ? "hero-breathe " : ""}h-auto w-[min(84vw,calc(50vh*1952/788))] ${v === "light" ? "dark:hidden" : "hidden dark:block"}`}
        />
      ))}
    </>
  );
}

/**
 * Cinematic 3D hero (ported from reference/hero.html).
 * The stage is fixed to the viewport and the real page scroll drives the
 * brain -> "IN DATA we trust" transition (0.42 viewport). The section is sized
 * so the first content panel's top edge sits exactly at the bottom of the
 * screen at scroll 0: it starts sliding up over the hero the moment the brain
 * starts breaking apart. (Height = 100dvh + pull-up (navbar pt-3 + h-14 = 4.25rem;
 * md: pt-3 + 60px = 4.5rem) - the panel's top margin: my-16 = 4rem,
 * md:my-24 = 6rem, in app/(public)/page.tsx.) Once formed, the fixed
 * site watermark takes over the artwork in place (the stage hides) and settles
 * into the faint watermark over the next 0.4 viewport.
 *
 * Loading: the server renders the logo poster (in the loader). After hydration,
 * phones, low-power devices (≤4 cores, Save-Data) and reduced motion keep just the
 * poster (no three.js download); others mount the WebGL stage after the first paint
 * and the poster stays until it is ready (onStart).
 */
export function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const { resolvedTheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const [loaderStart] = useState(() => performance.now());
  const [progress, setProgress] = useState(0.25);
  const [phase, setPhase] = useState<LoaderPhase>("loading");
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<Mode>("pending");

  // Decide after hydration; mount three.js only after the first paint (two frames later).
  useEffect(() => {
    if (posterOnly()) {
      setMode("poster");
      setPhase("gone");
      return;
    }
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setMode("3d"));
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  const poster = failed || mode === "poster";

  const onStart = useCallback(() => {
    setPhase("fading");
    setTimeout(() => setPhase("gone"), 500);
  }, []);
  const onFail = useCallback(() => {
    setFailed(true);
    setPhase("gone");
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label="Data Science Club"
      // Pull up under the sticky navbar (pt-3 + its height) so the stage is full-bleed.
      className="group/hero relative -mt-[4.25rem] h-[calc(100dvh+0.25rem)] md:-mt-[4.5rem] md:h-[calc(100dvh-1.5rem)] [--ink:#0B0D12] [--void:#F5F6F8] dark:[--ink:#FFFFFF] dark:[--void:#07080C]"
    >
      <div
        className={
          poster
            ? "sticky top-0 grid h-dvh w-full place-items-center overflow-hidden bg-[var(--void)]"
            : // Fixed (not sticky) so it never scrolls away before the handoff; hidden after it.
              "fixed inset-x-0 top-0 h-dvh overflow-hidden bg-[var(--void)] group-data-[handoff=true]/hero:invisible"
        }
        data-hero-poster={poster || undefined}
      >
        {poster ? (
          <Poster />
        ) : mode === "3d" ? (
          <HeroStage
            sectionRef={sectionRef}
            dark={resolvedTheme !== "light"}
            reduceMotion={reduceMotion}
            loaderStart={loaderStart}
            onProgress={setProgress}
            onStart={onStart}
            onFail={onFail}
          />
        ) : null}
      </div>

      {phase !== "gone" && (
        <div
          role="status"
          aria-label="Loading Data Science Club"
          data-hero-loader
          className="fixed inset-0 z-40 grid place-items-center bg-[var(--void)] transition-opacity duration-[450ms] ease-in-out"
          style={{ opacity: phase === "fading" ? 0 : 1 }}
        >
          {/* Server-rendered, so the poster shows before any JS; theme picks the variant via CSS. */}
          <Poster breathe />
          <div className="fixed bottom-[16vh] left-1/2 h-0.5 w-[180px] -translate-x-1/2 overflow-hidden rounded-xs bg-[color-mix(in_srgb,var(--ink)_15%,transparent)]">
            <i
              className="block h-full bg-[var(--ink)] transition-[width] duration-400 ease-in-out"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
