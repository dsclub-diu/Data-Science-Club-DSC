"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublic } from "@/lib/public-cache";
import { z } from "zod";
import { assertAccess, assertPermission } from "@/lib/auth";
import { refreshCardsForPosition } from "@/lib/id-card-server";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { isPermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

/**
 * Position management. RLS enforces the rules (positions.manage; tier 1–2 and
 * the permission grid are super-admin only); these actions validate input
 * and translate errors. Changes are audit-logged by table triggers.
 */
const positionSchema = z.object({
  name: z.string().trim().min(2, "Name is too short.").max(80, "Name is too long."),
  tier: z.coerce.number().int().min(1).max(9),
  equal_to_position_id: z.guid().nullable(),
  max_holders: z.coerce.number().int().min(1).max(500).nullable(),
});
export type PositionInput = z.input<typeof positionSchema>;

const done = (message: string): ActionResult => {
  revalidatePath("/admin/positions");
  revalidatePath("/committee");
  revalidatePublic("committee", "home");
  return { ok: true, message };
};

export async function createPosition(input: PositionInput): Promise<ActionResult> {
  await assertPermission("positions.manage");
  const p = positionSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const supabase = await createClient();
  // New positions go to the end of their tier.
  const { data: last } = await supabase.from("positions").select("sort_order").eq("tier", p.data.tier).order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const { data: maxAll } = await supabase.from("positions").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const sort_order = (last?.sort_order ?? maxAll?.sort_order ?? 0) + 5;
  const { error } = await supabase.from("positions").insert({ ...p.data, sort_order });
  if (error) return { ok: false, message: error.code === "23505" ? "A position with that name already exists." : friendlyDbError(error) };
  return done(`Added “${p.data.name}”.`);
}

export async function updatePosition(id: string, input: PositionInput): Promise<ActionResult> {
  const { user } = await assertPermission("positions.manage");
  const p = positionSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  if (p.data.equal_to_position_id === id) return { ok: false, message: "A position can't be equal to itself." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("positions").update(p.data).eq("id", id).select("id");
  if (error) {
    if (error.code === "23505") return { ok: false, message: "A position with that name already exists." };
    if (/president_single_holder/.test(error.message)) return { ok: false, message: "The President position always has exactly one holder." };
    return { ok: false, message: friendlyDbError(error) };
  }
  if (!data?.length) return { ok: false, message: "Not allowed: tier 1–2 positions are super-admin only." };
  await refreshCardsForPosition(id, user.id, "position.update"); // holders' ID cards show the new name
  return done("Position saved.");
}

export async function setPositionActive(id: string, active: boolean): Promise<ActionResult> {
  const { user } = await assertPermission("positions.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.from("positions").update({ active }).eq("id", id).select("name");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Not allowed: tier 1–2 positions are super-admin only." };
  await refreshCardsForPosition(id, user.id, active ? "position.activate" : "position.retire");
  return done(active ? `“${data[0].name}” is active again.` : `“${data[0].name}” retired. Existing terms are kept for history.`);
}

/** Swap sort order with the neighbour above/below in the same tier. */
export async function movePosition(id: string, dir: "up" | "down"): Promise<ActionResult> {
  await assertPermission("positions.manage");
  const supabase = await createClient();
  const { data: all, error } = await supabase.from("positions").select("id, tier, sort_order").order("tier").order("sort_order").order("name");
  if (error || !all) return { ok: false, message: friendlyDbError(error) };
  const me = all.find((p) => p.id === id);
  if (!me) return { ok: false, message: "Unknown position." };
  const tier = all.filter((p) => p.tier === me.tier);
  const i = tier.findIndex((p) => p.id === id);
  const other = tier[dir === "up" ? i - 1 : i + 1];
  if (!other) return { ok: true, message: "Already at the edge of its tier." };
  // Distinct values even if both had the same sort_order.
  const [a, b] = me.sort_order === other.sort_order
    ? dir === "up" ? [other.sort_order - 1, other.sort_order] : [other.sort_order + 1, other.sort_order]
    : [other.sort_order, me.sort_order];
  const r1 = await supabase.from("positions").update({ sort_order: a }).eq("id", me.id).select("id");
  const r2 = await supabase.from("positions").update({ sort_order: b }).eq("id", other.id).select("id");
  if (r1.error || r2.error || !r1.data?.length || !r2.data?.length) {
    return { ok: false, message: r1.error || r2.error ? friendlyDbError(r1.error ?? r2.error) : "Not allowed: tier 1–2 positions are super-admin only." };
  }
  return done("Order updated.");
}

/** Permission grid (super admin only; RLS enforces it too). */
export async function setPositionPermission(positionId: string, key: string, on: boolean): Promise<ActionResult> {
  const { access } = await assertPermission("positions.manage");
  if (!access.isSuperAdmin) return { ok: false, message: "Only super admins can change position permissions." };
  if (!isPermission(key)) return { ok: false, message: "Unknown permission." };
  const supabase = await createClient();
  const { error } = on
    ? await supabase.from("position_permissions").insert({ position_id: positionId, permission_key: key })
    : await supabase.from("position_permissions").delete().eq("position_id", positionId).eq("permission_key", key);
  if (error && error.code !== "23505") return { ok: false, message: friendlyDbError(error) };
  revalidatePath("/admin/positions");
  return { ok: true, message: `${on ? "Granted" : "Removed"} ${key}.` };
}

/** Grant or revoke one permission for one person (set_person_permission, 029: super admins only, audited via person_permissions). */
export async function setPersonPermission(targetId: string, key: string, grant: boolean): Promise<ActionResult> {
  await assertAccess({ superAdmin: true });
  if (!/^[0-9a-f-]{36}$/i.test(targetId) || !isPermission(key)) return { ok: false, message: "Unknown person or permission." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_person_permission", { p_target: targetId, p_key: key, p_grant: grant });
  if (error) return { ok: false, message: friendlyDbError(error) };
  revalidatePath("/admin/positions");
  revalidatePath("/dashboard", "layout"); revalidatePath("/admin", "layout"); // the person's menus change
  return { ok: true, message: grant ? `Granted ${key}.` : `Revoked ${key}.` };
}
