import Link from "next/link";
import { CONTACT_EMAIL } from "@/components/legal-page";
import { CtaLink } from "@/components/session-ui";

/** Site-wide footer: Join Us (or Dashboard), privacy, terms and contact. */
export function SiteFooter() {
  const link = "rounded-sm transition-colors hover:text-brand-blue focus-visible:outline-2 focus-visible:outline-ring";
  return (
    <footer className="relative z-10 mx-auto w-full max-w-6xl px-4 pt-6 pb-8">
      <div className="glass flex flex-col items-center justify-between gap-3 rounded-2xl px-6 py-4 text-sm text-muted-foreground sm:flex-row">
        <p>© {new Date().getFullYear()} Data Science Club, Daffodil International University</p>
        <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1">
          <CtaLink className={`${link} font-medium text-foreground`} />
          <Link href="/privacy" className={link}>Privacy</Link>
          <Link href="/terms" className={link}>Terms</Link>
          <a href={`mailto:${CONTACT_EMAIL}`} className={link}>{CONTACT_EMAIL}</a>
        </nav>
      </div>
    </footer>
  );
}
