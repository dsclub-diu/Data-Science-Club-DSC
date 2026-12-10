/**
 * Role model. Pure functions only, so this file is safe to import from
 * middleware (edge), server and client code.
 */
export const ROLES = ["member", "ec", "admin"] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { member: 0, ec: 1, admin: 2 };

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** True when `role` is at least `required` (admin > ec > member). */
export function hasRole(role: Role | null | undefined, required: Role): boolean {
  if (!role) return false;
  return RANK[role] >= RANK[required];
}

/** Route prefixes and the minimum role each needs. First match wins. */
export const PROTECTED_ROUTES: { prefix: string; role: Role }[] = [
  { prefix: "/admin", role: "admin" },
  { prefix: "/ec", role: "ec" },
  { prefix: "/dashboard", role: "member" },
  { prefix: "/profile", role: "member" },
  { prefix: "/id-card", role: "member" },
  { prefix: "/resources", role: "member" },
  { prefix: "/groups", role: "member" },
];

export function requiredRoleFor(pathname: string): Role | null {
  const match = PROTECTED_ROUTES.find(
    ({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  return match?.role ?? null;
}

/** Only allow same-origin relative redirect targets (blocks //evil.com). */
export function safeNextPath(next: string | null | undefined, fallback = "/dashboard") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}
