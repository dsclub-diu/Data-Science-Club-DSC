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
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type Access = {
  isSuperAdmin: boolean;
  permissions: ReadonlySet<Permission>;
};

export const NO_ACCESS: Access = { isSuperAdmin: false, permissions: new Set() };

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}

/** Build Access from the `my_access()` RPC result. */
export function parseAccess(raw: unknown): Access {
  if (!raw || typeof raw !== "object") return NO_ACCESS;
  const r = raw as { is_super_admin?: unknown; permissions?: unknown };
  const perms = Array.isArray(r.permissions) ? r.permissions.filter(isPermission) : [];
  return { isSuperAdmin: r.is_super_admin === true, permissions: new Set(perms) };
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

/**
 * What a route needs. `{}` = signed in only. `any`: at least one of;
 * `all`: every one of; `superAdmin`: super admins only.
 */
export type Requirement = {
  any?: readonly Permission[];
  all?: readonly Permission[];
  superAdmin?: boolean;
};

export function satisfies(access: Access, req: Requirement): boolean {
  if (access.isSuperAdmin) return true;
  if (req.superAdmin) return false;
  if (req.all && !canAll(access, req.all)) return false;
  if (req.any && !canAny(access, req.any)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Route rules
// ---------------------------------------------------------------------------

export const EC_ROUTES = {
  "/ec/approvals": { any: ["members.approve"] },
  "/ec/announce": { any: ["announcements.post", "announcements.moderate"] },
  "/ec/email": { any: ["messages.send_all", "messages.send_segment"] },
  "/ec/verify": { any: ["members.view"] },
  "/ec/resources": { any: ["resources.moderate"] },
} as const satisfies Record<string, Requirement>;

export const ADMIN_ROUTES = {
  "/admin/members": { any: ["members.view", "members.edit", "members.export"] },
  "/admin/positions": { any: ["positions.manage"] },
  "/admin/committee": { any: ["committee.manage"] },
  "/admin/content": { any: ["events.manage", "gallery.manage", "announcements.moderate", "resources.moderate"] },
  "/admin/audit": { any: ["audit.view"] },
  "/admin/settings": { superAdmin: true },
} as const satisfies Record<string, Requirement>;

export type GuardedRoute = keyof typeof EC_ROUTES | keyof typeof ADMIN_ROUTES;

const unionOfAny = (routes: Record<string, Requirement>): Requirement => ({
  any: [...new Set(Object.values(routes).flatMap((r) => r.any ?? []))],
});

/** Entering a section needs access to at least one page in it. */
const EC_SECTION = unionOfAny(EC_ROUTES);
const ADMIN_SECTION = unionOfAny(ADMIN_ROUTES);

const MEMBER_PREFIXES = ["/dashboard", "/profile", "/id-card", "/resources", "/groups"];

const matches = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Requirement for a path, or null if public. Most specific match wins. */
export function requirementFor(pathname: string): Requirement | null {
  const routes: Record<string, Requirement> = { ...EC_ROUTES, ...ADMIN_ROUTES };
  const exact = Object.keys(routes).find((prefix) => matches(pathname, prefix));
  if (exact) return routes[exact];
  if (matches(pathname, "/ec")) return EC_SECTION;
  if (matches(pathname, "/admin")) return ADMIN_SECTION;
  if (MEMBER_PREFIXES.some((p) => matches(pathname, p))) return {};
  return null;
}

/** Pages in a section the user can open (for nav menus and section index redirects). */
export function visibleRoutes(access: Access, section: "ec" | "admin"): string[] {
  const routes: Record<string, Requirement> = section === "ec" ? EC_ROUTES : ADMIN_ROUTES;
  return Object.entries(routes)
    .filter(([, req]) => satisfies(access, req))
    .map(([path]) => path);
}

/** Only allow same-origin relative redirect targets (blocks //evil.com). */
export function safeNextPath(next: string | null | undefined, fallback = "/dashboard") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}
