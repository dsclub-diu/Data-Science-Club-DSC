"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { PrefetchLink } from "@/components/prefetch-link";
import { CountBadge } from "@/components/count-badge";
import { useApprovalsBadge, useSessionView } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { ctaFor } from "@/lib/session-view";

export type NavLink = { href: string; label: string; badge?: number };

/** Active for the page itself and anything under it (/committee, /events/x, /dashboard/groups). */
export const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** The public links plus Join Us / Dashboard for the current session. */
export function useLinks(base: NavLink[]): NavLink[] {
  const view = useSessionView();
  const cta = ctaFor(view);
  const approvals = useApprovalsBadge();
  // "View application" is a button label; in the navbar it is just Dashboard (+ the Approvals badge for approvers).
  return [...base, cta.kind === "join" ? { href: "/join", label: "Join Us" } : { href: "/dashboard", label: "Dashboard", badge: approvals }];
}

/**
 * Hover: colour shifts to the brand blue and a green→blue underline grows in from the left.
 * Active: underline stays, text is bold brand ink, aria-current="page".
 * (Tailwind's hover: only applies on devices that can hover, so touch never sticks.)
 */
const link = [
  "relative rounded-md px-3.5 py-2 text-muted-foreground transition-colors duration-200",
  "outline-none focus-visible:ring-[3px] focus-visible:ring-brand-blue/50",
  "after:pointer-events-none after:absolute after:inset-x-3.5 after:-bottom-0.5 after:h-0.5 after:rounded-full",
  "after:bg-[linear-gradient(90deg,var(--brand-green),var(--brand-blue))] after:origin-left after:scale-x-0",
  "after:transition-transform after:duration-200 after:ease-out motion-reduce:after:transition-none",
  "hover:text-brand-blue hover:after:scale-x-100 focus-visible:after:scale-x-100",
  "aria-[current=page]:font-semibold aria-[current=page]:text-brand-green-ink aria-[current=page]:after:scale-x-100",
].join(" ");

/** Centered navbar links (md+). */
export function NavLinks({ links: base }: { links: NavLink[] }) {
  const path = usePathname();
  const links = useLinks(base);
  return (
    <ul className="hidden items-center gap-2 text-base md:flex lg:gap-4 lg:text-lg">
      {links.map((l) => (
        <li key={l.href}>
          <PrefetchLink href={l.href} aria-current={isActive(path, l.href) ? "page" : undefined} className={link}>
            {l.label}
            {!!l.badge && <CountBadge n={l.badge} label="new applications to review" className="absolute -top-1.5 -right-1.5" />}
          </PrefetchLink>
        </li>
      ))}
    </ul>
  );
}

export const DRAWER_ID = "mobile-nav-drawer";

// The drawer (Radix Dialog + side nav) loads on first intent (hover/touch/click on the button),
// so pages don't ship it up front.
const loadDrawer = () => import("@/components/mobile-nav-drawer");
const MobileNavDrawer = dynamic(() => loadDrawer().then((m) => m.MobileNavDrawer), { ssr: false });

/**
 * Phones (< md): hamburger next to the avatar. Opens a full-width frosted panel
 * sliding down from the top with every link (48px+ tap targets), the theme
 * toggle and Sign in / Sign out; on /dashboard and /admin it also holds the side
 * navbar. Radix Dialog gives Esc, outside tap, focus trap and body scroll lock;
 * link taps and route changes close it.
 */
export function MobileNav({ links }: { links: NavLink[] }) {
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState(false);
  const path = usePathname();
  const approvals = useApprovalsBadge();

  useEffect(() => { setOpen(false); }, [path]);
  // Rotating to a wide screen: the drawer has no trigger there, so close it.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = () => mq.matches && setOpen(false);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const warm = () => { if (!wanted) { setWanted(true); void loadDrawer(); } };
  return (
    <>
      <Button variant="ghost" size="icon" className="relative size-10 md:hidden" aria-label={`${open ? "Close" : "Open"} menu${approvals > 0 ? ` (${approvals} new applications)` : ""}`}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={DRAWER_ID} data-state={open ? "open" : "closed"}
        data-testid="mobile-menu-button" onPointerEnter={warm} onTouchStart={warm} onFocus={warm}
        onClick={() => { warm(); setOpen((o) => !o); }}>
        <Menu className="size-5" aria-hidden />
        {approvals > 0 && <span aria-hidden className="absolute top-1.5 right-1.5 size-2.5 rounded-full bg-red-600 ring-2 ring-background" data-testid="menu-badge-dot" />}
      </Button>
      {wanted && <MobileNavDrawer links={links} open={open} onOpenChange={setOpen} />}
    </>
  );
}
