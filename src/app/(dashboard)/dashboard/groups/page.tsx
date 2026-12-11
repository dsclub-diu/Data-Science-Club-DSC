import Link from "next/link";
import { EyeOff, Search, Users } from "lucide-react";
import { joinGroup } from "@/app/(dashboard)/dashboard/groups/actions";
import { ActionButton } from "@/components/action-button";
import { GroupForm } from "@/components/member/group-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireRoute } from "@/lib/auth";
import { cleanGroupSearch, GROUP_COLUMNS, type GroupCard } from "@/lib/groups";
import { getMyMember } from "@/lib/membership-server";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata = { title: "Study groups" };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; mine?: string }> }) {
  const { user, access } = await requireRoute("/dashboard/groups");
  const sp = await searchParams;
  const q = cleanGroupSearch(sp.q ?? "");
  const mine = sp.mine === "1";
  const member = await getMyMember(user.id);
  const isActive = member?.status === "active";
  const canSee = isActive || member?.status === "alumni" || can(access, "groups.manage");
  const canStart = isActive || can(access, "groups.create");
  const moderator = can(access, "groups.manage");

  let groups: GroupCard[] = [];
  if (canSee || canStart) {
    const supabase = await createClient();
    let query = supabase.from("study_group_cards").select(GROUP_COLUMNS).order("course_code").order("created_at", { ascending: false }).limit(300);
    if (q) query = query.or(`course_code.ilike.*${q}*,title.ilike.*${q}*,description.ilike.*${q}*`);
    if (mine) query = query.eq("joined", true);
    const { data, error } = await query;
    if (error) throw new Error(`[groups] load failed: ${error.message}`);
    groups = (data ?? []) as GroupCard[];
  }
  const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";
  const filtered = q || mine;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10">
      <header className="glass flex flex-wrap items-end justify-between gap-4 rounded-2xl p-6 md:p-8">
        <div>
          <h1 className="text-3xl font-bold">Study groups</h1>
          <p className="mt-2 text-muted-foreground">Find classmates taking the same course, or start a group for yours.</p>
        </div>
        {canStart && <GroupForm />}
      </header>

      {!canSee && !canStart ? (
        <section className="glass grid place-items-center rounded-2xl p-12 text-center">
          <Users className="size-10 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold">For members</h2>
          <p className="text-sm text-muted-foreground">Study groups open once your membership is approved.</p>
        </section>
      ) : (
        <>
          <form action="/dashboard/groups" className="glass flex flex-wrap items-end gap-3 rounded-2xl p-4">
            <div className="min-w-56 flex-1 space-y-1">
              <label htmlFor="g-q" className="text-xs font-medium">Search</label>
              <div className="relative">
                <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
                <input id="g-q" name="q" defaultValue={q} placeholder="Course code or title, e.g. CSE 311" className={cn(field, "pl-9")} />
              </div>
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" name="mine" value="1" defaultChecked={mine} className="size-4 accent-brand-green" /> My groups
            </label>
            <Button type="submit">Filter</Button>
            {filtered && <Button asChild variant="ghost"><Link href="/dashboard/groups">Clear</Link></Button>}
          </form>

          {groups.length === 0 ? (
            <section className="glass grid place-items-center rounded-2xl p-12 text-center">
              <Users className="size-10 text-muted-foreground" aria-hidden />
              <h2 className="mt-3 text-lg font-semibold">{filtered ? "No matches" : "No groups yet"}</h2>
              <p className="text-sm text-muted-foreground">{filtered ? "Try another course code." : canStart ? "Start the first one for a course you're taking." : "Check back soon."}</p>
            </section>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {groups.map((g) => (
                <li key={g.id}>
                  <article className="glass flex h-full flex-col rounded-2xl p-5">
                    <div className="flex items-center gap-2 text-xs">
                      <Badge variant="outline" className="border-brand-green/40 bg-brand-green/10 font-mono text-brand-green-ink">{g.course_code}</Badge>
                      {g.status === "hidden" && <Badge variant="secondary"><EyeOff aria-hidden /> Hidden</Badge>}
                      {g.joined && <Badge variant="secondary" className="ml-auto">Joined</Badge>}
                    </div>
                    <h2 className="mt-3 font-semibold"><Link href={`/dashboard/groups/${g.id}`} className="hover:underline">{g.title}</Link></h2>
                    {g.description && <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{g.description}</p>}
                    <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-xs text-muted-foreground">
                      <span>
                        <Users className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
                        {g.member_count} {g.member_count === 1 ? "member" : "members"}
                        {g.creator_name && <> · started by {g.creator_name}</>}
                      </span>
                      {!g.joined && isActive && g.status === "open"
                        ? <ActionButton action={joinGroup.bind(null, g.id)}>Join</ActionButton>
                        : <Button asChild size="sm" variant="ghost"><Link href={`/dashboard/groups/${g.id}`}>Open</Link></Button>}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
          {moderator && <p className="text-center text-xs text-muted-foreground">You can moderate groups (groups.manage): hidden groups are listed for you too.</p>}
        </>
      )}
    </main>
  );
}
