"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { SIGNED_OUT, type SessionView } from "@/lib/session-view";

/*
 * Client-side session store. Public pages are static (no cookies on the
 * server), so the navbar and buttons read the session here:
 * - no Supabase auth cookie → signed out at once, no request;
 * - dashboard/admin layouts hand over the server's view (SessionHydrator);
 * - otherwise one GET /api/session per full page load.
 * null = not known yet (the navbar keeps a placeholder instead of flashing "Sign in").
 */
let view: SessionView | null = null;
let fetched = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setSessionView(v: SessionView) {
  if (JSON.stringify(v) === JSON.stringify(view)) return;
  view = v;
  emit();
}

const hasAuthCookie = () => /(?:^|;\s*)sb-[^=]+-auth-token/.test(document.cookie);

function load() {
  if (fetched) return;
  fetched = true;
  if (view !== null) return; // a layout already handed it over
  if (!hasAuthCookie()) { setSessionView(SIGNED_OUT); return; }
  fetch("/api/session", { cache: "no-store", credentials: "same-origin" })
    .then((r) => (r.ok ? (r.json() as Promise<SessionView>) : SIGNED_OUT))
    .then(setSessionView)
    .catch(() => { if (view === null) setSessionView(SIGNED_OUT); });
}

function subscribe(l: () => void) {
  listeners.add(l);
  load();
  return () => listeners.delete(l);
}

export function useSessionView(): SessionView | null {
  return useSyncExternalStore(subscribe, () => view, () => null);
}

/** Dashboard/admin layouts already know the session: hand it over before paint. */
export function SessionHydrator({ value }: { value: SessionView }) {
  useLayoutEffect(() => { setSessionView(value); }, [value]);
  return null;
}

/** The Approvals page was opened: drop this tab's badge now (the server cleared it for everyone). */
export function clearApprovalsBadge() {
  if (view?.signedIn && view.approvals) setSessionView({ ...view, approvals: 0 });
}

/** New applications for the badge: 0 without members.approve, and 0 while on the Approvals page itself. */
export function useApprovalsBadge(): number {
  const v = useSessionView();
  const path = usePathname();
  if (!v?.signedIn || !v.approvals || path === "/dashboard/approvals") return 0;
  return v.approvals;
}
