"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useTheme } from "next-themes";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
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

/**
 * Cinematic 3D hero (ported from reference/hero.html).
 * The stage is fixed to the viewport and the real page scroll drives the
 * brain -> "IN DATA we trust" transition (0.42 viewport). The section is sized
 * so the first content panel's top edge sits exactly at the bottom of the
 * screen at scroll 0: it starts sliding up over the hero the moment the brain
 * starts breaking apart. (Height = 100dvh + pull-up (navbar pt-3 + h-16 = 4.75rem;
 * md: pt-3 + 76px = 5.5rem) - the panel's top margin: my-16 = 4rem,
 * md:my-24 = 6rem, in app/(public)/page.tsx.) Once formed, the fixed
 * site watermark takes over the artwork in place (the stage hides) and settles
 * into the faint watermark over the next 0.4 viewport.
 */
export function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const { resolvedTheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const [loaderStart] = useState(() => performance.now());
  const [progress, setProgress] = useState(0.25);
  const [phase, setPhase] = useState<LoaderPhase>("loading");
  const [failed, setFailed] = useState(false);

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
      className="group/hero relative -mt-[4.75rem] h-[calc(100dvh+0.75rem)] md:-mt-[5.5rem] md:h-[calc(100dvh-0.5rem)] [--ink:#0B0D12] [--void:#F5F6F8] dark:[--ink:#FFFFFF] dark:[--void:#07080C]"
    >
      <div
        className={
          failed
            ? "sticky top-0 h-dvh w-full overflow-hidden bg-[var(--void)]"
            : // Fixed (not sticky) so it never scrolls away before the handoff; hidden after it.
              "fixed inset-x-0 top-0 h-dvh overflow-hidden bg-[var(--void)] group-data-[handoff=true]/hero:invisible"
        }
      >
        {failed ? (
          <div className="font-heading grid size-full place-items-center p-6 text-center text-[clamp(40px,8vw,96px)] leading-none font-bold text-[var(--ink)]">
            DATA SCIENCE CLUB
          </div>
        ) : (
          <HeroStage
            sectionRef={sectionRef}
            dark={resolvedTheme !== "light"}
            reduceMotion={reduceMotion}
            loaderStart={loaderStart}
            onProgress={setProgress}
            onStart={onStart}
            onFail={onFail}
          />
        )}
      </div>

      {phase !== "gone" && (
        <div
          role="status"
          aria-label="Loading Data Science Club"
          data-hero-loader
          className="fixed inset-0 z-40 grid place-items-center bg-[var(--void)] transition-opacity duration-[450ms] ease-in-out"
          style={{ opacity: phase === "fading" ? 0 : 1 }}
        >
          {/* Server-rendered, so the loader shows before any JS; theme picks the variant via CSS. */}
          {(["light", "dark"] as const).map((v) => (
            <Image
              key={v}
              src={v === "light" ? HERO_ASSETS.logo : HERO_ASSETS.logoDark}
              width={LOGO_SIZE.w}
              height={LOGO_SIZE.h}
              alt=""
              priority
              unoptimized
              className={`hero-breathe h-auto w-[min(84vw,calc(50vh*1952/788))] ${v === "light" ? "dark:hidden" : "hidden dark:block"}`}
            />
          ))}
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
