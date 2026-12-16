import { SOCIAL_LINKS } from "@/lib/site";

const PATHS: Record<(typeof SOCIAL_LINKS)[number]["id"], string> = {
  linkedin:
    "M20.45 20.45h-3.56v-5.57c0-1.33-.03-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z",
  x: "M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.4l-5.8-7.58-6.63 7.58H.49l8.6-9.83L0 1.15h7.59l5.24 6.93 6.07-6.93zm-1.29 19.5h2.04L6.48 3.24H4.3l13.31 17.41z",
  facebook:
    "M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.7 4.53-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z",
  youtube:
    "M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.2 3.6-6.2 3.6z",
};

/** Icon links to the ToProt profiles. Each opens in a new tab and is labelled for screen readers. With `labelled`, the name shows beside the icon. */
export function SocialLinks({ className = "", labelled = false }: { className?: string; labelled?: boolean }) {
  return (
    <ul className={`flex flex-wrap items-center gap-3 ${className}`} aria-label="ToProt on social media">
      {SOCIAL_LINKS.map((s) => (
        <li key={s.id}>
          <a
            href={s.href}
            target="_blank"
            rel="noopener noreferrer me"
            aria-label={`ToProt on ${s.label}`}
            title={labelled ? undefined : s.label}
            className={labelled
              ? "inline-flex h-10 items-center gap-2 rounded-control border border-line bg-surface px-3.5 text-sm font-medium text-ink hover:border-primary hover:text-primary"
              : "inline-flex size-9 items-center justify-center rounded-md border border-line text-ink-muted hover:border-primary hover:text-primary"}
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden="true">
              <path d={PATHS[s.id]} />
            </svg>
            {labelled && <span aria-hidden="true">{s.label}</span>}
          </a>
        </li>
      ))}
    </ul>
  );
}
