"use server";

import { revalidatePath } from "next/cache";
import { assertAccess } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;

/** Grant or revoke super admin via set_super_admin (migration 018: super admins only, audited, never the last one). */
export async function setSuperAdmin(targetId: string, value: boolean): Promise<ActionResult> {
  await assertAccess({ superAdmin: true });
  if (!UUID.test(targetId)) return { ok: false, message: "Unknown person." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_super_admin", { target_profile_id: targetId, value });
  if (error) return { ok: false, message: friendlyDbError(error) };
  revalidatePath("/admin/super-admins");
  revalidatePath("/dashboard", "layout"); revalidatePath("/admin", "layout"); // menus change for the affected person (and possibly for you)
  return { ok: true, message: value ? "Super admin granted." : "Super admin revoked." };
}
