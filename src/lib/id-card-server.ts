import "server-only";
import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { formatMonthYear } from "@/lib/event-format";
import { enqueueEmail, PRIORITY } from "@/lib/email-queue";
import { cardReissuedEmail, welcomeEmail } from "@/lib/email-templates";
import { logAudit } from "@/lib/audit-server";
import { currentPositions, dhakaToday, positionLabels } from "@/lib/card-positions";
import { renderIdCard, type CardData } from "@/lib/id-card-render";
import { sendNowOrQueue, type SendNowResult } from "@/lib/mail-cron";
import { verifyUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/server";

export const CARD_BUCKET = "id-cards";
export const cardPath = (memberId: string) => `${memberId}/card.png`;

type Source = {
  data: CardData;
  email: string | null;
  fingerprint: string;
  storedFingerprint: string | null;
  cardPath: string | null;
  status: string;
};

/** Everything the card shows, read with the secret key (callers check permissions). Null if not a card holder. */
async function loadSource(memberId: string): Promise<Source | null> {
  const admin = createAdminClient();
  const [{ data: m, error }, { data: p }, positions] = await Promise.all([
    admin.from("members")
      .select("id, member_code, department, batch, status, expected_graduation, photo_url, verify_code, card_path, card_fingerprint")
      .eq("id", memberId).maybeSingle(),
    admin.from("profiles").select("full_name, avatar_url, email").eq("id", memberId).maybeSingle(),
    currentPositions(memberId),
  ]);
  if (error) throw new Error(`[id-card] load failed: ${error.message}`);
  if (!m || !m.member_code || (m.status !== "active" && m.status !== "alumni")) return null;
  const data: CardData = {
    name: (p?.full_name as string | null) || "DSC Member",
    photoUrl: (p?.avatar_url as string | null) || (m.photo_url as string | null) || null,
    memberCode: m.member_code as string,
    department: m.department as string,
    batch: m.batch as string,
    positions: positionLabels(positions, m.status as string),
    status: m.status as "active" | "alumni",
    validUntil: m.expected_graduation ? formatMonthYear(m.expected_graduation as string) : null,
    verifyUrl: verifyUrl(m.verify_code as string),
    verifyCode: m.verify_code as string,
  };
  const fingerprint = createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 32);
  return {
    data, fingerprint, email: (p?.email as string | null) ?? null, status: m.status as string,
    storedFingerprint: (m.card_fingerprint as string | null) ?? null, cardPath: (m.card_path as string | null) ?? null,
  };
}

/** Render + upload the card. Returns false if the member can't hold a card. */
async function generate(memberId: string, src: Source): Promise<boolean> {
  const png = await renderIdCard(src.data);
  const admin = createAdminClient();
  const path = cardPath(memberId);
  const { error: upErr } = await admin.storage.from(CARD_BUCKET).upload(path, png, { contentType: "image/png", upsert: true });
  if (upErr) throw new Error(`[id-card] upload failed: ${upErr.message}`);
  const { error } = await admin.from("members")
    .update({ card_path: path, card_generated_at: new Date().toISOString(), card_fingerprint: src.fingerprint })
    .eq("id", memberId);
  if (error) throw new Error(`[id-card] save failed: ${error.message}`);
  return true;
}

/**
 * Make sure the stored card matches the current data (name, photo, position,
 * status, verify code…). Cheap when nothing changed. Returns whether a card exists.
 */
export async function ensureCard(memberId: string, { force = false } = {}): Promise<boolean> {
  return (await refreshCard(memberId, { force })) !== "none";
}

/** Like ensureCard, but says what happened. The fingerprint is the card version: a new one means a new image URL. */
export async function refreshCard(memberId: string, { force = false } = {}): Promise<"regenerated" | "current" | "none"> {
  const src = await loadSource(memberId);
  if (!src) return "none";
  if (!force && src.cardPath && src.storedFingerprint === src.fingerprint) return "current";
  await generate(memberId, src);
  return "regenerated";
}

