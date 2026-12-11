"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Thin green→blue bar at the very top while a page switch is in flight. It starts
 * on the click itself (same-origin link to another URL, no modifier keys/new tab),
 * so there is visible feedback within a frame, and finishes when the URL changes.
 * Must sit inside <Suspense> (useSearchParams).
 */
export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams().toString();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const timers = useRef<number[]>([]);

  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page / hash only
      clear();
      setState("loading");
      timers.current.push(window.setTimeout(() => setState("idle"), 15_000)); // never stick
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // URL changed: the new page is committed (its loading.tsx or content shows).
  useEffect(() => {
    setState((s) => {
      if (s !== "loading") return s;
      clear();
      timers.current.push(window.setTimeout(() => setState("idle"), 250));
      return "done";
    });
  }, [path, search]);

  return (
    <div
      aria-hidden
      data-nav-progress
      data-active={state === "loading"}
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5"
    >
      <div
        className={
          "h-full origin-left bg-[linear-gradient(90deg,var(--brand-green),var(--brand-blue))] shadow-[0_0_8px_var(--brand-blue)] " +
          (state === "idle"
            ? "scale-x-0 opacity-0 transition-none"
            : state === "loading"
              ? "scale-x-[0.85] opacity-100 transition-transform duration-[2500ms] ease-out motion-reduce:transition-none"
              : "scale-x-100 opacity-0 transition-[transform,opacity] duration-200 ease-out")
        }
      />
    </div>
  );
}
