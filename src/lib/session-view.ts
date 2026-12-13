import { hasDashboard, joinCta, sideNavFor, visibleRoutes, type Access, type SideNavGroup } from "@/lib/permissions";
import { displayAvatar } from "@/lib/avatar";

/**
 * What the browser needs to draw the signed-in parts of every page (navbar
 * avatar + menu, Join/Dashboard buttons, side nav in the mobile drawer, idle
 * guard, photo prompt). Public pages are static, so this comes from
 * /api/session (or straight from the dashboard/admin layouts) instead of the
 * server render. Zod-free and server-free: safe to import in client components.
 */
export type SessionView =
  | { signedIn: false }
  | {
      signedIn: true;
      name: string;
      email: string;
      avatar: string | null;
      cta: ReturnType<typeof joinCta>;
      dashboard: boolean;
      adminHref: string | null;
      sideNav: SideNavGroup[];
      idleMinutes: number;
      pendingPhoto: { current: string | null; club: string } | null;
      /** New applications since anyone opened Approvals (approvals_badge()); null without members.approve. */
      approvals: number | null;
    };

export const SIGNED_OUT: SessionView = { signedIn: false };

type UserLike = { email?: string | null; user_metadata?: Record<string, unknown> | null };
type ProfileLike = { full_name: string | null; avatar_url: string | null; pending_avatar_url: string | null } | null;

export function buildSessionView(user: UserLike | null, profile: ProfileLike, access: Access, idleMinutes: number, approvals: number | null = null): SessionView {
  if (!user) return SIGNED_OUT;
  return {
    signedIn: true,
    name: profile?.full_name ?? user.email ?? "Member",
    email: user.email ?? "",
    avatar: displayAvatar(profile, user),
    cta: joinCta(true, access),
    dashboard: hasDashboard(access),
    adminHref: visibleRoutes(access, "admin")[0] ?? null,
    sideNav: sideNavFor(access),
    idleMinutes,
    pendingPhoto: profile?.pending_avatar_url ? { current: profile.avatar_url, club: profile.pending_avatar_url } : null,
    approvals,
  };
}

/** Join Us / View application / Dashboard for a (possibly unknown) session. */
export const ctaFor = (v: SessionView | null) => (v?.signedIn ? v.cta : joinCta(false, { isSuperAdmin: false, permissions: new Set(), memberStatus: null, onCommittee: false }));
