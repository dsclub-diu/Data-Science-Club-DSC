"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { signOutForInactivity } from "@/app/auth/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LAST_ACTIVE_COOKIE, SESSION_CHANNEL, WARN_SECONDS, idleMinutesFor } from "@/lib/session-policy";

const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "scroll", "wheel", "touchstart", "pointerdown"] as const;
/** Write the shared cookie at most this often while active. */
const WRITE_EVERY_MS = 10_000;

const readLastActive = () => {
  const m = document.cookie.match(new RegExp(`(?:^|; )${LAST_ACTIVE_COOKIE}=(\\d+)`));
  return m ? Number(m[1]) : null;
};
const writeLastActive = (at: number) => {
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${LAST_ACTIVE_COOKIE}=${at}; path=/; max-age=${8 * 86_400}; samesite=lax${secure}`;
};

type Msg = { type: "active"; at: number } | { type: "signed-out" };

/**
 * Signs the user out after the idle limit (all tabs count as one: activity is
 * shared through a cookie, which middleware also checks, and a
 * BroadcastChannel). Warns WARN_SECONDS before, with "Stay signed in".
 */
export function IdleGuard({ timeoutMinutes }: { timeoutMinutes: number }) {
  const pathname = usePathname();
  const limitMs = idleMinutesFor(pathname, timeoutMinutes) * 60_000;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [leaving, startLeaving] = useTransition();
  const channel = useRef<BroadcastChannel | null>(null);
  const lastWrite = useRef(0);
  const warning = secondsLeft !== null;
  const warningRef = useRef(false);
  warningRef.current = warning;
  const done = useRef(false);
  const check = useRef<() => void>(() => {});

  const touch = useCallback((force = false) => {
    const now = Date.now();
    if (!force && now - lastWrite.current < WRITE_EVERY_MS) return;
    lastWrite.current = now;
    writeLastActive(now);
    channel.current?.postMessage({ type: "active", at: now } satisfies Msg);
  }, []);

  const expire = useCallback(() => {
    if (done.current) return;
    done.current = true;
    startLeaving(async () => {
      const to = await signOutForInactivity("idle").catch(() => "/?signed_out=idle");
      // Tell other tabs only now: if they reloaded before the sign-out finished, they'd still be signed in.
      channel.current?.postMessage({ type: "signed-out" } satisfies Msg);
      window.location.replace(to); // full load, so the page is rendered without the old session
    });
  }, []);

  useEffect(() => {
    channel.current = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(SESSION_CHANNEL) : null;
    channel.current?.addEventListener("message", (e: MessageEvent<Msg>) => {
      if (e.data?.type === "signed-out" && !done.current) {
        done.current = true;
        window.location.assign("/?signed_out=idle");
      } else if (e.data?.type === "active") {
        check.current(); // another tab was used: close our warning now, not on the next (throttled) tick
      }
    });
    const onVisible = () => { if (document.visibilityState === "visible") check.current(); };
    document.addEventListener("visibilitychange", onVisible);
    // Coming back to a tab after the limit (e.g. a laptop that slept): sign out at once.
    const last = readLastActive();
    if (last === null) touch(true);
    const onActivity = () => { if (!warningRef.current) touch(); };
    for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onActivity, { passive: true, capture: true });
    return () => {
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onActivity, { capture: true });
      document.removeEventListener("visibilitychange", onVisible);
      channel.current?.close();
      channel.current = null;
    };
  }, [touch]);

  useEffect(() => {
    const tick = () => {
      if (done.current) return;
      const last = readLastActive() ?? Date.now();
      const left = Math.ceil((last + limitMs - Date.now()) / 1000);
      if (left <= 0) { setSecondsLeft(0); expire(); }
      else setSecondsLeft(left <= WARN_SECONDS ? left : null);
    };
    check.current = tick;
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [limitMs, expire]);

  return (
    <Dialog open={warning} onOpenChange={(open) => { if (!open && !done.current) { touch(true); setSecondsLeft(null); } }}>
      <DialogContent data-testid="idle-warning" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Still there?</DialogTitle>
          <DialogDescription aria-live="polite">
            You&apos;ll be signed out in {secondsLeft ?? 0} {secondsLeft === 1 ? "second" : "seconds"} because you haven&apos;t been active.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={leaving} onClick={expire}>Sign out now</Button>
          <Button disabled={leaving} onClick={() => { touch(true); setSecondsLeft(null); }}>Stay signed in</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