/**
 * After a committee term is assigned, changed, ended or removed (or moved to an
 * account, or a term date passed): redraw the affected members' cards so the
 * position on them is current, and audit-log each one that changed
 * (`id_card.regenerate`). Never throws: a failed redraw is retried the next time
 * the card is opened. `actorId` null = the scheduled job.
 */
export async function refreshCardsForTerms(memberIds: (string | null | undefined)[], actorId: string | null, reason: string): Promise<string[]> {
  const ids = [...new Set(memberIds.filter((x): x is string => !!x))];
  const done: string[] = [];
  for (const id of ids) {
    try {
      if ((await refreshCard(id)) !== "regenerated") continue;
      const fp = await createAdminClient().from("members").select("card_fingerprint").eq("id", id).maybeSingle();
      await logAudit(actorId, "id_card.regenerate", { reason, version: fp.data?.card_fingerprint ?? null }, { table: "members", id });
      done.push(id);
    } catch (e) {
      console.error("[id-card] regenerate after term change failed:", e instanceof Error ? e.message : e);
    }
  }
  return done;
}

const SIGNED_URL_SECONDS = 3600;
/**
 * Signed Storage URL for one version of a card, cached for 50 minutes (the URL lives
 * an hour). The key includes the fingerprint, so a changed card gets a new URL and the
 * browser's cached copy of the old one is never shown. Secret key: callers pass only
 * the signed-in member's own id.
 */
const signedCardUrl = unstable_cache(
  async (memberId: string, fingerprint: string): Promise<string | null> => {
    void fingerprint; // only part of the cache key
    const { data, error } = await createAdminClient().storage.from(CARD_BUCKET).createSignedUrl(cardPath(memberId), SIGNED_URL_SECONDS);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  },
  ["id-card-signed-url"],
  { revalidate: SIGNED_URL_SECONDS - 600 },
);

/** Make sure the member's card is current and return a URL the browser can load directly (null: no card). */
export async function cardImageUrl(memberId: string): Promise<string | null> {
  const src = await loadSource(memberId);
  if (!src) return null;
  if (!src.cardPath || src.storedFingerprint !== src.fingerprint) await generate(memberId, src);
  return signedCardUrl(memberId, src.fingerprint);
}

const attachment = (memberId: string, code: string) => ({
  filename: `DSC-ID-${code}.png`, contentType: "image/png", bucket: CARD_BUCKET, path: cardPath(memberId),
});

export type WelcomeResult = { hasCard: boolean; email: SendNowResult | null; to: string | null; memberCode: string | null };

/**
 * After approval: draw the ID card and send the welcome email (card attached)
 * immediately; if Gmail fails or today's limit is reached it stays queued and the
 * cron job retries. `email` is null when the account has no email address.
 */
export async function issueWelcome(memberId: string): Promise<WelcomeResult> {
  const src = await loadSource(memberId);
  if (!src) return { hasCard: false, email: null, to: null, memberCode: null };
  let hasCard = true;
  try {
    await generate(memberId, src);
  } catch (e) {
    hasCard = false;
    console.error("[id-card] generation failed:", e instanceof Error ? e.message : e);
  }
  const email = src.email
    ? await sendNowOrQueue({
      ...welcomeEmail({ name: src.data.name, memberCode: src.data.memberCode, status: src.data.status, hasCard }),
      to: src.email, kind: "welcome", priority: PRIORITY.transactional,
      attachments: hasCard ? [attachment(memberId, src.data.memberCode)] : [],
    })
    : null;
  return { hasCard, email, to: src.email, memberCode: src.data.memberCode };
}

export const RESEND_WELCOME_MINUTES = 10;

export type ResendWelcomeResult =
  | { ok: true; to: string; memberCode: string; hasCard: boolean; email: SendNowResult }
  | { ok: false; reason: "not_active" | "no_email" }
  | { ok: false; reason: "too_soon"; retryInMinutes: number };

