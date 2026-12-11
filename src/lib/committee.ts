import "server-only";
import { createPublicClient, publicCached } from "@/lib/public-cache";

/** One row of public.current_committee() / committee_by_term() (migration 010). Public fields only. */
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
  /** Tree row: the tier of the position this one is "equal to", else its own tier. */
  row_tier: number;
  row_order: number;
  full_name: string | null;
  avatar_url: string | null;
  /** NULL unless the person made it public (profiles.show_*). */
  department: string | null;
  batch: string | null;
  email: string | null;
  linkedin: string | null;
  phone: string | null;
};

export type CommitteeRow = { tier: number; members: CommitteeMember[] };

export type Committee =
  | { ok: true; termLabel: string | null; rows: CommitteeRow[]; count: number }
  | { ok: false };

export type PastTerm = { term_label: string; start_date: string; end_date: string | null; people: number };

function group(rows: CommitteeMember[]): CommitteeRow[] {
  const out: CommitteeRow[] = [];
  for (const r of [...rows].sort((a, b) => a.row_tier - b.row_tier || a.row_order - b.row_order)) {
    const last = out.at(-1);
    if (last?.tier === r.row_tier) last.members.push(r);
    else out.push({ tier: r.row_tier, members: [r] });
  }
  return out;
}

const loadCommitteeRows = publicCached(async (termLabel: string | null) => {
  const supabase = createPublicClient();
  const { data, error } = termLabel
    ? await supabase.rpc("committee_by_term", { p_term_label: termLabel })
    : await supabase.rpc("current_committee");
  if (error) throw new Error(`[committee] load failed: ${error.message}`);
  return (data ?? []) as CommitteeMember[];
}, "committee-rows", ["committee", "home"]);

/**
 * Committee tree rows (row 1 = most senior). `termLabel` null = current
 * committee. Vacant positions are omitted. Same for every visitor; cached.
 */
export async function getCommittee(termLabel: string | null = null): Promise<Committee> {
  let rows: CommitteeMember[];
  try {
    rows = await loadCommitteeRows(termLabel);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return { ok: false };
  }
  // Headline term: the label most rows share (e.g. "2026-27").
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.term_label, (counts.get(r.term_label) ?? 0) + 1);
  const label = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { ok: true, termLabel: label, rows: group(rows), count: rows.length };
}

const loadPastTerms = publicCached(async () => {
  const { data, error } = await createPublicClient().rpc("past_committee_terms");
  if (error) throw new Error(`[committee] past terms failed: ${error.message}`);
  return (data ?? []) as PastTerm[];
}, "past-terms", ["committee"]);

/** Past committees (no current term in them), newest first. */
export async function getPastTerms(): Promise<PastTerm[]> {
  try {
    return await loadPastTerms();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return [];
  }
}
