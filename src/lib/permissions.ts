/**
 * Permission model (mirrors supabase/migrations/*_permissions.sql).
 * Pure functions only, so this file is safe to import from middleware
 * (edge), server and client code. The database enforces the same rules
 * through RLS + has_permission(); these helpers only decide what to show
 * and where to redirect.
 */

export const PERMISSIONS = [
  "members.view",
  "members.approve",
  "members.edit",
  "members.export",
  "committee.manage",
  "positions.manage",
  "announcements.post",
  "announcements.moderate",
  "messages.send_all",
  "messages.send_segment",
  "resources.post",
  "resources.moderate",
  "groups.create",
  "groups.manage",
  "events.manage",
  "gallery.manage",
  "audit.view",
  "settings.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type MemberStatus = "pending" | "active" | "alumni" | "suspended" | "rejected";

export type Access = {
  isSuperAdmin: boolean;
  permissions: ReadonlySet<Permission>;
  /** The caller's members.status, or null if they never applied (my_access, migration 018). */
  memberStatus: MemberStatus | null;
  /** Holds an active committee term in an active position. */
  onCommittee: boolean;
};

export const NO_ACCESS: Access = { isSuperAdmin: false, permissions: new Set(), memberStatus: null, onCommittee: false };

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}

/** Build Access from the `my_access()` RPC result. */
export function parseAccess(raw: unknown): Access {
  if (!raw || typeof raw !== "object") return NO_ACCESS;
  const r = raw as { is_super_admin?: unknown; permissions?: unknown; member_status?: unknown; on_committee?: unknown };
  const perms = Array.isArray(r.permissions) ? r.permissions.filter(isPermission) : [];
  const statuses: readonly string[] = ["pending", "active", "alumni", "suspended", "rejected"];
  return {
    isSuperAdmin: r.is_super_admin === true,
    permissions: new Set(perms),
    memberStatus: typeof r.member_status === "string" && statuses.includes(r.member_status) ? (r.member_status as MemberStatus) : null,
    onCommittee: r.on_committee === true,
  };
}

export function can(access: Access, permission: Permission): boolean {
  return access.isSuperAdmin || access.permissions.has(permission);
}

export function canAny(access: Access, permissions: readonly Permission[]): boolean {
  return access.isSuperAdmin || permissions.some((p) => access.permissions.has(p));
}

export function canAll(access: Access, permissions: readonly Permission[]): boolean {
  return access.isSuperAdmin || permissions.every((p) => access.permissions.has(p));
}

// ---------------------------------------------------------------------------
// Standing: who gets the Dashboard
// ---------------------------------------------------------------------------

/** Holds any role: super admin, an active committee term, or any permission. */
export const hasRole = (a: Access) => a.isSuperAdmin || a.onCommittee || a.permissions.size > 0;

/** Active or alumni member (has an ID card). */
export const isCardHolder = (a: Access) => a.memberStatus === "active" || a.memberStatus === "alumni";

/**
 * "full": members (active/alumni) and anyone holding a role: the whole member area.
 * "pending": applicants waiting for approval: the Overview page only.
 * "none": visitors, people who haven't applied, rejected and suspended members:
 *         no Dashboard; they see Join (which shows their status).
 */
export function standingOf(a: Access): "full" | "pending" | "none" {
  if (hasRole(a) || isCardHolder(a)) return "full";
  if (a.memberStatus === "pending") return "pending";
  return "none";
}

export const hasDashboard = (a: Access) => standingOf(a) !== "none";

/**
 * What a route needs. `{}` = signed in only. `any`: at least one of;
 * `all`: every one of; `superAdmin`: super admins only. `standing`:
 * "dashboard" = any Dashboard user, "full" = members + role holders,
 * "card" = active/alumni members only (checked even for super admins).
 */
export type Requirement = {
  any?: readonly Permission[];
  all?: readonly Permission[];
  superAdmin?: boolean;
  standing?: "dashboard" | "full" | "card";
};

