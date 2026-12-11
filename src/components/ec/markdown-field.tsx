"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";

/** Markdown textarea with a live preview: side by side on wide screens, tabs on narrow ones. */
export function MarkdownField({ label, value, onChange, previewTitle, rows = 12, maxLength = 20000 }: {
  label: string; value: string; onChange: (v: string) => void; previewTitle?: string; rows?: number; maxLength?: number;
}) {
  const id = useId();
  const [tab, setTab] = useState<"write" | "preview">("write");
  // The markdown renderer (marked) loads after the editor appears, keeping it out of the page's first JS.
  const [render, setRender] = useState<((src: string) => string) | null>(null);
  useEffect(() => {
    let live = true;
    import("@/lib/markdown").then((m) => live && setRender(() => m.renderMarkdown));
    return () => { live = false; };
  }, []);
  const html = useMemo(() => (render ? render(value || "*Nothing to preview yet.*") : ""), [render, value]);
  const tabBtn = (t: "write" | "preview", text: string) => (
    <button type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
      className={cn("rounded-md px-3 py-1 text-xs font-medium", tab === t ? "bg-brand-green text-black" : "text-muted-foreground hover:text-foreground")}>{text}</button>
  );
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        <div role="tablist" className="flex gap-1 lg:hidden">{tabBtn("write", "Write")}{tabBtn("preview", "Preview")}</div>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className={cn(tab === "preview" && "hidden lg:block")}>
          <textarea id={id} rows={rows} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)}
            className="block min-h-64 w-full resize-y rounded-lg border border-input bg-background/60 px-3 py-2 font-mono text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
            placeholder={"**Bold**, _italic_, [links](https://…), lists with - and headings with ##"} />
          <p className="mt-1 text-xs text-muted-foreground">Markdown supported. HTML is shown as plain text.</p>
        </div>
        <div className={cn("min-h-64 rounded-lg border border-dashed border-border bg-background/40 p-4", tab === "write" && "hidden lg:block")} aria-label="Preview" data-testid="md-preview">
          {previewTitle && <h3 className="mb-3 font-heading text-lg font-semibold">{previewTitle}</h3>}
          <div className="md-prose" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      </div>
    </div>
  );
}
