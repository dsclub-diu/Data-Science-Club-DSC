"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export { PageSkeleton } from "@/components/page-skeleton";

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
