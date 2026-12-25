<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Keep disclaimers off working screens

Standing AI notes, disclaimers and safeguard explanations ("drafted only from…", "not a verdict", "checked against the PDF", "never sent", "check before you submit") do not go on working screens. Write them in the "How AI works in ToProt" section of the Terms page (`src/app/terms/page.tsx`, anchor `#ai`). On screens, the `AiLabel` badge (its Hint links to `/terms#ai`) is enough; how-to text goes behind the `Hint` component. Keep the safeguards themselves working; only the wording moves. Result-specific warnings (numbers not found, points left out, OCR text, errors) and warnings that stop a mistake stay visible.
