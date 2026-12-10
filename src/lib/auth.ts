import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasRole, isRole, type Role } from "@/lib/permissions";

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  student_id: string | null;
  department: string | null;
  batch: string | null;
  phone: string | null;
  role: Role;
  created_at: string;
  updated_at: string;
};

/** Current user + their profile row, or nulls when signed out. */
export async function getSession() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, profile: null };

  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  const profile = data && isRole(data.role) ? (data as Profile) : null;
  return { user, profile };
}

/**
 * Server-side guard for layouts/pages. Middleware also gates these routes,
 * but layouts re-check so protection never relies on middleware alone.
 */
export async function requireRole(required: Role) {
  const session = await getSession();
  if (!session.user) redirect("/join");
  if (!hasRole(session.profile?.role, required)) redirect("/dashboard?denied=1");
  return session as { user: NonNullable<typeof session.user>; profile: Profile };
}
