"use server";

import { revalidatePath } from "next/cache";
import { assertPermission } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { resourceSchema, type ResourceInput } from "@/lib/resources";
import { createClient } from "@/lib/supabase/server";

const refresh = () => { revalidatePath("/dashboard/resources"); revalidatePath("/dashboard/moderation"); };

export async function shareResource(input: ResourceInput): Promise<ActionResult> {
  const { access } = await assertPermission("resources.post");
  const p = resourceSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("resources").insert(p.data).select("status").single();
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh();
  return { ok: true, message: data.status === "approved" || access.isSuperAdmin ? "Shared." : "Thanks! It shows up once a moderator approves it." };
}

/** Sharers can withdraw their own pending link; moderators can delete any. RLS decides. */
export async function deleteResource(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("resources").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "You can only remove your own pending links." };
  refresh();
  return { ok: true, message: "Removed." };
}

export async function reviewResource(id: string, status: "approved" | "rejected"): Promise<ActionResult> {
  await assertPermission("resources.moderate");
  const supabase = await createClient();
  const { data, error } = await supabase.from("resources").update({ status }).eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Resource not found." };
  refresh();
  return { ok: true, message: status === "approved" ? "Approved: members can see it now." : "Rejected." };
}
