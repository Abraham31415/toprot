import Link from "next/link";

export type NumberedStep = { title: string; text: string; link?: { label: string; href: string } };

/** Steps down the page, each with its number, a title and a sentence or two. */
export function NumberedSteps({ steps }: { steps: NumberedStep[] }) {
  return (
    <ol className="mt-6 space-y-6">
      {steps.map((s, i) => (
        <li key={s.title} className="flex gap-4">
          <span aria-hidden="true" className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">{i + 1}</span>
          <div className="min-w-0 pt-0.5">
            <h3 className="type-card">{s.title}</h3>
            <p className="type-body mt-1">{s.text}</p>
            {s.link && <Link href={s.link.href} className="mt-1.5 inline-block rounded-sm text-sm font-medium text-primary underline underline-offset-2">{s.link.label}</Link>}
          </div>
        </li>
      ))}
    </ol>
  );
}
