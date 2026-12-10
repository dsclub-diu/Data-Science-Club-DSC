import "server-only";
import { createClient } from "@/lib/supabase/server";

/** One row of public.current_committee() (migration 003). */
export type CommitteeMember = {
  term_id: string;
  term_label: string;
  start_date: string;
  end_date: string | null;
  position_id: string;
  position_name: string;
  tier: number;
  sort_order: number;
  equal_to_position_id: string | null;
  full_name: string | null;
  avatar_url: string | null;
  department: string | null;
  batch: string | null;
};

export type CommitteeTier = { tier: number; members: CommitteeMember[] };

export type Committee =
  | { ok: true; termLabel: string | null; tiers: CommitteeTier[]; count: number }
  | { ok: false };

/**
 * Current committee grouped by tier (1 = most senior), in position order.
 * Vacant positions are omitted. Works for signed-out visitors.
 */
export async function getCurrentCommittee(): Promise<Committee> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("current_committee");
  if (error) {
    console.error("[committee] current_committee() failed:", error.message);
    return { ok: false };
  }
  const rows = (data ?? []) as CommitteeMember[];

  const tiers: CommitteeTier[] = [];
  for (const row of rows) {
    const last = tiers.at(-1);
    if (last?.tier === row.tier) last.members.push(row);
    else tiers.push({ tier: row.tier, members: [row] });
  }

  // Headline term: the label most current terms share (e.g. "2026-27").
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.term_label, (counts.get(r.term_label) ?? 0) + 1);
  const termLabel = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return { ok: true, termLabel, tiers, count: rows.length };
}