export function satisfies(access: Access, req: Requirement): boolean {
  if (req.standing === "card" && !isCardHolder(access)) return false;
  if (req.standing === "full" && standingOf(access) !== "full") return false;
  if (req.standing === "dashboard" && !hasDashboard(access)) return false;
  if (access.isSuperAdmin) return true;
  if (req.superAdmin) return false;
  if (req.all && !canAll(access, req.all)) return false;
  if (req.any && !canAny(access, req.any)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Route rules
// ---------------------------------------------------------------------------

/** Member area + committee tools, all under /dashboard (side nav). */
export const DASHBOARD_ROUTES = {
  "/dashboard/id-card": { standing: "card" },
  "/dashboard/announcements": { standing: "full" },
  "/dashboard/resources": { standing: "full" },
  "/dashboard/groups": { standing: "full" },
  "/dashboard/profile": { standing: "full" },
  "/dashboard/approvals": { any: ["members.approve"] },
  "/dashboard/announce": { any: ["announcements.post", "announcements.moderate"] },
  "/dashboard/email": { any: ["messages.send_all", "messages.send_segment"] },
  "/dashboard/moderation": { any: ["resources.moderate"] },
  "/dashboard/verify": { any: ["members.view"] },
} as const satisfies Record<string, Requirement>;

export const ADMIN_ROUTES = {
  "/admin/members": { any: ["members.view", "members.edit", "members.export"] },
  "/admin/positions": { any: ["positions.manage"] },
  "/admin/committee": { any: ["committee.manage"] },
  "/admin/content": { any: ["events.manage", "gallery.manage", "announcements.moderate", "resources.moderate"] },
  "/admin/settings": { any: ["settings.manage"] }, // super admins pass every permission
  "/admin/audit": { any: ["audit.view"] },
  "/admin/super-admins": { superAdmin: true },
} as const satisfies Record<string, Requirement>;

export type GuardedRoute = keyof typeof DASHBOARD_ROUTES | keyof typeof ADMIN_ROUTES;

const unionOfAny = (routes: Record<string, Requirement>): Requirement => ({
  any: [...new Set(Object.values(routes).flatMap((r) => r.any ?? []))],
});

/** Entering /admin needs access to at least one page in it. */
const ADMIN_SECTION = unionOfAny(ADMIN_ROUTES);
const DASHBOARD_SECTION: Requirement = { standing: "dashboard" };

const matches = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Requirement for a path, or null if public. Most specific match wins. */
export function requirementFor(pathname: string): Requirement | null {
  const routes: Record<string, Requirement> = { ...DASHBOARD_ROUTES, ...ADMIN_ROUTES };
  const exact = Object.keys(routes).find((prefix) => matches(pathname, prefix));
  if (exact) return routes[exact];
  if (matches(pathname, "/admin")) return ADMIN_SECTION;
  if (matches(pathname, "/dashboard")) return DASHBOARD_SECTION;
  return null;
}

/** Admin pages the user can open (for the /admin index redirect and menus). */
export function visibleRoutes(access: Access, section: "admin"): string[] {
  const routes: Record<string, Requirement> = section === "admin" ? ADMIN_ROUTES : {};
  return Object.entries(routes)
    .filter(([, req]) => satisfies(access, req))
    .map(([path]) => path);
}

/** Side navbar for /dashboard and /admin, filtered per person by `sideNavFor`. */
export const SIDE_NAV = [
  {
    title: "Member",
    items: [
      { href: "/dashboard", label: "Overview" },
      { href: "/dashboard/id-card", label: "ID card" },
      { href: "/dashboard/announcements", label: "Announcements" },
      { href: "/dashboard/resources", label: "Resources" },
      { href: "/dashboard/groups", label: "Groups" },
      { href: "/dashboard/profile", label: "Profile" },
    ],
  },
  {
    title: "Committee tools",
    items: [
      { href: "/dashboard/approvals", label: "Approvals" },
      { href: "/dashboard/announce", label: "Post announcement" },
      { href: "/dashboard/email", label: "Bulk email" },
      { href: "/dashboard/moderation", label: "Resource moderation" },
      { href: "/dashboard/verify", label: "Verify an ID" },
    ],
  },
  {
    title: "Admin",
    items: [
      { href: "/admin/members", label: "Members" },
      { href: "/admin/positions", label: "Positions" },
      { href: "/admin/committee", label: "Committee" },
      { href: "/admin/content", label: "Content" },
      { href: "/admin/settings", label: "Settings" },
      { href: "/admin/audit", label: "Audit log" },
      { href: "/admin/super-admins", label: "Super admins" },
    ],
  },
] as const;

export type SideNavGroup = { title: string; items: { href: string; label: string }[] };

export function sideNavFor(access: Access): SideNavGroup[] {
  return SIDE_NAV.map((g) => ({
    title: g.title,
    items: g.items.filter((i) => satisfies(access, requirementFor(i.href) ?? {})).map((i) => ({ ...i })),
  })).filter((g) => g.items.length > 0);
}

/**
 * The "Join Us" call to action, per person: visitors and people without a
 * Dashboard get Join; pending applicants "View application"; everyone else
 * "Dashboard".
 */
export function joinCta(signedIn: boolean, access: Access): { href: string; label: string; kind: "join" | "application" | "dashboard" } {
  if (!signedIn || !hasDashboard(access)) return { href: "/join", label: "Join Us", kind: "join" };
  if (standingOf(access) === "pending") return { href: "/dashboard", label: "View application", kind: "application" };
  return { href: "/dashboard", label: "Dashboard", kind: "dashboard" };
}

/** Where a signed-in user without access to a page is sent. */
// Never /join: people without a Dashboard just get the home page (with a short notice) and the Join Us button.
export const deniedRedirect = (access: Access) => (hasDashboard(access) ? "/dashboard?denied=1" : "/?denied=1");

/** Only allow same-origin relative redirect targets (blocks //evil.com). */
/** Same-origin path to return to after sign-in; home by default. */
export function safeNextPath(next: string | null | undefined, fallback = "/") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}
