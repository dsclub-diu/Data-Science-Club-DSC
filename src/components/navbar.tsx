import Link from "next/link";
import { getSession } from "@/lib/auth";
import { hasDashboard, visibleRoutes } from "@/lib/permissions";
import { SignInButton } from "@/components/sign-in-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { UserMenu } from "@/components/user-menu";

const LINKS = [
  { href: "/committee", label: "Committee" },
  { href: "/events", label: "Events" },
  { href: "/gallery", label: "Gallery" },
];

export async function Navbar() {
  const { user, profile, access } = await getSession();
  // Same public site for everyone; Dashboard users (members incl. pending, role
  // holders) get "Dashboard" in place of "Join".
  const dashboard = !!user && hasDashboard(access);
  const links = [...LINKS, dashboard ? { href: "/dashboard", label: "Dashboard" } : { href: "/join", label: "Join" }];

  return (
    // data-navbar: hidden (CSS in globals.css) while the home hero's loader is up.
    <header data-navbar className="sticky top-0 z-50 px-3 pt-3 transition-[opacity,visibility] duration-500 motion-reduce:transition-none">
      {/* md+: three columns so the links sit in the exact centre of the bar. */}
      <nav className="glass mx-auto flex h-14 max-w-6xl items-center gap-4 rounded-2xl px-4 shadow-sm md:grid md:grid-cols-[1fr_auto_1fr]">
        <Link href="/" className="font-heading justify-self-start text-lg font-bold tracking-tight">
          <span className="text-brand-green">DSC</span>
          <span className="text-brand-blue">·DIU</span>
        </Link>
        <ul className="hidden items-center gap-1 text-sm md:flex">
          {links.map((l) => (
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
        <div className="ml-auto flex items-center gap-2 md:justify-self-end">
          <ThemeToggle />
          {user ? (
            <UserMenu
              name={profile?.full_name ?? user.email ?? "Member"}
              email={user.email ?? ""}
              avatarUrl={profile?.avatar_url ?? null}
              dashboard={dashboard}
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
