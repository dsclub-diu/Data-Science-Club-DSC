import { PositionsManager, type PositionRow } from "@/components/admin/positions-manager";
import { requireRoute } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Positions" };

export default async function Page() {
  const { access } = await requireRoute("/admin/positions");
  const supabase = await createClient();
  const [{ data: positions, error }, { data: grants }, { data: perms }] = await Promise.all([
    supabase.from("positions").select("id, name, tier, sort_order, equal_to_position_id, max_holders, active").order("tier").order("sort_order").order("name"),
    supabase.from("position_permissions").select("position_id, permission_key"),
    supabase.from("permissions").select("key, description").order("key"),
  ]);
  if (error) throw new Error(`[admin/positions] load failed: ${error.message}`);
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
    </main>
  );
}
