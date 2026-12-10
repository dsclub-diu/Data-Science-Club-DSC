/** Placeholder page frame used while sections are built out. */
export function PageShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10">
      <section className="glass rounded-2xl p-8">
        <h1 className="text-3xl font-bold">{title}</h1>
        {description && <p className="mt-2 text-muted-foreground">{description}</p>}
        {children && <div className="mt-6">{children}</div>}
      </section>
    </main>
  );
}
