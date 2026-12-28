import Link from "next/link";
import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requireRoute } from "@/lib/auth";
import { formatInstant } from "@/lib/event-format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Audit log" };

const PAGE = 50;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Entry = {
  id: number; created_at: string; actor_id: string | null; actor_name: string | null; actor_email: string | null;
  action: string; target_table: string | null; target_id: string | null; old_data: unknown; new_data: unknown; total: number;
};

/** Changed fields only, for UPDATE rows; otherwise the payload. */
function summary(e: Entry): string {
  const o = e.old_data as Record<string, unknown> | null, n = e.new_data as Record<string, unknown> | null;
  if (o && n) {
    const keys = Object.keys(n).filter((k) => k !== "updated_at" && JSON.stringify(o[k]) !== JSON.stringify(n[k]));
    return keys.slice(0, 6).map((k) => `${k}: ${short(o[k])} → ${short(n[k])}`).join(", ") + (keys.length > 6 ? ", …" : "");
  }
  const d = n ?? o;
  return d ? Object.entries(d).filter(([k]) => !["created_at", "updated_at"].includes(k)).slice(0, 5).map(([k, v]) => `${k}: ${short(v)}`).join(", ") : "";
}
const short = (v: unknown) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s && s.length > 40 ? `${s.slice(0, 40)}…` : String(s); };

export default async function Page({ searchParams }: { searchParams: Promise<{ actor?: string; action?: string; from?: string; to?: string; page?: string }> }) {
  await requireRoute("/admin/audit");
  const sp = await searchParams;
  const actor = (sp.actor ?? "").trim().slice(0, 80);
  const action = (sp.action ?? "").trim().slice(0, 80);
  const from = DATE.test(sp.from ?? "") ? sp.from! : "";
  const to = DATE.test(sp.to ?? "") ? sp.to! : "";
  const page = Math.max(1, Number(sp.page) || 1);

  const supabase = await createClient();
  const [{ data, error }, { data: actions }] = await Promise.all([
    supabase.rpc("audit_feed", { p_actor: actor || null, p_action: action || null, p_from: from || null, p_to: to || null, p_limit: PAGE, p_offset: (page - 1) * PAGE }),
    supabase.rpc("audit_actions"),
  ]);
  if (error) throw new Error(`[admin/audit] load failed: ${error.message}`);
  const rows = (data ?? []) as Entry[];
  const total = rows.length ? Number(rows[0].total) : 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (p: number) => {
    const u = new URLSearchParams({ ...(actor && { actor }), ...(action && { action }), ...(from && { from }), ...(to && { to }) });
    if (p > 1) u.set("page", String(p));
    return `/admin/audit${u.size ? `?${u}` : ""}`;
  };
  const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

  return (
    <main className="mx-auto w-full space-y-6 px-4 py-8">
      <header className="glass rounded-2xl p-6">
        <h1 className="text-3xl font-bold">Audit log</h1>
        <p className="mt-1 text-muted-foreground">Every privileged change, newest first. Entries can&apos;t be edited or deleted. Times are Dhaka time.</p>
      </header>

      <form className="glass grid gap-3 rounded-2xl p-4 sm:grid-cols-2 lg:grid-cols-5" action="/admin/audit">
        <div className="space-y-1"><label htmlFor="f-actor" className="text-xs font-medium">Actor</label>
          <input id="f-actor" name="actor" defaultValue={actor} placeholder="Name, email or “system”" className={field} /></div>
        <div className="space-y-1"><label htmlFor="f-action" className="text-xs font-medium">Action</label>
          <select id="f-action" name="action" defaultValue={action} className={field}>
            <option value="">All actions</option>
            {((actions ?? []) as { action: string }[]).map((a) => <option key={a.action} value={a.action}>{a.action}</option>)}
          </select></div>
        <div className="space-y-1"><label htmlFor="f-from" className="text-xs font-medium">From</label>
          <input id="f-from" type="date" name="from" defaultValue={from} className={field} /></div>
        <div className="space-y-1"><label htmlFor="f-to" className="text-xs font-medium">To</label>
          <input id="f-to" type="date" name="to" defaultValue={to} className={field} /></div>
        <div className="flex items-end gap-2">
          <Button type="submit"><Filter aria-hidden /> Filter</Button>
          {(actor || action || from || to) && <Button asChild variant="ghost"><Link href="/admin/audit">Clear</Link></Button>}
        </div>
      </form>

      {rows.length === 0 ? (
        <p className="glass rounded-2xl p-10 text-center text-muted-foreground">No entries match these filters.</p>
      ) : (
        <section className="glass @container overflow-hidden rounded-2xl">
          <table className="block w-full text-sm @3xl:table @3xl:table-fixed">
            <thead className="hidden text-left text-xs text-muted-foreground @3xl:table-header-group">
              <tr className="border-b border-border/60">
                <th className="w-48 px-4 py-3 font-medium">When</th><th className="w-[22%] px-3 py-3 font-medium">Who</th>
                <th className="w-[22%] px-3 py-3 font-medium">Action</th><th className="px-3 py-3 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="block @3xl:table-row-group">
              {rows.map((e) => (
                <tr key={e.id} className="block space-y-1.5 border-b border-border/40 p-4 align-top last:border-0 @3xl:table-row">
                  <td className="block text-muted-foreground @3xl:table-cell @3xl:px-4 @3xl:py-2.5">{formatInstant(e.created_at)}</td>
                  <td className="block break-words @3xl:table-cell @3xl:px-3 @3xl:py-2.5">{e.actor_id ? <>{e.actor_name ?? "—"}<br /><span className="text-xs text-muted-foreground">{e.actor_email}</span></> : <span className="text-muted-foreground">System</span>}</td>
                  <td className="block break-words @3xl:table-cell @3xl:px-3 @3xl:py-2.5"><code className="rounded bg-muted px-1.5 py-0.5 text-xs">{e.action}</code>{e.target_table && <p className="mt-1 text-xs text-muted-foreground">{e.target_table}</p>}</td>
                  <td className="block text-xs break-words text-muted-foreground @3xl:table-cell @3xl:px-3 @3xl:py-2.5">{summary(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-center gap-2 text-sm">
          {page > 1 && <Button asChild variant="outline" size="sm"><Link href={qs(page - 1)}>Newer</Link></Button>}
          <span className="text-muted-foreground">Page {page} of {pages} · {total} entries</span>
          {page < pages && <Button asChild variant="outline" size="sm"><Link href={qs(page + 1)}>Older</Link></Button>}
        </nav>
      )}
    </main>
  );
}
