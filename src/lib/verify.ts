import "server-only";
import { createHash } from "node:crypto";
import { currentPositions, positionLabels } from "@/lib/card-positions";
import { createAdminClient } from "@/lib/supabase/server";

/** Public fields only (migration 030). Email/phone are null unless the member chose to show them. */
export type VerifiedMember = {
  full_name: string | null;
  photo_url: string | null;
  member_code: string;
  department: string;
  batch: string;
  status: "active" | "alumni" | "suspended";
  expected_graduation: string;
  member_since: string | null;
  email: string | null;
  phone: string | null;
  positions: string[];
};

export type VerifyResult = { result: "ok"; member: VerifiedMember } | { result: "invalid" };

/**
 * Public ID card check (/verify/<code>). The page is static (ISR, cached per code
 * for 5 minutes and purged by revalidatePublic("verify" | "committee")), so this
 * runs once per code per cache period, not once per scan. It reads no cookies or
 * headers, so the lookup is keyed by the code: public_verify_member() allows 30
 * renders of one code per 10 minutes. A rate-limited render throws, so it is never
 * cached (the last good page keeps being served).
 */
export async function verifyCode(code: string): Promise<VerifyResult> {
  const key = `code:${createHash("sha256").update(code.toUpperCase()).digest("hex").slice(0, 40)}`;
  const { data, error } = await createAdminClient().rpc("public_verify_member", { p_code: code, p_client: key });
  if (error) throw new Error(`[verify] lookup failed: ${error.message}`);
  const res = data as { result: "ok" | "invalid" | "limited"; member?: Omit<VerifiedMember, "positions"> & { id: string } };
  if (res.result === "limited") throw new Error("[verify] rate limited");
  if (res.result !== "ok" || !res.member) return { result: "invalid" };
  const { id, ...m } = res.member;
  // Same positions as the ID card (current terms, Dhaka date).
  const positions = m.status === "suspended" ? [] : positionLabels(await currentPositions(id), m.status);
  return { result: "ok", member: { ...m, positions } };
}
