import { CheckCircle2 } from "lucide-react";
import { deleteResource, reviewResource } from "@/app/(dashboard)/dashboard/resources/actions";
import { ActionButton } from "@/components/action-button";
import { ResourceCard } from "@/components/member/resource-card";
import { requireRoute } from "@/lib/auth";
import { RESOURCE_COLUMNS, type Resource } from "@/lib/resources";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Resource review" };

export default async function Page() {
  await requireRoute("/dashboard/moderation");
  const supabase = await createClient();
  const [{ data: pending, error }, { data: recent }] = await Promise.all([
    supabase.from("resource_feed").select(RESOURCE_COLUMNS).eq("status", "pending").order("created_at"),
    supabase.from("resource_feed").select(RESOURCE_COLUMNS).neq("status", "pending").order("created_at", { ascending: false }).limit(30),
  ]);
  if (error) throw new Error(`[ec/resources] load failed: ${error.message}`);
  const queue = (pending ?? []) as Resource[];

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10">
      <header className="glass rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold">Resource review</h1>
        <p className="mt-2 text-muted-foreground">Approve links members shared before they appear in the library. Check that the link works and is relevant.</p>
        <p className="mt-3 text-sm"><span className="font-semibold">{queue.length}</span> waiting</p>
      </header>
      {queue.length === 0 ? (
        <section className="glass grid place-items-center rounded-2xl p-12 text-center">
          <CheckCircle2 className="size-10 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold">All caught up</h2>
          <p className="text-sm text-muted-foreground">No resources are waiting for review.</p>
        </section>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {queue.map((r) => (
            <ResourceCard key={r.id} r={r} actions={
              <span className="flex gap-1">
                <ActionButton action={reviewResource.bind(null, r.id, "rejected")} variant="ghost">Reject</ActionButton>
                <ActionButton action={reviewResource.bind(null, r.id, "approved")} variant="default">Approve</ActionButton>
              </span>} />
          ))}
        </div>
      )}
      {(recent ?? []).length > 0 && (
        <section aria-labelledby="recent-h" className="space-y-3">
          <h2 id="recent-h" className="text-lg font-semibold">Recently reviewed</h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {((recent ?? []) as Resource[]).map((r) => (
              <ResourceCard key={r.id} r={r} actions={<ActionButton action={deleteResource.bind(null, r.id)} confirm="Confirm delete" variant="ghost">Delete</ActionButton>} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
