import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, MessageCircle, Users } from "lucide-react";
import { deleteGroup, joinGroup, leaveGroup, removeGroupMember, setGroupHidden } from "@/app/(dashboard)/dashboard/groups/actions";
import { ActionButton } from "@/components/action-button";
import { GroupForm } from "@/components/member/group-form";
import { PersonAvatar } from "@/components/person-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireRoute } from "@/lib/auth";
import { formatDay } from "@/lib/event-format";
import { GROUP_COLUMNS, type GroupCard, type RosterRow } from "@/lib/groups";
import { getMyMember } from "@/lib/membership-server";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;

/** One lookup per request, shared by the tab title and the page (RLS decides visibility). */
const getGroup = cache(async (id: string) => {
  const supabase = await createClient();
  const { data } = await supabase.from("study_group_cards").select(GROUP_COLUMNS).eq("id", id).maybeSingle<GroupCard>();
  return data;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return { title: "Study group" };
  const g = await getGroup(id);
  return { title: g ? `${g.course_code}: ${g.title}` : "Study group" };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { user, access } = await requireRoute("/dashboard/groups");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [g, supabase] = await Promise.all([getGroup(id), createClient()]);
  if (!g) notFound(); // RLS: not visible to this person (or doesn't exist)

  const [{ data: rosterData, error: rosterErr }, { data: invite }, member] = await Promise.all([
    supabase.rpc("study_group_roster", { p_group: id }),
    supabase.rpc("study_group_invite", { p_group: id }),
    getMyMember(user.id),
  ]);
  if (rosterErr) throw new Error(`[groups] roster failed: ${rosterErr.message}`);
  const roster = (rosterData ?? []) as RosterRow[];
  const moderator = can(access, "groups.manage");
  const isCreator = g.created_by === user.id;
  const canEdit = isCreator || moderator;
  const canJoin = !g.joined && g.status === "open" && member?.status === "active";

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-10">
      <Link href="/dashboard/groups" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All study groups
      </Link>

      <header className="glass space-y-4 rounded-2xl p-6 md:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="border-brand-green/40 bg-brand-green/10 font-mono text-brand-green-ink">{g.course_code}</Badge>
          {g.status === "hidden" && <Badge variant="secondary"><EyeOff aria-hidden /> Hidden by a moderator</Badge>}
        </div>
        <h1 className="text-3xl font-bold">{g.title}</h1>
        {g.description && <p className="whitespace-pre-line text-muted-foreground">{g.description}</p>}
        <p className="text-sm text-muted-foreground">
          {g.creator_name ? `Started by ${g.creator_name} · ` : ""}{formatDay(g.created_at)} · {g.member_count} {g.member_count === 1 ? "member" : "members"}
        </p>
        <div className="flex flex-wrap gap-2">
          {canJoin && <ActionButton action={joinGroup.bind(null, g.id)} variant="default" size="default">Join group</ActionButton>}
          {invite && (
            <Button asChild className="bg-brand-blue text-white hover:bg-brand-blue/90">
              <a href={invite} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden /> Open Discord</a>
            </Button>
          )}
          {g.joined && <ActionButton action={leaveGroup.bind(null, g.id)} confirm="Confirm leave" size="default">Leave group</ActionButton>}
          {!g.joined && !canJoin && member?.status !== "active" && (
            <p className="text-sm text-muted-foreground">Only active members can join groups.</p>
          )}
        </div>
      </header>

      {canEdit && (
        <section aria-label="Manage group" className="flex flex-wrap items-start gap-2">
          <GroupForm group={{ id: g.id, course_code: g.course_code, title: g.title, description: g.description, discord_url: (invite as string | null) ?? null }} />
          {moderator && (
            <ActionButton action={setGroupHidden.bind(null, g.id, g.status === "open")} size="default">
              {g.status === "open" ? <><EyeOff aria-hidden /> Hide</> : <><Eye aria-hidden /> Unhide</>}
            </ActionButton>
          )}
          <ActionButton action={deleteGroup.bind(null, g.id)} confirm="Confirm delete group" size="default" variant="ghost">Delete group</ActionButton>
        </section>
      )}

      <section aria-labelledby="members-h" className="glass rounded-2xl p-6">
        <h2 id="members-h" className="flex items-center gap-2 text-lg font-semibold"><Users className="size-5" aria-hidden /> Members</h2>
        {roster.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">Nobody here yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border/50">
            {roster.map((m) => (
              <li key={m.member_id} className="flex items-center gap-3 py-3">
                <PersonAvatar name={m.full_name} src={m.avatar_url} className="size-9" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {m.full_name ?? "Member"}
                    {m.member_id === user.id && <span className="text-muted-foreground"> (you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[m.department, m.batch && `batch ${m.batch}`].filter(Boolean).join(" · ") || " "}
                  </p>
                </div>
                {m.is_creator && <Badge variant="outline" className="border-brand-blue/40 text-brand-blue">Creator</Badge>}
                {canEdit && m.member_id !== user.id && (
                  <ActionButton action={removeGroupMember.bind(null, g.id, m.member_id)} confirm="Confirm remove" variant="ghost">Remove</ActionButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
