"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Generic page skeleton used by loading.tsx files (header panel + a few cards). */
export function PageSkeleton({ cards = 3, width = "max-w-6xl" }: { cards?: number; width?: string }) {
  return (
    <main className={`mx-auto w-full ${width} space-y-6 px-4 py-10`} aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="glass animate-pulse rounded-2xl p-6 md:p-8 motion-reduce:animate-none">
        <div className="h-8 w-48 rounded-lg bg-muted" />
        <div className="mt-4 h-4 w-full max-w-md rounded bg-muted" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }, (_, i) => (
          <div key={i} className="glass h-40 animate-pulse rounded-2xl p-5 motion-reduce:animate-none">
            <div className="h-4 w-24 rounded bg-muted" /><div className="mt-4 h-5 w-3/4 rounded bg-muted" /><div className="mt-3 h-4 w-1/2 rounded bg-muted" />
          </div>
        ))}
      </div>
    </main>
  );
}

/** Body of every error.tsx: friendly message, retry, and a way home. Details go to the console only. */
export function RouteError({ error, reset, home = "/" }: { error: Error & { digest?: string }; reset: () => void; home?: string }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="mx-auto grid w-full max-w-xl px-4 py-20">
      <section role="alert" className="glass rounded-2xl p-8 text-center">
        <AlertTriangle className="mx-auto size-10 text-destructive" aria-hidden />
        <h1 className="mt-4 text-2xl font-bold">Something went wrong</h1>
        <p className="mt-2 text-muted-foreground">This page couldn&apos;t load. Try again; if it keeps happening, tell the club&apos;s tech team.</p>
        {error.digest && <p className="mt-2 font-mono text-xs text-muted-foreground">Ref: {error.digest}</p>}
        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={reset}><RotateCcw aria-hidden /> Try again</Button>
          <Button asChild variant="outline"><Link href={home}>Go back</Link></Button>
        </div>
      </section>
    </main>
  );
}
