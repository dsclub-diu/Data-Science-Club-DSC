"use client";

import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { shareResource } from "@/app/(dashboard)/dashboard/resources/actions";
import { Button } from "@/components/ui/button";
import { parseTags, RESOURCE_TYPES, resourceSchema, typeLabel, type ResourceType } from "@/lib/resources";

const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

export function ResourceShareForm() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [type, setType] = useState<ResourceType>("article");
  const [tags, setTags] = useState("");
  const [description, setDescription] = useState("");
  const [pending, start] = useTransition();
  if (!open) return <Button onClick={() => setOpen(true)}><Plus aria-hidden /> Share a resource</Button>;
  return (
    <form className="glass grid gap-4 rounded-2xl p-4 sm:grid-cols-2 sm:p-6" onSubmit={(e) => {
      e.preventDefault();
      const input = { title, url, type, tags: parseTags(tags), description };
      const p = resourceSchema.safeParse(input);
      if (!p.success) return toast.error(p.error.issues[0]!.message);
      start(async () => {
        const r = await shareResource(input);
        if (r.ok) { toast.success(r.message); setTitle(""); setUrl(""); setTags(""); setDescription(""); setOpen(false); } else toast.error(r.message);
      });
    }}>
      <h2 className="text-lg font-semibold sm:col-span-2">Share a resource</h2>
      <div className="space-y-1.5"><label htmlFor="r-title" className="text-sm font-medium">Title</label>
        <input id="r-title" className={field} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} required /></div>
      <div className="space-y-1.5"><label htmlFor="r-url" className="text-sm font-medium">Link</label>
        <input id="r-url" type="url" className={field} value={url} placeholder="https://…" onChange={(e) => setUrl(e.target.value)} required /></div>
      <div className="space-y-1.5"><label htmlFor="r-type" className="text-sm font-medium">Type</label>
        <select id="r-type" className={field} value={type} onChange={(e) => setType(e.target.value as ResourceType)}>
          {RESOURCE_TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select></div>
      <div className="space-y-1.5"><label htmlFor="r-tags" className="text-sm font-medium">Tags <span className="font-normal text-muted-foreground">(comma separated)</span></label>
        <input id="r-tags" className={field} value={tags} placeholder="python, statistics" onChange={(e) => setTags(e.target.value)} /></div>
      <div className="space-y-1.5 sm:col-span-2"><label htmlFor="r-desc" className="text-sm font-medium">Why it&apos;s useful <span className="font-normal text-muted-foreground">(optional)</span></label>
        <textarea id="r-desc" rows={2} maxLength={500} className={field} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={pending}>Share</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
