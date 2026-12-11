"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LABELS: Record<string, string> = {
  "/ec/approvals": "Approvals",
  "/ec/announce": "Announcements",
  "/ec/email": "Email",
  "/ec/verify": "Verify",
  "/ec/resources": "Resources",
  "/admin/members": "Members",
  "/admin/positions": "Positions",
  "/admin/committee": "Committee",
  "/admin/content": "Content",
  "/admin/audit": "Audit log",
  "/admin/settings": "Settings",
};

/** Tabs for the pages of /ec or /admin this person can open (from visibleRoutes). */
export function SectionNav({ title, routes }: { title: string; routes: string[] }) {
  const path = usePathname();
  if (routes.length < 2) return null;
  return (
    <nav aria-label={title} className="mx-auto w-full max-w-6xl px-4 pt-6">
      <ul className="glass flex gap-1 overflow-x-auto rounded-xl p-1">
        <li className="hidden shrink-0 items-center px-3 font-heading text-xs font-semibold tracking-widest text-muted-foreground uppercase sm:flex">{title}</li>
        {routes.map((r) => {
          const active = path === r || path.startsWith(`${r}/`);
          return (
            <li key={r} className="shrink-0">
              <Link href={r} aria-current={active ? "page" : undefined}
                className={cn("block rounded-lg px-3 py-1.5 text-sm transition-colors", active ? "bg-brand-green font-medium text-black" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground")}>
                {LABELS[r] ?? r}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
