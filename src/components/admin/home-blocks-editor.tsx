"use client";

import { useState, useTransition } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { saveHomeBlock } from "@/app/(admin)/admin/content/actions";
import { MarkdownField } from "@/components/ec/markdown-field";
import { Button } from "@/components/ui/button";

const LABELS: Record<string, string> = { about: "About section (next to the live counts)", join_cta: "Join call-to-action (bottom of the home page)" };

export function HomeBlocksEditor({ blocks }: { blocks: { id: string; title: string; body: string }[] }) {
  return <div className="space-y-6">{blocks.map((b) => <Block key={b.id} b={b} />)}</div>;
}

function Block({ b }: { b: { id: string; title: string; body: string } }) {
  const [title, setTitle] = useState(b.title);
  const [body, setBody] = useState(b.body);
  const [pending, start] = useTransition();
  return (
    <form className="glass space-y-4 rounded-2xl p-4 sm:p-6" aria-label={LABELS[b.id] ?? b.id} onSubmit={(e) => {
      e.preventDefault();
      start(async () => { const r = await saveHomeBlock(b.id, { title, body }); if (r.ok) toast.success(r.message); else toast.error(r.message); });
    }}>
      <h2 className="text-lg font-semibold">{LABELS[b.id] ?? b.id}</h2>
      <div className="space-y-1.5">
        <label htmlFor={`hb-${b.id}`} className="text-sm font-medium">Heading</label>
        <input id={`hb-${b.id}`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} required
          className="w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40" />
      </div>
      <MarkdownField label="Text" value={body} onChange={setBody} previewTitle={title} rows={6} maxLength={4000} />
      <Button type="submit" disabled={pending || (title === b.title && body === b.body)}><Save aria-hidden /> Save</Button>
    </form>
  );
}
