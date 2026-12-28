import "server-only";
import { currentPositions, positionLabels } from "@/lib/card-positions";
import { createAdminClient } from "@/lib/supabase/server";

const CARD_BUCKET = "id-cards"; // private ID card PNGs (src/lib/id-card-server.ts); never exposed here

/** Public fields only. Email/phone are null unless the member chose to show them; never the student ID. */
export type VerifiedMember = {
  full_name: string | null;
  photo_url: string | null;
  member_code: string;
  department: string;
  batch: string;
  status: "active" | "alumni" | "suspended";
  expected_graduation: string | null;
  email: string | null;
  phone: string | null;
  positions: string[];
};

export type VerifyResult = { result: "ok"; member: VerifiedMember } | { result: "invalid" } | { result: "error" };

const CODE = /^[A-Z0-9]{16}$/;
const VALID_STATUS = new Set(["active", "alumni", "suspended"]);

/** Normalise what was typed/scanned: letters and digits, upper case. */
export const cleanCode = (raw: string) => {
  let s = raw;
  try { s = decodeURIComponent(raw); } catch { /* malformed %-escape: use as is */ }
  return s.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 40);
};

/**
 * A photo the visitor's browser can load without a session: public URLs (Google,
 * the public avatars bucket) as they are; a private Storage URL gets a signed URL.
 */
async function publicPhoto(url: string | null): Promise<string | null> {
  if (!url) return null;
  const m = url.match(/\/storage\/v1\/object\/(?:sign|authenticated)\/([^/]+)\/([^?]+)/);
  if (!m) return url; // public object URL or an outside host
  const [, bucket, path] = m;
  if (bucket === CARD_BUCKET) return null; // never the ID card itself
  const { data } = await createAdminClient().storage.from(bucket!).createSignedUrl(decodeURIComponent(path!), 60 * 60 * 24);
  return data?.signedUrl ?? null;
}

/**
 * Public ID card check for /verify/<code> (no session needed). Server-side with the
 * secret key, selecting public columns only. Never throws: malformed, unknown,
 * rotated (regenerate_verify_code), pending and rejected codes are "invalid"; any
 * failure is "error" (logged).
 */
export async function verifyCode(raw: string): Promise<VerifyResult> {
  const code = cleanCode(raw);
  if (!CODE.test(code)) return { result: "invalid" };
  try {
    const admin = createAdminClient();
    const { data: m, error } = await admin.from("members")
      .select("id, member_code, department, batch, status, expected_graduation, photo_url")
      .eq("verify_code", code).maybeSingle();
    if (error) throw new Error(`members: ${error.message}`);
    if (!m || !m.member_code || !VALID_STATUS.has(m.status as string)) return { result: "invalid" };

    const [{ data: p, error: pErr }, positions] = await Promise.all([
      admin.from("profiles").select("full_name, avatar_url, email, phone, show_email, show_phone").eq("id", m.id).maybeSingle(),
      m.status === "suspended" ? Promise.resolve([] as string[]) : currentPositions(m.id as string).catch((e) => {
        console.error("[verify] positions failed:", e instanceof Error ? e.message : e);
        return [] as string[];
      }),
    ]);
    if (pErr) throw new Error(`profiles: ${pErr.message}`);

    const status = m.status as VerifiedMember["status"];
    return {
      result: "ok",
      member: {
        full_name: (p?.full_name as string | null) ?? null,
        photo_url: await publicPhoto(((p?.avatar_url as string | null) || (m.photo_url as string | null)) ?? null).catch(() => null),
        member_code: m.member_code as string,
        department: m.department as string,
        batch: m.batch as string,
        status,
        expected_graduation: m.expected_graduation as string | null,
        email: p?.show_email ? ((p.email as string | null) ?? null) : null,
        phone: p?.show_phone ? ((p.phone as string | null) ?? null) : null,
        positions: status === "suspended" ? [] : positionLabels(positions, status),
      },
    };
  } catch (e) {
    console.error("[verify] lookup failed:", e instanceof Error ? e.message : e);
    return { result: "error" };
  }
}
