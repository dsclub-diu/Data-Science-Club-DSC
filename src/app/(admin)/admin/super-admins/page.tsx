import { Search } from "lucide-react";
import { SuperAdminManager, type Candidate, type SuperAdmin } from "@/components/admin/super-admin-manager";
import { Button } from "@/components/ui/button";
import { requireRoute } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Super admins" };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireRoute("/admin/super-admins"); // super admin only
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const supabase = await createClient();
  const [{ data: admins, error }, cand] = await Promise.all([
    supabase.rpc("super_admin_list"),
    q.length >= 2 ? supabase.rpc("super_admin_candidates", { p_search: q }) : Promise.resolve({ data: [], error: null }),
  ]);
  if (error) throw new Error(`[super-admins] load failed: ${error.message}`);
  if (cand.error) throw new Error(`[super-admins] search failed: ${cand.error.message}`);

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8">
      <header className="glass rounded-2xl p-6">
        <h1 className="text-3xl font-bold">Super admins</h1>
        <p className="mt-1 text-muted-foreground">
          Super admins pass every permission check and are the only ones who can open Settings and this page. There must always be at least one.
        </p>
      </header>
      <SuperAdminManager admins={(admins ?? []) as SuperAdmin[]} candidates={(cand.data ?? []) as Candidate[]} query={q}
        searchForm={
          <form role="search" action="/admin/super-admins" className="flex gap-2">
            <label htmlFor="sa-q" className="sr-only">Search active members</label>
            <input id="sa-q" name="q" defaultValue={q} minLength={2} placeholder="Name or email of an active member"
              className="w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40" />
            <Button type="submit" variant="outline" aria-label="Search"><Search aria-hidden /></Button>
          </form>
        } />
    </main>
  );
}
