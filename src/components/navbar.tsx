import Link from "next/link";
import { getSession } from "@/lib/auth";
import { visibleRoutes } from "@/lib/permissions";
import { SignInButton } from "@/components/sign-in-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { UserMenu } from "@/components/user-menu";

const LINKS = [
  { href: "/committee", label: "Committee" },
  { href: "/events", label: "Events" },
  { href: "/gallery", label: "Gallery" },
  { href: "/join", label: "Join" },
];

export async function Navbar() {
  const { user, profile, access } = await getSession();

  return (
    <header className="sticky top-0 z-50 px-3 pt-3">
      <nav className="glass mx-auto flex h-14 max-w-6xl items-center gap-4 rounded-2xl px-4 shadow-sm">
        <Link href="/" className="font-heading text-lg font-bold tracking-tight">
          <span className="text-brand-green">DSC</span>
          <span className="text-brand-blue">·DIU</span>
        </Link>
        <ul className="ml-4 hidden items-center gap-1 text-sm md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className="rounded-lg px-3 py-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          {user ? (
            <UserMenu
              name={profile?.full_name ?? user.email ?? "Member"}
              email={user.email ?? ""}
              avatarUrl={profile?.avatar_url ?? null}
              ecHref={visibleRoutes(access, "ec")[0] ?? null}
              adminHref={visibleRoutes(access, "admin")[0] ?? null}
            />
          ) : (
            <SignInButton size="sm" label="Sign in" />
          )}
        </div>
      </nav>
    </header>
  );
}
