import "server-only";
import { logAudit } from "@/lib/audit-server";
import type { SendNowResult } from "@/lib/mail-cron";

/** "Approved. Email sent." / "Approved. Email will retry automatically (…)." */
export function welcomeNote(prefix: string, email: SendNowResult | null): string {
  if (!email) return `${prefix} No welcome email: this account has no email address.`;
  if (email.status === "sent") return `${prefix} Email sent.`;
  return `${prefix} Email will retry automatically (${email.reason === "daily_limit" ? "today's sending limit is reached" : "Gmail didn't accept it just now"}).`;
}

/** Audit the welcome email outcome (actor = the approver/admin who triggered it). */
export async function logWelcome(actorId: string, memberId: string, email: SendNowResult | null, details: Record<string, unknown>) {
  await logAudit(actorId, "email.welcome", {
    ...details,
    result: email ? email.status : "no_email",
    ...(email ? { queue_id: email.id } : {}),
    ...(email?.status === "queued" ? { reason: email.reason, error: email.error?.slice(0, 300) ?? null } : {}),
  }, { table: "members", id: memberId });
}
