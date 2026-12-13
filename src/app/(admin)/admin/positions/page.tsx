import { Search } from "lucide-react";
import { PersonPermissions, type PersonGrant } from "@/components/admin/person-permissions";
import { PositionsManager, type PositionRow } from "@/components/admin/positions-manager";
import type { Candidate } from "@/components/admin/super-admin-manager";
import { Button } from "@/components/ui/button";
import { requireRoute } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Positions" };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { access } = await requireRoute("/admin/positions");
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const supabase = await createClient();
  const [{ data: positions, error }, { data: grants }, { data: perms }] = await Promise.all([
    supabase.from("positions").select("id, name, tier, sort_order, equal_to_position_id, max_holders, active").order("tier").order("sort_order").order("name"),
    supabase.from("position_permissions").select("position_id, permission_key"),
    supabase.from("permissions").select("key, description").order("key"),
  ]);
  if (error) throw new Error(`[admin/positions] load failed: ${error.message}`);
  // Individual grants (029): super admins only.
  const [people, cand] = access.isSuperAdmin
    ? await Promise.all([
        supabase.rpc("person_permission_list"),
        q.length >= 2 ? supabase.rpc("super_admin_candidates", { p_search: q }) : Promise.resolve({ data: [], error: null }),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (people.error) throw new Error(`[admin/positions] grants failed: ${people.error.message}`);
  if (cand.error) throw new Error(`[admin/positions] search failed: ${cand.error.message}`);
  const grantMap: Record<string, string[]> = {};
  for (const g of grants ?? []) (grantMap[g.position_id] ??= []).push(g.permission_key);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <header className="glass rounded-2xl p-6">
        <h1 className="text-3xl font-bold">Positions</h1>
        <p className="mt-1 text-muted-foreground">
          Tier 1 is the most senior. Positions marked “equal to” sit beside that position on the committee tree.
          {access.isSuperAdmin ? " As a super admin you can edit every tier and the permission grid." : " Tier 1–2 positions and permissions are managed by super admins."}
        </p>
      </header>
      <PositionsManager
        positions={(positions ?? []) as PositionRow[]}
        grants={grantMap}
        permissions={(perms ?? []) as { key: string; description: string }[]}
        isSuperAdmin={access.isSuperAdmin}
      />
      {access.isSuperAdmin && (
        <PersonPermissions grants={(people.data ?? []) as PersonGrant[]} candidates={(cand.data ?? []) as Candidate[]}
          permissions={(perms ?? []) as { key: string; description: string }[]} query={q}
          searchForm={
            <form role="search" action="/admin/positions#pp-h" className="flex gap-2">
              <label htmlFor="pp-q" className="sr-only">Search active members</label>
              <input id="pp-q" name="q" defaultValue={q} minLength={2} placeholder="Name or email of an active member"
                className="w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40" />
              <Button type="submit" variant="outline" aria-label="Search"><Search aria-hidden /></Button>
            </form>
          } />
      )}
    </main>
  );
}
