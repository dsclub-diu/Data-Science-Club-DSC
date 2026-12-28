import "server-only";
import type { EmailContent } from "@/lib/email-templates";
import { createAdminClient } from "@/lib/supabase/server";

export type QueuedAttachment = { filename: string; contentType: string; bucket: string; path: string };

export type EnqueueInput = EmailContent & {
  to: string;
  kind: "welcome" | "rejection" | "card_reissued" | "digest" | "announcement" | "bulk" | "thank_you" | "test" | "other";
  /** Higher sends first: 10 transactional, 5 digest, 0 bulk. */
  priority?: number;
  attachments?: QueuedAttachment[];
  createdBy?: string | null;
};

export const PRIORITY = { transactional: 10, digest: 5, bulk: 0 } as const;

/** email_queue row for an item (status defaults to pending). */
export const queueRow = (m: EnqueueInput) => ({
  to_address: m.to,
  subject: m.subject,
  html: m.html,
  text: m.text,
  kind: m.kind,
  priority: m.priority ?? PRIORITY.transactional,
  attachments: m.attachments ?? [],
  created_by: m.createdBy ?? null,
});

/**
 * Add mail to the queue (secret key; the queue is server only). Callers must
 * have checked permissions already. Returns the number of rows queued.
 */
export async function enqueueEmails(items: EnqueueInput[]): Promise<number> {
  if (!items.length) return 0;
  const admin = createAdminClient();
  let total = 0;
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500).map(queueRow);
    const { error } = await admin.from("email_queue").insert(chunk);
    if (error) throw new Error(`[email-queue] enqueue failed: ${error.message}`);
    total += chunk.length;
  }
  return total;
}

export const enqueueEmail = (item: EnqueueInput) => enqueueEmails([item]);

export function dailyLimit(): number {
  const n = Number(process.env.DAILY_SEND_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 450;
}

/** Emails sent today (Dhaka) and how many more fit under the limit. */
export async function quotaToday(): Promise<{ sent: number; queued: number; limit: number; remaining: number }> {
  const admin = createAdminClient();
  const [{ data: sent, error }, { count }] = await Promise.all([
    admin.rpc("email_sent_today"),
    admin.from("email_queue").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  if (error) throw new Error(`[email-queue] quota failed: ${error.message}`);
  const limit = dailyLimit();
  const s = Number(sent ?? 0);
  return { sent: s, queued: count ?? 0, limit, remaining: Math.max(limit - s, 0) };
}
