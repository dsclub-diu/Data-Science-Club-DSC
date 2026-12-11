"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BadgeCheck, BookOpen, ClipboardCheck, FileText, GraduationCap, IdCard, LayoutDashboard, Mail, Megaphone, Menu,
  Newspaper, ScanLine, ScrollText, Settings, Shield, ShieldCheck, User, Users, UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { SideNavGroup } from "@/lib/permissions";
import { cn } from "@/lib/utils";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "/dashboard": LayoutDashboard,
  "/dashboard/id-card": IdCard,
  "/dashboard/announcements": Newspaper,
  "/dashboard/resources": BookOpen,
  "/dashboard/groups": GraduationCap,
  "/dashboard/profile": User,
  "/dashboard/approvals": ClipboardCheck,
  "/dashboard/announce": Megaphone,
  "/dashboard/email": Mail,
  "/dashboard/moderation": BadgeCheck,
  "/dashboard/verify": ScanLine,
  "/admin/members": Users,
  "/admin/positions": Shield,
  "/admin/committee": UsersRound,
  "/admin/content": FileText,
  "/admin/settings": Settings,
  "/admin/audit": ScrollText,
  "/admin/super-admins": ShieldCheck,
};

/** Longest matching href wins, so /dashboard isn't active on /dashboard/groups. */
function activeHref(path: string, groups: SideNavGroup[]) {
  const all = groups.flatMap((g) => g.items.map((i) => i.href));
  return all.filter((h) => path === h || path.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];
}

function NavList({ groups, onNavigate }: { groups: SideNavGroup[]; onNavigate?: () => void }) {
  const path = usePathname();
  const active = activeHref(path, groups);
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <div key={g.title}>
          <p className="px-3 pb-1.5 font-heading text-[0.7rem] font-semibold tracking-widest text-muted-foreground uppercase">{g.title}</p>
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const Icon = ICONS[i.href] ?? LayoutDashboard;
              const on = i.href === active;
              return (
                <li key={i.href}>
                  <Link href={i.href} onClick={onNavigate} aria-current={on ? "page" : undefined}
                    className={cn("relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors duration-200 outline-none focus-visible:ring-[3px] focus-visible:ring-brand-blue/50",
                      // Same active look as the top navbar: brand ink, bold, green→blue indicator.
                      "before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-[linear-gradient(180deg,var(--brand-green),var(--brand-blue))] before:transition-transform before:duration-200",
                      on ? "bg-brand-green/12 font-semibold text-brand-green-ink before:scale-y-100"
                        : "text-muted-foreground before:scale-y-0 hover:bg-foreground/[0.05] hover:text-brand-blue hover:before:scale-y-100")}>
                    <Icon className="size-4 shrink-0" aria-hidden />
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Side navbar for /dashboard and /admin: a sticky panel on md+, a slide-out drawer on phones. */
export function SideNav({ groups }: { groups: SideNavGroup[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <aside className="hidden w-60 shrink-0 pt-8 md:block">
        <nav aria-label="Dashboard" className="glass sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl p-3">
          <NavList groups={groups} />
        </nav>
      </aside>
      <div className="px-4 pt-4 md:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" className="glass"><Menu aria-hidden /> Dashboard menu</Button>
          </SheetTrigger>
          <SheetContent side="left" className="glass w-72 overflow-y-auto p-4">
            <SheetHeader className="p-0">
              <SheetTitle>Dashboard</SheetTitle>
              <SheetDescription className="sr-only">Pages you can open</SheetDescription>
            </SheetHeader>
            <nav aria-label="Dashboard">
              <NavList groups={groups} onNavigate={() => setOpen(false)} />
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
