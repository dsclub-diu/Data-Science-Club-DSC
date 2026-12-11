import { MobileNav, NavLinks } from "@/components/nav-links";
import { NavAccount } from "@/components/session-ui";
import { SiteLogo } from "@/components/site-logo";
import { ThemeToggle } from "@/components/theme-toggle";

const LINKS = [
  { href: "/committee", label: "Committee" },
  { href: "/events", label: "Events" },
  { href: "/gallery", label: "Gallery" },
];

/**
 * Same navbar for everyone, rendered without cookies so public pages stay
 * static. The session-dependent parts (Join Us ↔ Dashboard, avatar menu or
 * Sign in, dashboard links in the phone drawer) are client islands reading
 * useSessionView().
 */
export function Navbar() {
  return (
    // data-navbar: hidden (CSS in globals.css) while the home hero's loader is up.
    <header data-navbar className="sticky top-0 z-50 px-3 pt-3 transition-[opacity,visibility] duration-500 motion-reduce:transition-none">
      {/* Floating frosted pill (12px from the top and sides). md+: three columns so the links sit in the exact centre.
          Height 56px / md 60px: the home hero's pull-up (hero.tsx) depends on it. */}
      <nav aria-label="Main" className="nav-glass mx-auto flex h-14 max-w-6xl items-center gap-4 rounded-full py-2 pr-2 pl-5 md:grid md:h-[60px] md:grid-cols-[1fr_auto_1fr] md:pr-3 md:pl-7">
        <SiteLogo className="justify-self-start" />
        <NavLinks links={LINKS} />
        <div className="ml-auto flex items-center gap-2 md:justify-self-end md:gap-3">
          <ThemeToggle className="hidden md:inline-flex" />
          <NavAccount />
          <MobileNav links={LINKS} />
        </div>
      </nav>
    </header>
  );
}
