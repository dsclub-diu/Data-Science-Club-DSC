import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { fillTemplate, type PlaceholderValues } from "@/lib/thank-you-template";

/** Thank-you email data (secret key: callers must have checked superAdmin). */
export type ThankYouPerson = {
  person_key: string; full_name: string | null; position_name: string; member_code: string | null; email: string | null; opted_out: boolean;
  was_queued: boolean; status: "pending" | "sending" | "sent" | "failed" | null; attempts: number | null;
  outcome_unknown: boolean; last_error: string | null; sent_at: string | null;
};
export type ThankYouEmail = {
  subject: string; html: string | null; body_text: string | null; file_name: string | null; warnings: string[];
  version: number; previewed_version: number | null; sending_started_at: string | null;
};

export async function loadThankYou(committeeId: string): Promise<{ committeeName: string; email: ThankYouEmail; people: ThankYouPerson[] } | null> {
  const admin = createAdminClient();
  const [c, e, p] = await Promise.all([
    admin.from("dismissed_committees").select("name").eq("id", committeeId).is("restored_at", null).maybeSingle(),
    admin.from("thank_you_emails").select("subject, html, body_text, file_name, warnings, version, previewed_version, sending_started_at").eq("committee_id", committeeId).maybeSingle(),
    admin.rpc("thank_you_people", { p_committee: committeeId }),
  ]);
  const error = c.error ?? e.error ?? p.error;
  if (error) throw new Error(`[thank-you] load failed: ${error.message}`);
  if (!c.data || !e.data) return null;
  return { committeeName: c.data.name as string, email: e.data as ThankYouEmail, people: (p.data ?? []) as ThankYouPerson[] };
}

/** Can still be sent a copy. */
export const canReceive = (p: ThankYouPerson) => !!p.email && !p.opted_out && !p.was_queued;

export function renderFor(p: ThankYouPerson, committeeName: string, email: ThankYouEmail) {
  const values: PlaceholderValues = { name: p.full_name ?? "", position: p.position_name, committee_name: committeeName, member_code: p.member_code ?? "" };
  return {
    subject: fillTemplate(email.subject, values, { html: false }).replace(/\s+/g, " ").trim().slice(0, 300) || "Thank you",
    html: fillTemplate(email.html ?? "", values, { html: true }),
    text: fillTemplate(email.body_text ?? "", values, { html: false }),
  };
}
