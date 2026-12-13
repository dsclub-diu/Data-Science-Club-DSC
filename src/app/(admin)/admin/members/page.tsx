import { Download, Search } from "lucide-react";
import { MemberTable, type DirectoryRow } from "@/components/admin/member-table";
import { RegenerateAllCards } from "@/components/admin/regenerate-all-cards";
import { Button } from "@/components/ui/button";
import { requireRoute } from "@/lib/auth";
import { MEMBER_STATUSES } from "@/lib/membership";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata = { title: "Members" };
// "Regenerate all ID cards" draws every card in one action.
export const maxDuration = 300;

const PAGE = 50;
// "committee" isn't a status: members who currently hold a committee position (?role=committee).
const TABS = [["all", "All"], ["active", "Active"], ["alumni", "Alumni"], ["committee", "Committee"], ["pending", "Pending"], ["suspended", "Suspended"], ["rejected", "Rejected"]] as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string; role?: string; sort?: string }> }) {
  const { access } = await requireRoute("/admin/members");
  const sp = await searchParams;
  const status = (MEMBER_STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status! : null;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const role = !status && sp.role === "committee" ? "committee" : null;
  const sort = sp.sort === "role" ? "role" : null;
  const page = Math.max(1, Number(sp.page) || 1);
  const canView = can(access, "members.view");

  let rows: DirectoryRow[] = [];
  let counts: Record<string, number> = {};
  if (canView) {
    const supabase = await createClient();
    const [{ data, error }, { data: c }] = await Promise.all([
      supabase.rpc("member_directory", { p_status: status, p_search: q || null, p_limit: PAGE, p_offset: (page - 1) * PAGE, p_role: role, p_sort: sort }),
      supabase.rpc("member_status_counts"),
    ]);
    if (error) throw new Error(`[admin/members] load failed: ${error.message}`);
    rows = (data ?? []) as DirectoryRow[];
    counts = Object.fromEntries(((c ?? []) as { status: string; n: number }[]).map((r) => [r.status, Number(r.n)]));
  }
  const total = rows.length ? Number(rows[0].total) : 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const href = (o: { status?: string | null; role?: string | null; sort?: string | null; q?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = o.status === undefined ? status : o.status;
    if (s) p.set("status", s);
    const r = o.role === undefined ? role : o.role;
    if (r && !s) p.set("role", r);
    const so = o.sort === undefined ? sort : o.sort;
    if (so) p.set("sort", so);
    const qq = o.q ?? q;
    if (qq) p.set("q", qq);
    if (o.page && o.page > 1) p.set("page", String(o.page));
    const str = p.toString();
    return `/admin/members${str ? `?${str}` : ""}`;
  };
  const exportHref = `/admin/members/export?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}) })}`;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <header className="glass flex flex-wrap items-end justify-between gap-4 rounded-2xl p-6">
        <div>
          <h1 className="text-3xl font-bold">Members</h1>
          <p className="mt-1 text-muted-foreground">Search, suspend, and reissue ID cards.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {access.isSuperAdmin && <RegenerateAllCards />}
          {can(access, "members.export") && (
            <Button asChild variant="outline"><a href={exportHref}><Download aria-hidden /> Export CSV</a></Button>
          )}
        </div>
      </header>

      {!canView ? (
        <p className="glass rounded-2xl p-8 text-center text-muted-foreground">You need the members.view permission to list members. You can still export from the button above.</p>
      ) : (
        <>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <nav aria-label="Status" className="relative overflow-x-auto">
              <ul className="glass flex w-max gap-1 rounded-xl p-1">
                {TABS.map(([k, label]) => {
                  const active = k === "committee" ? role === "committee" : (k === "all" ? null : k) === status && !role;
                  const n = k === "all" ? MEMBER_STATUSES.reduce((a, st) => a + (counts[st] ?? 0), 0) : counts[k] ?? 0;
                  const to = k === "committee" ? href({ status: null, role: "committee", page: 1 }) : href({ status: k === "all" ? null : k, role: null, page: 1 });
                  return (
                    <li key={k}>
                      {/* Plain link (full load): client-side navigation to the same page with only a new
                          query sometimes never commits here (seen before these tabs existed, e.g. on /admin/audit). */}
                      <a href={to} aria-current={active ? "page" : undefined}
                        className={cn("flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm whitespace-nowrap", active ? "bg-brand-green font-medium text-black" : "text-muted-foreground hover:bg-accent")}>
                        {label} <span className={cn("rounded-full px-1.5 text-xs", active ? "bg-black/15" : "bg-muted")}>{n}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <form role="search" action="/admin/members" className="flex gap-2">
              {status && <input type="hidden" name="status" value={status} />}
              {role && <input type="hidden" name="role" value={role} />}
              {sort && <input type="hidden" name="sort" value={sort} />}
              <label htmlFor="member-q" className="sr-only">Search members</label>
              <input id="member-q" name="q" defaultValue={q} placeholder="Name, email, student ID, code, TrxID"
                className="w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40 md:w-80" />
              <Button type="submit" variant="outline" aria-label="Search"><Search aria-hidden /></Button>
            </form>
          </div>

          {rows.length === 0 ? (
            <p className="glass rounded-2xl p-10 text-center text-muted-foreground">{q ? `No members match “${q}”.` : "No members here yet."}</p>
          ) : (
            <MemberTable rows={rows} canEdit={can(access, "members.edit")} canExport={can(access, "members.export")}
              roleSort={{ href: href({ sort: sort ? null : "role", page: 1 }), active: !!sort }} />
          )}

          {pages > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-center gap-2 text-sm">
              {page > 1 && <Button asChild variant="outline" size="sm"><a href={href({ page: page - 1 })}>Previous</a></Button>}
              <span className="text-muted-foreground">Page {page} of {pages} · {total} members</span>
              {page < pages && <Button asChild variant="outline" size="sm"><a href={href({ page: page + 1 })}>Next</a></Button>}
            </nav>
          )}
        </>
      )}
    </main>
  );
}
