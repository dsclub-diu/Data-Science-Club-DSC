import Link from "next/link";
import { CONTACT_EMAIL } from "@/components/legal-page";

/** Site-wide footer: privacy, terms and contact. */
export function SiteFooter() {
  return (
    <footer className="relative z-10 mx-auto w-full max-w-6xl px-4 pt-6 pb-8">
      <div className="glass flex flex-col items-center justify-between gap-3 rounded-2xl px-6 py-4 text-sm text-muted-foreground sm:flex-row">
        <p>© {new Date().getFullYear()} Data Science Club, Daffodil International University</p>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <Link href="/privacy" className="hover:text-foreground hover:underline">Privacy</Link>
          <Link href="/terms" className="hover:text-foreground hover:underline">Terms</Link>
          <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-foreground hover:underline">{CONTACT_EMAIL}</a>
        </nav>
      </div>
    </footer>
  );
}
