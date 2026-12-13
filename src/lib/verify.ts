import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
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

export type VerifyResult = { result: "ok"; member: VerifiedMember } | { result: "invalid" } | { result: "limited" };

/** Rate-limit key: salted hash of the visitor's IP (the raw IP is never stored). */
async function clientKey(): Promise<string> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  return createHash("sha256").update(`verify:${process.env.SUPABASE_SECRET_KEY ?? ""}:${ip}`).digest("hex").slice(0, 40);
}

/**
 * Public ID card check (/verify/<code>): rate-limited per visitor (30 lookups per
 * 10 minutes) by public_verify_member(), which only the server can call.
 */
export async function verifyCode(code: string): Promise<VerifyResult> {
  const { data, error } = await createAdminClient().rpc("public_verify_member", { p_code: code, p_client: await clientKey() });
  if (error) throw new Error(`[verify] lookup failed: ${error.message}`);
  const res = data as { result: "ok" | "invalid" | "limited"; member?: Omit<VerifiedMember, "positions"> & { id: string } };
  if (res.result !== "ok" || !res.member) return { result: res.result === "limited" ? "limited" : "invalid" };
  const { id, ...m } = res.member;
  // Same positions as the ID card (current terms, Dhaka date).
  const positions = m.status === "suspended" ? [] : positionLabels(await currentPositions(id), m.status);
  return { result: "ok", member: { ...m, positions } };
}
