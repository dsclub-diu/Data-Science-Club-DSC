import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getMyMember } from "@/lib/membership-server";
import { createClient } from "@/lib/supabase/server";
import {
  ADMIN_ROUTES,
  DASHBOARD_ROUTES,
  NO_ACCESS,
  can,
  deniedRedirect,
  parseAccess,
  satisfies,
  type Access,
  type GuardedRoute,
  type Permission,
  type Requirement,
} from "@/lib/permissions";

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  /** The photo shown everywhere: the uploaded one if any, else the Google photo (derived, migration 023). */
  avatar_url: string | null;
  /** Uploaded photo (current committee members only) and a club photo awaiting the person's choice. */
  custom_avatar_url: string | null;
  pending_avatar_url: string | null;
  student_id: string | null;
  department: string | null;
  batch: string | null;
  phone: string | null;
  /** Set when membership is approved (approve_member, migration 007). */
  member_since: string | null;
  is_super_admin: boolean;
  /** Visibility toggles + bulk-email opt-out (migration 009). */
  show_department: boolean;
  show_batch: boolean;
  show_email: boolean;
  show_linkedin: boolean;
  show_phone: boolean;
  email_opt_out: boolean;
  created_at: string;
  updated_at: string;
};

/** Exactly the Profile fields (no select *). */
const PROFILE_COLUMNS =
  "id, email, full_name, avatar_url, custom_avatar_url, pending_avatar_url, student_id, department, batch, phone, member_since, is_super_admin, " +
  "show_department, show_batch, show_email, show_linkedin, show_phone, email_opt_out, created_at, updated_at";

/**
 * Current user, profile and permissions. Cached per request, so layouts,
 * pages and the navbar can all call it without extra round trips.
 */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, profile: null, access: NO_ACCESS };

  // Start the member row now (same per-request cache as getMyMember), so pages
  // that need it after the guard don't wait for a second round trip.
  getMyMember(user.id).catch(() => {}); // errors surface where it's awaited
  const [{ data: profile }, { data: rawAccess }] = await Promise.all([
    supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", user.id).single<Profile>(),
    supabase.rpc("my_access"),
  ]);
  return { user, profile, access: parseAccess(rawAccess) };
});

type SignedIn = {
  user: NonNullable<Awaited<ReturnType<typeof getSession>>["user"]>;
  profile: Profile | null;
  access: Access;
};

/** Server-side guard: signed in only. */
export async function requireUser(): Promise<SignedIn> {
  const session = await getSession();
  if (!session.user) redirect("/?signin=1");
  return session as SignedIn;
}

/**
 * Server-side guard for a requirement. Middleware checks the same rules,
 * but pages re-check so protection never relies on middleware alone.
 */
export async function requireAccess(req: Requirement): Promise<SignedIn> {
  const session = await requireUser();
  if (!satisfies(session.access, req)) redirect(deniedRedirect(session.access));
  return session;
}

export async function requirePermission(permission: Permission): Promise<SignedIn> {
  return requireAccess({ any: [permission] });
}

/** Guard for a page listed in DASHBOARD_ROUTES / ADMIN_ROUTES. */
export async function requireRoute(route: GuardedRoute): Promise<SignedIn> {
  const routes: Record<GuardedRoute, Requirement> = { ...DASHBOARD_ROUTES, ...ADMIN_ROUTES };
  return requireAccess(routes[route]);
}

/** Guard for /dashboard itself: any Dashboard user (members incl. pending, role holders). */
export async function requireDashboard(): Promise<SignedIn> {
  return requireAccess({ standing: "dashboard" });
}

/** For server actions: throws instead of redirecting. */
export async function assertPermission(permission: Permission): Promise<SignedIn> {
  const session = await getSession();
  if (!session.user || !can(session.access, permission)) {
    throw new Error(`Forbidden: requires ${permission}`);
  }
  return session as SignedIn;
}

/** For server actions: like requireAccess, but throws instead of redirecting. */
export async function assertAccess(req: Requirement): Promise<SignedIn> {
  const session = await getSession();
  if (!session.user || !satisfies(session.access, req)) {
    throw new Error(`Forbidden: requires ${JSON.stringify(req)}`);
  }
  return session as SignedIn;
}
