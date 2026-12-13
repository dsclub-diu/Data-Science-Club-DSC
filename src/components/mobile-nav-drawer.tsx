"use client";

import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { signOut } from "@/app/auth/actions";
import { CountBadge } from "@/components/count-badge";
import { DRAWER_ID, isActive, useLinks, type NavLink } from "@/components/nav-links";
import { PrefetchLink } from "@/components/prefetch-link";
import { useSessionView } from "@/components/session-provider";
import { SideNavList } from "@/components/side-nav";
import { SignInButton } from "@/components/sign-in-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** The phone menu panel (loaded lazily by MobileNav in nav-links.tsx). */
export function MobileNavDrawer({ links: base, open, onOpenChange }: { links: NavLink[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  const path = usePathname();
  const links = useLinks(base);
  const view = useSessionView();
  const inApp = path.startsWith("/dashboard") || path.startsWith("/admin");
  const sideNav = inApp && view?.signedIn ? view.sideNav : [];
  const close = () => onOpenChange(false);
  const tap = "flex min-h-12 items-center rounded-xl px-4 text-lg transition-colors";
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent id={DRAWER_ID} side="top" data-testid="mobile-menu"
        className="nav-glass max-h-[100dvh] gap-0 overflow-y-auto rounded-b-3xl border-x-0 border-t-0 p-3 pt-4 duration-200 md:hidden">
        <SheetHeader className="p-0 px-4 pb-2">
          <SheetTitle className="font-heading">Menu</SheetTitle>
          <SheetDescription className="sr-only">Site pages{sideNav.length ? " and dashboard pages" : ""}</SheetDescription>
        </SheetHeader>
        <nav aria-label="Site">
          <ul className="space-y-1">
            {links.map((l) => {
              const on = isActive(path, l.href) && !(inApp && l.href === "/dashboard" && sideNav.length > 0);
              return (
                <li key={l.href}>
                  <PrefetchLink href={l.href} onClick={close} aria-current={on ? "page" : undefined}
                    className={cn(tap, on ? "bg-brand-green/12 font-semibold text-brand-green-ink" : "hover:bg-foreground/[0.05]")}>
                    {l.label}
                    {!!l.badge && <CountBadge n={l.badge} label="new applications to review" className="ml-2" />}
                  </PrefetchLink>
                </li>
              );
            })}
          </ul>
        </nav>
        {sideNav.length > 0 && (
          <nav aria-label="Dashboard" className="mt-3 border-t border-border/60 pt-3">
            <SideNavList groups={sideNav} onNavigate={close} large />
          </nav>
        )}
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-border/60 px-1 pt-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><ThemeToggle /> Theme</div>
          {view?.signedIn ? (
            <Button variant="outline" className="glass min-h-12" onClick={async () => {
              const to = await signOut().catch(() => "/");
              window.location.assign(to);
            }}>
              <LogOut aria-hidden /> Sign out
            </Button>
          ) : view ? (
            <SignInButton className="min-h-12" />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
