interface PlaceholderPageProps {
  title: string;
}

export function PlaceholderPage({ title }: PlaceholderPageProps) {
  return (
    <section className="rounded-lg border border-dashed p-6">
      <h1 className="text-lg font-medium">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Module initialized. Implementation pending.
      </p>
    </section>
  );
}
