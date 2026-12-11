import "server-only";
import { EVENT_TZ } from "@/lib/event-format";
import { createAdminClient } from "@/lib/supabase/server";

/** Today's date (YYYY-MM-DD) in Dhaka: the club's calendar. */
export const dhakaToday = (at = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: EVENT_TZ }).format(at);

/**
 * The member's CURRENT committee positions (active position, term running today
 * in Dhaka), most senior first. Secret key: callers check permissions (or pass
 * the signed-in member's own id).
 */
export async function currentPositions(memberId: string, today = dhakaToday()): Promise<string[]> {
  const admin = createAdminClient();
  const { data: terms, error } = await admin.from("committee_terms")
    .select("position_id, start_date, end_date").eq("member_id", memberId);
  if (error) throw new Error(`[id-card] positions load failed: ${error.message}`);
  const ids = [...new Set((terms ?? [])
    .filter((t) => t.start_date <= today && (t.end_date === null || t.end_date >= today))
    .map((t) => t.position_id as string))];
  if (!ids.length) return [];
  const { data: positions, error: pErr } = await admin.from("positions")
    .select("id, name, tier, sort_order, active").in("id", ids);
  if (pErr) throw new Error(`[id-card] positions load failed: ${pErr.message}`);
  return (positions ?? [])
    .filter((p) => p.active)
    .sort((a, b) => a.tier - b.tier || a.sort_order - b.sort_order)
    .map((p) => p.name as string);
}

/** What the card (and the ID card / verify pages) show: the positions, else "Member" (or "Alumni"). */
export function positionLabels(positions: string[], status: string): string[] {
  if (positions.length) return positions;
  return [status === "alumni" ? "Alumni" : "Member"];
}
