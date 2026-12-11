import Link from "next/link";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto grid w-full max-w-xl px-4 py-20">
      <section className="glass rounded-2xl p-8 text-center">
        <Compass className="mx-auto size-10 text-muted-foreground" aria-hidden />
        <h1 className="mt-4 text-2xl font-bold">Page not found</h1>
        <p className="mt-2 text-muted-foreground">The link may be old, or the page was moved.</p>
        <Button asChild className="mt-6"><Link href="/">Go home</Link></Button>
      </section>
    </main>
  );
}
