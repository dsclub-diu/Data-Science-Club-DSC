"use server";

import { z } from "zod";
import { getSession } from "@/lib/auth";
import type { ActionResult } from "@/lib/action-result";
import { checkAudience, previewAudience, queueBulk } from "@/lib/bulk-email";
import type { Audience } from "@/lib/bulk-email-types";
import { announcementEmail } from "@/lib/email-templates";
import { canAny } from "@/lib/permissions";
import { markdownToText, renderMarkdown } from "@/lib/markdown";
import { emailSiteUrl } from "@/lib/site-url";

async function sender() {
  const s = await getSession();
  if (!s.user || !canAny(s.access, ["messages.send_all", "messages.send_segment"])) throw new Error("Forbidden: messages.send_all or messages.send_segment required");
  return s;
}

export type Preview = { ok: true; count: number; remaining: number; limit: number; queued: number } | { ok: false; message: string };

/** Recipient count for an audience plus today's sending quota. */
export async function previewRecipients(audience: Audience): Promise<Preview> {
  const { access } = await sender();
  const a = checkAudience(access, audience);
  if (!a.ok) return a;
  return { ok: true, ...(await previewAudience(a.audience)) };
}

const emailSchema = z.object({
  subject: z.string().trim().min(3, "Add a subject.").max(150),
  body: z.string().trim().min(10, "Write a message (at least 10 characters).").max(20000),
});

export async function sendBulkEmail(input: { subject: string; body: string; audience: Audience }): Promise<ActionResult> {
  const { user, access } = await sender();
  const a = checkAudience(access, input.audience);
  if (!a.ok) return a;
  const m = emailSchema.safeParse(input);
  if (!m.success) return { ok: false, message: m.error.issues[0]!.message };
  const content = announcementEmail({ title: m.data.subject, bodyHtml: renderMarkdown(m.data.body), bodyText: markdownToText(m.data.body), link: emailSiteUrl() });
  const n = await queueBulk(user.id, a.audience, content, "bulk");
  if (n === 0) return { ok: false, message: "Nobody matches that audience (or they've all turned off club emails)." };
  return { ok: true, message: `Queued for ${n} ${n === 1 ? "person" : "people"}. Sending respects the daily limit.` };
}
