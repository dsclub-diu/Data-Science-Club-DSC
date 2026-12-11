"use client";

import Link from "next/link";
import { LayoutDashboard, LogOut, ShieldCheck, UserPlus } from "lucide-react";
import { signOut } from "@/app/auth/actions";
import { PersonAvatar } from "@/components/person-avatar";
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-10 rounded-full p-0" aria-label="Account menu">
          <PersonAvatar name={name} src={avatarUrl} className="size-10" />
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
            <Link href="/join"><UserPlus /> Join Us</Link>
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
