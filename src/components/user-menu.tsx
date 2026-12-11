"use client";

import Link from "next/link";
import { LayoutDashboard, LogOut, ShieldCheck, UserPlus } from "lucide-react";
import { signOut } from "@/app/auth/actions";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function UserMenu({
  name,
  email,
  avatarUrl,
  dashboard,
  adminHref,
}: {
  name: string;
  email: string;
  avatarUrl: string | null;
  /** Members (incl. pending) and role holders get Dashboard; everyone else gets Join. */
  dashboard: boolean;
  /** First admin page the user can open, or null to hide the link. */
  adminHref: string | null;
}) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Account menu">
          <Avatar className="size-8">
            {avatarUrl && <AvatarImage src={avatarUrl} alt="" referrerPolicy="no-referrer" />}
            <AvatarFallback>{initials || "?"}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="glass w-56">
        <DropdownMenuLabel>
          <div className="truncate font-medium">{name}</div>
          <div className="truncate text-xs font-normal text-muted-foreground">{email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {dashboard ? (
          <DropdownMenuItem asChild>
            <Link href="/dashboard"><LayoutDashboard /> Dashboard</Link>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem asChild>
            <Link href="/join"><UserPlus /> Join the club</Link>
          </DropdownMenuItem>
        )}
        {adminHref && (
          <DropdownMenuItem asChild>
            <Link href={adminHref}><ShieldCheck /> Admin</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            const to = await signOut().catch(() => "/");
            window.location.assign(to); // full load, so the navbar is rendered without the old session
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
