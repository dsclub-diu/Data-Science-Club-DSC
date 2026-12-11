/** Frame for the short plain-language policy pages (/privacy, /terms). */
export const CONTACT_EMAIL = "dsclub@diu.edu.bd";
export const POLICY_UPDATED = "11 December 2026";

export function LegalPage({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <main className="relative z-10 mx-auto w-full max-w-3xl space-y-6 px-4 py-10">
      <header className="glass rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold">{title}</h1>
        <p className="mt-2 text-muted-foreground">{intro}</p>
        <p className="mt-3 text-xs text-muted-foreground">Last updated {POLICY_UPDATED}</p>
      </header>
      <article className="glass space-y-6 rounded-2xl p-6 leading-relaxed md:p-8 [&_h2]:font-heading [&_h2]:text-xl [&_h2]:font-semibold [&_li]:mt-1 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_a]:text-brand-blue [&_a]:underline [&_a]:underline-offset-2 dark:[&_a]:text-[#5B9BFF]">
        {children}
      </article>
    </main>
  );
}

export const Mail = ({ subject }: { subject?: string }) => (
  <a href={`mailto:${CONTACT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`}>{CONTACT_EMAIL}</a>
);
