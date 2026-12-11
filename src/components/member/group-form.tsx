"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { createGroup, updateGroup } from "@/app/(dashboard)/dashboard/groups/actions";
import { Button } from "@/components/ui/button";
import { groupSchema, type GroupInput } from "@/lib/groups";

const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";
const EMPTY: Required<GroupInput> = { course_code: "", title: "", description: "", discord_url: "" };

/**
 * Start a group (no `group`) or edit one. Collapsed to a button until opened.
 * `discordUrl` is passed separately: clients can't read it from the table.
 */
export function GroupForm({ group }: { group?: { id: string; course_code: string; title: string; description: string | null; discord_url: string | null } }) {
  const router = useRouter();
  const initial = group
    ? { course_code: group.course_code, title: group.title, description: group.description ?? "", discord_url: group.discord_url ?? "" }
    : EMPTY;
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));

  if (!open) {
    return group
      ? <Button variant="outline" onClick={() => { setV(initial); setOpen(true); }}><Pencil aria-hidden /> Edit group</Button>
      : <Button onClick={() => setOpen(true)}><Plus aria-hidden /> Start a group</Button>;
  }
  return (
    <form className="glass grid w-full gap-4 rounded-2xl p-4 sm:grid-cols-[10rem_1fr] sm:p-6" onSubmit={(e) => {
      e.preventDefault();
      const p = groupSchema.safeParse(v);
      if (!p.success) return toast.error(p.error.issues[0]!.message);
      start(async () => {
        if (group) {
          const r = await updateGroup(group.id, v);
          if (!r.ok) { toast.error(r.message); return; }
          toast.success(r.message);
          setOpen(false);
          router.refresh();
        } else {
          const r = await createGroup(v);
          if (!r.ok) { toast.error(r.message); return; }
          toast.success(r.message);
          setV(EMPTY);
          setOpen(false);
          if (r.data) router.push(`/dashboard/groups/${r.data.id}`);
        }
      });
    }}>
      <h2 className="text-lg font-semibold sm:col-span-2">{group ? "Edit group" : "Start a study group"}</h2>
      <div className="space-y-1.5"><label htmlFor="g-code" className="text-sm font-medium">Course code</label>
        <input id="g-code" className={`${field} uppercase`} value={v.course_code} maxLength={15} placeholder="CSE 311" onChange={set("course_code")} required /></div>
      <div className="space-y-1.5"><label htmlFor="g-title" className="text-sm font-medium">Title</label>
        <input id="g-title" className={field} value={v.title} maxLength={100} placeholder="Database Systems: weekly problem sessions" onChange={set("title")} required /></div>
      <div className="space-y-1.5 sm:col-span-2"><label htmlFor="g-desc" className="text-sm font-medium">Description <span className="font-normal text-muted-foreground">(optional)</span></label>
        <textarea id="g-desc" rows={3} maxLength={2000} className={field} value={v.description} placeholder="When you meet, what you cover, who it's for" onChange={set("description")} /></div>
      <div className="space-y-1.5 sm:col-span-2"><label htmlFor="g-discord" className="text-sm font-medium">Discord invite <span className="font-normal text-muted-foreground">(optional, shown to members of the group only)</span></label>
        <input id="g-discord" type="url" className={field} value={v.discord_url} placeholder="https://discord.gg/…" onChange={set("discord_url")} /></div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={pending}>{group ? "Save" : "Create group"}</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
