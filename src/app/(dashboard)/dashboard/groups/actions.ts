"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { groupSchema, type GroupInput } from "@/lib/groups";
import { createClient } from "@/lib/supabase/server";

// Who may do what is decided by RLS + triggers (migration 015); these actions
// only validate input and turn "0 rows" into a readable message.
const UUID = /^[0-9a-f-]{36}$/i;
const refresh = (id?: string) => { revalidatePath("/dashboard/groups"); if (id) revalidatePath(`/dashboard/groups/${id}`); };

export async function createGroup(input: GroupInput): Promise<ActionResult<{ id: string }>> {
  await requireUser();
  const p = groupSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("study_groups").insert(p.data).select("id").single();
  if (error) {
    return { ok: false, message: error.code === "42501" ? "Only active members can start a study group." : friendlyDbError(error) };
  }
  refresh();
  return { ok: true, message: "Group created. Share the link with your classmates.", data: { id: data.id as string } };
}

export async function updateGroup(id: string, input: GroupInput): Promise<ActionResult> {
  await requireUser();
  if (!UUID.test(id)) return { ok: false, message: "Unknown group." };
  const p = groupSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("study_groups").update(p.data).eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Only the group's creator or a moderator can edit it." };
  refresh(id);
  return { ok: true, message: "Saved." };
}

export async function deleteGroup(id: string): Promise<ActionResult> {
  await requireUser();
  if (!UUID.test(id)) return { ok: false, message: "Unknown group." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("study_groups").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Only the group's creator or a moderator can delete it." };
  refresh();
  redirect("/dashboard/groups");
}

/** Moderators only (the trigger refuses everyone else). */
export async function setGroupHidden(id: string, hidden: boolean): Promise<ActionResult> {
  await requireUser();
  if (!UUID.test(id)) return { ok: false, message: "Unknown group." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("study_groups").update({ status: hidden ? "hidden" : "open" }).eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Group not found." };
  refresh(id);
  return { ok: true, message: hidden ? "Hidden: only moderators and the creator can see it now." : "Visible to members again." };
}

export async function joinGroup(id: string): Promise<ActionResult> {
  await requireUser();
  if (!UUID.test(id)) return { ok: false, message: "Unknown group." };
  const supabase = await createClient();
  const { error } = await supabase.from("study_group_members").insert({ group_id: id });
  if (error) {
    if (error.code === "23505") return { ok: true, message: "You're already in this group." };
    if (error.code === "42501") return { ok: false, message: "Only active members can join study groups." };
    return { ok: false, message: friendlyDbError(error) };
  }
  refresh(id);
  return { ok: true, message: "Joined. The Discord link is on the group page." };
}

export async function leaveGroup(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  if (!UUID.test(id)) return { ok: false, message: "Unknown group." };
  const supabase = await createClient();
  const { error } = await supabase.from("study_group_members").delete().eq("group_id", id).eq("member_id", user.id);
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh(id);
  return { ok: true, message: "You left the group." };
}

/** Creator or moderator removes someone (RLS decides). */
export async function removeGroupMember(id: string, memberId: string): Promise<ActionResult> {
  await requireUser();
  if (!UUID.test(id) || !UUID.test(memberId)) return { ok: false, message: "Unknown member." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("study_group_members").delete().eq("group_id", id).eq("member_id", memberId).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Only the group's creator or a moderator can remove members." };
  refresh(id);
  return { ok: true, message: "Removed from the group." };
}
