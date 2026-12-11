"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type NavLink = { href: string; label: string };

/** Active for the page itself and anything under it (/committee, /events/x, /dashboard/groups). */
export const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/**
 * Hover: colour shifts to the brand blue and a green→blue underline grows in from the left.
 * Active: underline stays, text is bold brand ink, aria-current="page".
 * (Tailwind's hover: only applies on devices that can hover, so touch never sticks.)
 */
const link = [
  "relative rounded-md px-3 py-1.5 text-muted-foreground transition-colors duration-200",
  "outline-none focus-visible:ring-[3px] focus-visible:ring-brand-blue/50",
  "after:pointer-events-none after:absolute after:inset-x-3 after:-bottom-0.5 after:h-0.5 after:rounded-full",
  "after:bg-[linear-gradient(90deg,var(--brand-green),var(--brand-blue))] after:origin-left after:scale-x-0",
  "after:transition-transform after:duration-200 after:ease-out motion-reduce:after:transition-none",
  "hover:text-brand-blue hover:after:scale-x-100 focus-visible:after:scale-x-100",
  "aria-[current=page]:font-semibold aria-[current=page]:text-brand-green-ink aria-[current=page]:after:scale-x-100",
].join(" ");

/** Centered navbar links (md+). */
export function NavLinks({ links }: { links: NavLink[] }) {
  const path = usePathname();
  return (
    <ul className="hidden items-center gap-1 text-sm md:flex">
      {links.map((l) => (
        <li key={l.href}>
          <Link href={l.href} aria-current={isActive(path, l.href) ? "page" : undefined} className={link}>
            {l.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The same links on phones, in a small menu next to the theme toggle. */
export function MobileNavMenu({ links }: { links: NavLink[] }) {
  const path = usePathname();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Menu"><Menu aria-hidden /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {links.map((l) => {
          const on = isActive(path, l.href);
          return (
            <DropdownMenuItem key={l.href} asChild>
              <Link href={l.href} aria-current={on ? "page" : undefined}
                className={cn("relative pl-4", on && "font-semibold text-brand-green-ink before:absolute before:inset-y-1.5 before:left-1 before:w-0.5 before:rounded-full before:bg-[linear-gradient(180deg,var(--brand-green),var(--brand-blue))]")}>
                {l.label}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
