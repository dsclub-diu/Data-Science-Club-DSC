import "server-only";
import { z } from "zod";
import { logAudit } from "@/lib/audit-server";
import { enqueueEmails, PRIORITY, quotaToday, type EnqueueInput } from "@/lib/email-queue";
import type { EmailContent } from "@/lib/email-templates";
import { can, type Access } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/server";

/** Who a bulk email goes to. "all" needs messages.send_all; a segment needs either messages permission. */
export const audienceSchema = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("all"), includeAlumni: z.boolean().default(false) }),
  z.object({
    scope: z.literal("segment"),
    department: z.string().trim().max(40).optional().default(""),
    batch: z.string().trim().max(10).optional().default(""),
    includeAlumni: z.boolean().default(false),
  }).refine((a) => a.department || a.batch, { message: "Pick a department and/or a batch." }),
]);
export type { Audience } from "@/lib/bulk-email-types";
type ParsedAudience = z.output<typeof audienceSchema>;

export function checkAudience(access: Access, input: unknown): { ok: true; audience: ParsedAudience } | { ok: false; message: string } {
  const p = audienceSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const all = can(access, "messages.send_all");
  if (p.data.scope === "all" && !all) return { ok: false, message: "You can only email a department or batch." };
  if (p.data.scope === "segment" && !all && !can(access, "messages.send_segment")) return { ok: false, message: "You can't send bulk email." };
  return { ok: true, audience: p.data };
}

export async function recipientsFor(a: ParsedAudience): Promise<{ email: string; full_name: string | null }[]> {
  const { data, error } = await createAdminClient().rpc("email_recipients", {
    p_department: a.scope === "segment" ? a.department || null : null,
    p_batch: a.scope === "segment" ? a.batch || null : null,
    p_include_alumni: a.includeAlumni,
  });
  if (error) throw new Error(`[bulk-email] recipients failed: ${error.message}`);
  return (data ?? []) as { email: string; full_name: string | null }[];
}

export function describeAudience(a: ParsedAudience): string {
  const who = a.scope === "all" ? "all active members" : [a.department && `${a.department} department`, a.batch && `batch ${a.batch}`].filter(Boolean).join(", ");
  return a.includeAlumni ? `${who} + alumni` : who;
}

export async function previewAudience(a: ParsedAudience) {
  const [list, quota] = await Promise.all([recipientsFor(a), quotaToday()]);
  return { count: list.length, ...quota };
}

/** Queue one copy per recipient at bulk priority, and audit-log it. */
export async function queueBulk(actorId: string, a: ParsedAudience, content: EmailContent, kind: EnqueueInput["kind"], details: Record<string, unknown> = {}) {
  const list = await recipientsFor(a);
  const n = await enqueueEmails(list.map((r) => ({ ...content, to: r.email, kind, priority: PRIORITY.bulk, createdBy: actorId })));
  await logAudit(actorId, a.scope === "all" ? "messages.send_all" : "messages.send_segment", {
    ...details, kind, subject: content.subject, audience: describeAudience(a), recipients: n,
  });
  return n;
}
