import Link from "next/link";
import { BookOpen, Search } from "lucide-react";
import { deleteResource } from "@/app/(member)/resources/actions";
import { ActionButton } from "@/components/action-button";
import { ResourceCard } from "@/components/member/resource-card";
import { ResourceShareForm } from "@/components/member/resource-share-form";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { getMyMember } from "@/lib/membership-server";
import { can } from "@/lib/permissions";
import { cleanSearch, RESOURCE_COLUMNS, RESOURCE_TYPES, typeLabel, type Resource } from "@/lib/resources";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata = { title: "Resources" };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; tag?: string }> }) {
  const { user, access } = await requireUser();
  const sp = await searchParams;
  const q = cleanSearch(sp.q ?? "");
  const type = (RESOURCE_TYPES as readonly string[]).includes(sp.type ?? "") ? sp.type! : "";
  const tag = cleanSearch(sp.tag ?? "").toLowerCase().replace(/\s/g, "");
  const canShare = can(access, "resources.post");
  const member = await getMyMember(user.id);
  const isMember = member?.status === "active" || member?.status === "alumni";

  const supabase = await createClient();
  let query = supabase.from("resource_feed").select(RESOURCE_COLUMNS).eq("status", "approved").order("created_at", { ascending: false }).limit(200);
  if (type) query = query.eq("type", type);
  if (tag) query = query.contains("tags", [tag]);
  if (q) query = query.or(`title.ilike.*${q}*,description.ilike.*${q}*,tags.cs.{${q.toLowerCase()}}`);
  const [{ data, error }, { data: mineData }] = await Promise.all([
    query,
    supabase.from("resource_feed").select(RESOURCE_COLUMNS).eq("created_by", user.id).neq("status", "approved").order("created_at", { ascending: false }),
  ]);
  if (error) throw new Error(`[resources] load failed: ${error.message}`);
  const items = (data ?? []) as Resource[];
  const mine = (mineData ?? []) as Resource[];
  const href = (p: { q?: string; type?: string; tag?: string }) => {
    const u = new URLSearchParams(Object.entries({ q, type, tag, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/resources${u.size ? `?${u}` : ""}`;
  };
  const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10">
      <header className="glass flex flex-wrap items-end justify-between gap-4 rounded-2xl p-6 md:p-8">
        <div>
          <h1 className="text-3xl font-bold">Resources</h1>
          <p className="mt-2 text-muted-foreground">Courses, papers, datasets and tools picked by club members.</p>
        </div>
        {canShare && <ResourceShareForm />}
      </header>

      {!isMember && !canShare ? (
        <section className="glass grid place-items-center rounded-2xl p-12 text-center">
          <BookOpen className="size-10 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold">For members</h2>
          <p className="text-sm text-muted-foreground">The resource library opens once your membership is approved.</p>
          <Button asChild className="mt-4"><Link href="/join">Join the club</Link></Button>
        </section>
      ) : (
        <>
          {mine.length > 0 && (
            <section aria-labelledby="mine-h" className="space-y-3">
              <h2 id="mine-h" className="text-lg font-semibold">Your submissions</h2>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {mine.map((r) => (
                  <ResourceCard key={r.id} r={r} actions={r.status === "pending" &&
                    <ActionButton action={deleteResource.bind(null, r.id)} confirm="Confirm withdraw" variant="ghost">Withdraw</ActionButton>} />
                ))}
              </div>
            </section>
          )}

          <form action="/resources" className="glass flex flex-wrap items-end gap-3 rounded-2xl p-4">
            <div className="min-w-56 flex-1 space-y-1">
              <label htmlFor="r-q" className="text-xs font-medium">Search</label>
              <div className="relative">
                <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
                <input id="r-q" name="q" defaultValue={q} placeholder="Title, description or tag" className={cn(field, "pl-9")} />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="r-t" className="text-xs font-medium">Type</label>
              <select id="r-t" name="type" defaultValue={type} className={field}>
                <option value="">All types</option>
                {RESOURCE_TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
              </select>
            </div>
            {tag && <input type="hidden" name="tag" value={tag} />}
            <Button type="submit">Filter</Button>
            {(q || type || tag) && <Button asChild variant="ghost"><Link href="/resources">Clear</Link></Button>}
          </form>
          {tag && <p className="text-sm">Tagged <strong>#{tag}</strong> · <Link className="text-brand-blue underline" href={href({ tag: "" })}>remove tag</Link></p>}

          {items.length === 0 ? (
            <section className="glass grid place-items-center rounded-2xl p-12 text-center">
              <BookOpen className="size-10 text-muted-foreground" aria-hidden />
              <h2 className="mt-3 text-lg font-semibold">{q || type || tag ? "No matches" : "No resources yet"}</h2>
              <p className="text-sm text-muted-foreground">{q || type || tag ? "Try a different search." : canShare ? "Be the first to share one." : "Check back soon."}</p>
            </section>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {items.map((r) => <ResourceCard key={r.id} r={r} tagHref={(t) => href({ tag: t })} />)}
            </div>
          )}
        </>
      )}
    </main>
  );
}
