"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublic } from "@/lib/public-cache";
import { z } from "zod";
import { assertAccess } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { checkAudience, queueBulk } from "@/lib/bulk-email";
import type { Audience } from "@/lib/bulk-email-types";
import { announcementEmail } from "@/lib/email-templates";
import { markdownToText, renderMarkdown } from "@/lib/markdown";
import { canAny } from "@/lib/permissions";
import { emailSiteUrl } from "@/lib/site-url";
import { createAdminClient, createClient } from "@/lib/supabase/server";

const schema = z.object({
  title: z.string().trim().min(3, "Title needs at least 3 characters.").max(150),
  body: z.string().trim().min(1, "Write something.").max(20000),
  audience: z.enum(["public", "members"]),
  pinned: z.boolean(),
});
export type AnnouncementInput = z.input<typeof schema>;

const poster = () => assertAccess({ any: ["announcements.post", "announcements.moderate"] });
const refresh = () => { revalidatePublic("announcements", "home"); revalidatePath("/dashboard/announce"); revalidatePath("/announcements"); revalidatePath("/"); };

/** Create (id null) or edit. Optionally email it out straight after. */
export async function saveAnnouncement(id: string | null, input: AnnouncementInput, email: Audience | null): Promise<ActionResult> {
  const { access } = await poster();
  const p = schema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  if (email) {
    const a = checkAudience(access, email);
    if (!a.ok) return a;
  }
  const supabase = await createClient();
  const q = id ? supabase.from("announcements").update(p.data).eq("id", id) : supabase.from("announcements").insert(p.data);
  const { data, error } = await q.select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "You can only edit your own announcements." };
  refresh();
  if (email) {
    const r = await emailAnnouncement(data[0].id, email);
    return r.ok ? { ok: true, message: `${id ? "Saved" : "Published"}. ${r.message}` } : { ok: false, message: `${id ? "Saved" : "Published"}, but the email wasn't sent: ${r.message}` };
  }
  return { ok: true, message: id ? "Saved." : "Published." };
}

export async function setAnnouncementStatus(id: string, status: "published" | "hidden"): Promise<ActionResult> {
  await assertAccess({ any: ["announcements.moderate"] });
  const supabase = await createClient();
  const { data, error } = await supabase.from("announcements").update({ status }).eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Announcement not found." };
  refresh();
  return { ok: true, message: status === "hidden" ? "Hidden from the site." : "Visible again." };
}

export async function deleteAnnouncement(id: string): Promise<ActionResult> {
  await poster();
  const supabase = await createClient();
  const { data, error } = await supabase.from("announcements").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "You can only delete your own announcements." };
  refresh();
  return { ok: true, message: "Deleted. (The audit log keeps a copy.)" };
}

/** Email a published announcement once to an audience (respects opt-out and the daily limit). */
export async function emailAnnouncement(id: string, email: Audience): Promise<ActionResult> {
  const { user, access } = await poster();
  if (!canAny(access, ["messages.send_all", "messages.send_segment"])) return { ok: false, message: "Emailing needs a messages permission." };
  const a = checkAudience(access, email);
  if (!a.ok) return a;
  // Read through the user's session first, so RLS decides whether they may see it.
  const { data: visible } = await (await createClient()).from("announcements").select("id").eq("id", id).maybeSingle();
  if (!visible) return { ok: false, message: "Announcement not found." };
  const admin = createAdminClient();
  // Claim it atomically so it's emailed at most once.
  const { data: claimed } = await admin.from("announcements").update({ emailed_at: new Date().toISOString() })
    .eq("id", id).is("emailed_at", null).eq("status", "published").select("title, body").maybeSingle();
  if (!claimed) return { ok: false, message: "Already emailed (or hidden)." };
  try {
    const content = announcementEmail({ title: claimed.title, bodyHtml: renderMarkdown(claimed.body), bodyText: markdownToText(claimed.body), link: `${emailSiteUrl()}/announcements#a-${id}` });
    const n = await queueBulk(user.id, a.audience, content, "announcement", { announcement_id: id });
    refresh();
    return { ok: true, message: `Emailing ${n} ${n === 1 ? "person" : "people"}.` };
  } catch (e) {
    await admin.from("announcements").update({ emailed_at: null }).eq("id", id);
    return { ok: false, message: e instanceof Error ? e.message : "Couldn't queue the email." };
  }
}
