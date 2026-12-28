import "server-only";
import { cache } from "react";
import type { MemberStatus } from "@/lib/membership";
import { createClient } from "@/lib/supabase/server";

export type SiteSettings = {
  membership_fee: number;
  bkash_number: string;
  bkash_account_name: string;
  /** Idle sign-out after this many minutes (migration 018). */
  idle_timeout_minutes: number;
};

export type Member = {
  id: string;
  member_code: string | null;
  student_id: string;
  department: string;
  batch: string;
  /** NULL for imported members without a known date (migration 031). */
  expected_graduation: string | null;
  phone: string | null;
  university_email: string;
  github_linkedin: string | null;
  interests: string[];
  photo_url: string | null;
  status: MemberStatus;
  rejection_reason: string | null;
  suspension_reason: string | null;
  /** NULL when the fee was waived (imported members, migration 031). */
  bkash_number: string | null;
  bkash_trxid: string | null;
  fee_amount: number | null;
  payment_verified_at: string | null;
  verify_code: string;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

export const MEMBER_COLUMNS =
  "id, member_code, student_id, department, batch, expected_graduation, phone, university_email, github_linkedin, interests, photo_url, status, rejection_reason, suspension_reason, bkash_number, bkash_trxid, fee_amount, payment_verified_at, verify_code, approved_at, created_at, updated_at";

const FALLBACK_SETTINGS: SiteSettings = { membership_fee: 205, bkash_number: "01700000000", bkash_account_name: "Data Science Club, DIU", idle_timeout_minutes: 30 };

/** Public club settings (fee, bKash). Cached per request. */
export const getSiteSettings = cache(async (): Promise<SiteSettings> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("site_settings")
    .select("membership_fee, bkash_number, bkash_account_name, idle_timeout_minutes")
    .maybeSingle();
  if (error) console.error("[settings] load failed:", error.message);
  return (data as SiteSettings | null) ?? FALLBACK_SETTINGS;
});

/** The signed-in user's members row (RLS: own row). Cached per request. */
export const getMyMember = cache(async (userId: string): Promise<Member | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("members").select(MEMBER_COLUMNS).eq("id", userId).maybeSingle();
  if (error) throw new Error(`[members] load failed: ${error.message}`);
  return data as Member | null;
});