/**
 * Send the welcome email again (immediately; queued for retry if that fails) for an active member, with their current ID
 * card attached. The card is only redrawn if its data changed; the QR/verify
 * code is never changed. At most once per RESEND_WELCOME_MINUTES per member
 * (counting the original welcome after approval). Callers check permissions.
 */
export async function resendWelcome(memberId: string): Promise<ResendWelcomeResult> {
  const src = await loadSource(memberId);
  if (!src || src.status !== "active") return { ok: false, reason: "not_active" };
  if (!src.email) return { ok: false, reason: "no_email" };

  const admin = createAdminClient();
  const since = new Date(Date.now() - RESEND_WELCOME_MINUTES * 60_000).toISOString();
  const { data: recent, error } = await admin.from("email_queue").select("created_at")
    .eq("kind", "welcome").eq("to_address", src.email).gte("created_at", since)
    .order("created_at", { ascending: false }).limit(1);
  if (error) throw new Error(`[id-card] welcome rate check failed: ${error.message}`);
  if (recent?.length) {
    const next = new Date(recent[0]!.created_at as string).getTime() + RESEND_WELCOME_MINUTES * 60_000;
    return { ok: false, reason: "too_soon", retryInMinutes: Math.max(1, Math.ceil((next - Date.now()) / 60_000)) };
  }

  let hasCard = false;
  try {
    hasCard = await ensureCard(memberId); // same verify code: the QR on the card doesn't change
  } catch (e) {
    console.error("[id-card] card for welcome resend failed:", e instanceof Error ? e.message : e);
  }
  const email = await sendNowOrQueue({
    ...welcomeEmail({ name: src.data.name, memberCode: src.data.memberCode, status: "active", hasCard }),
    to: src.email, kind: "welcome", priority: PRIORITY.transactional,
    attachments: hasCard ? [attachment(memberId, src.data.memberCode)] : [],
  });
  return { ok: true, to: src.email, memberCode: src.data.memberCode, hasCard, email };
}

/** Regenerate (if needed) and email the card again. */
export async function emailCard(memberId: string, reason: string): Promise<boolean> {
  const ok = await ensureCard(memberId);
  const src = ok ? await loadSource(memberId) : null;
  if (!src?.email) return false;
  await enqueueEmail({
    ...cardReissuedEmail({ name: src.data.name, memberCode: src.data.memberCode, reason }),
    to: src.email, kind: "card_reissued", priority: PRIORITY.transactional,
    attachments: [attachment(memberId, src.data.memberCode)],
  });
  return true;
}

/** Recent "email me my card" requests by this address (simple abuse guard). */
export async function recentCardEmails(email: string, minutes = 10): Promise<number> {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const { count } = await createAdminClient().from("email_queue").select("id", { count: "exact", head: true })
    .eq("kind", "card_reissued").eq("to_address", email).gte("created_at", since);
  return count ?? 0;
}

/** A position was renamed, retired or reactivated: redraw the cards of everyone whose term in it is running. */
export async function refreshCardsForPosition(positionId: string, actorId: string | null, reason: string): Promise<string[]> {
  const today = dhakaToday();
  const { data, error } = await createAdminClient().from("committee_terms")
    .select("member_id, start_date, end_date").eq("position_id", positionId);
  if (error) { console.error("[id-card] holders lookup failed:", error.message); return []; }
  const ids = (data ?? []).filter((t) => t.member_id && t.start_date <= today && (t.end_date === null || t.end_date >= today)).map((t) => t.member_id as string);
  return refreshCardsForTerms(ids, actorId, reason);
}

/**
 * Scheduled (cron): terms that started or ended since yesterday change the position
 * on those members' cards. Cheap when nothing changed (fingerprint check).
 */
export async function refreshCardsForTermDates(): Promise<string[]> {
  const today = dhakaToday();
  const yesterday = dhakaToday(new Date(Date.now() - 86_400_000));
  const admin = createAdminClient();
  const [started, ended] = await Promise.all([
    admin.from("committee_terms").select("member_id").gte("start_date", yesterday).lte("start_date", today),
    admin.from("committee_terms").select("member_id").gte("end_date", yesterday).lt("end_date", today),
  ]);
  if (started.error || ended.error) { console.error("[id-card] term date lookup failed:", (started.error ?? ended.error)!.message); return []; }
  return refreshCardsForTerms([...(started.data ?? []), ...(ended.data ?? [])].map((r) => r.member_id as string | null), null, "term.dates");
}

export type EmailCardResult =
  | { ok: true; to: string; memberCode: string; email: SendNowResult }
  | { ok: false; reason: "no_card" | "no_email" | "too_soon" };

/**
 * Admin "Email updated ID card": the current card (redrawn first if its data
 * changed; same QR) emailed straight away, queued for retry if that fails. Not
 * the welcome email. At most once per 10 minutes per member. Callers check permissions.
 */
export async function emailUpdatedCard(memberId: string): Promise<EmailCardResult> {
  if (!(await ensureCard(memberId))) return { ok: false, reason: "no_card" };
  const src = await loadSource(memberId);
  if (!src) return { ok: false, reason: "no_card" };
  if (!src.email) return { ok: false, reason: "no_email" };
  if ((await recentCardEmails(src.email)) > 0) return { ok: false, reason: "too_soon" };
  const email = await sendNowOrQueue({
    ...cardReissuedEmail({ name: src.data.name, memberCode: src.data.memberCode, reason: "Your ID card was updated." }),
    to: src.email, kind: "card_reissued", priority: PRIORITY.transactional,
    attachments: [attachment(memberId, src.data.memberCode)],
  });
  return { ok: true, to: src.email, memberCode: src.data.memberCode, email };
}

export type RegenerateAllResult = { total: number; regenerated: number; failed: number; emailed: number; noEmail: number };

/**
 * Super admin "Regenerate all ID cards": redraw every card holder's card (active +
 * alumni with a member code) with the current data and QR URL, replacing the stored
 * PNG. The verify code is kept, so printed cards keep verifying. Emails the new card
 * (queued, bulk priority, so the daily limit applies) only when `email` is set.
 * Audited once (`id_card.regenerate_all`). Callers check permissions.
 */
export async function regenerateAllCards(actorId: string, { email = false } = {}): Promise<RegenerateAllResult> {
  const admin = createAdminClient();
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from("members").select("id")
      .in("status", ["active", "alumni"]).not("member_code", "is", null)
      .order("id").range(from, from + 999);
    if (error) throw new Error(`[id-card] member list failed: ${error.message}`);
    ids.push(...(data ?? []).map((r) => r.id as string));
    if (!data || data.length < 1000) break;
  }

  const res: RegenerateAllResult = { total: ids.length, regenerated: 0, failed: 0, emailed: 0, noEmail: 0 };
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++]!;
      try {
        const src = await loadSource(id);
        if (!src) continue;
        await generate(id, src);
        res.regenerated++;
        if (!email) continue;
        if (!src.email) { res.noEmail++; continue; }
        await enqueueEmail({
          ...cardReissuedEmail({ name: src.data.name, memberCode: src.data.memberCode, reason: "Your ID card was updated with a corrected QR code." }),
          to: src.email, kind: "card_reissued", priority: PRIORITY.bulk,
          attachments: [attachment(id, src.data.memberCode)],
        });
        res.emailed++;
      } catch (e) {
        res.failed++;
        console.error("[id-card] regenerate all: card failed:", e instanceof Error ? e.message : e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker));
  await logAudit(actorId, "id_card.regenerate_all", { ...res, email }, { table: "members" });
  return res;
}
