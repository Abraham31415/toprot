# Search, guides, security and performance

## Calculator pages (search)

- Every calculator has its own page at `/tools/<slug>` with a search title, meta description, canonical URL, Open Graph tags and its own share image (`app/tools/[slug]/opengraph-image.tsx`), `WebApplication` and `BreadcrumbList` structured data, related-calculator links, a "Cite this calculator" box (APA 7 and Vancouver) and a sign-up link. Pages are statically generated and need no login.
- Ten calculators have fuller landing content (when to use, steps, how to read the result, FAQs with `FAQPage` structured data): `sample-size-calculator`, `chi-square-calculator`, `odds-ratio-calculator`, `diagnostic-accuracy-calculator`, `statistical-power-calculator`, and, added in December 2026 from Search Console demand, `relative-risk-calculator`, `design-effect`, `incidence-rate-calculator`, `two-sample-t-test` and `questionnaire-builder`. Their text lives in `src/lib/tools/seo.ts`. To add another, add an entry there; the sitemap, links and tests pick it up.
- Every other calculator page takes its search title from `TOOL_TITLES` in `src/lib/tools/seo.ts` (the task as people search for it, such as "Paired t-Test Calculator with Steps", at most 60 characters). A test fails if a calculator has no title there or in a landing page. The meta description is the calculator's summary plus what the page offers, kept within 160 characters.
- Four calculators changed address for search. The old addresses redirect permanently (308) from `next.config.ts`, and saved calculations keep working because their internal slug did not change. The mapping is in `src/lib/tools/aliases.ts`:
  - `chi-square-test` is now `chi-square-calculator`, and `diagnostic-test-calculator` is now `diagnostic-accuracy-calculator`.
  - `sample-size-proportion` is now `sample-size-calculator`, and `statistical-power-two-proportions` is now `statistical-power-calculator`. The hub pages run exactly these calculators, so two addresses were competing for the same searches and Google indexed the thinner page. A test now fails if two public pages run the same calculator.
- `sample-size-calculator` and `statistical-power-calculator` are hub pages: they run one calculator and link to the others.
- `questionnaire-builder` is the one page here that is not a calculator, and its work goes on inside a project. Its entry in `seo.ts` has two fields that no other entry has: `noun: "builder"`, which the shared headings use ("When to use this builder"), and `study`, which adds "After the questions are written" (web form, public link, dataset, Data Studio, and which plans allow it) and the "Where this fits in your study" part of the feature pages. The builder stays at the top, and both parts come after the help text.
- Questions can be written without an account, but building, exporting and saving a questionnaire need a free one (`requiresAccount` in `src/lib/tools/builders-instruments.ts`). `app/tools/__tests__/tool-page.test.ts` fails if a tool with `requiresAccount` says anywhere on its page, or in its search result, that no account is needed.
- `/calculator` (the study-linked sample size calculator that saves into a protocol) is `noindex, follow` and not in the sitemap, so it does not compete with `/tools/sample-size-calculator` for "sample size calculator". The footer links to the hub.
- The home page carries `WebSite` and `Organization` structured data (site name and logo) next to `SoftwareApplication`, so Google can show "ToProt" as the site name. When ToProt has public profiles (LinkedIn, X, ResearchGate), add them as `sameAs` on the `Organization`.
- Published guides get their own share image (`app/resources/[slug]/opengraph-image.tsx`). Pages that set their own `openGraph` metadata replace the site-wide image, which is why these routes need one (`src/app/__tests__/share-image.test.ts` checks it).
- `sitemap.xml` lists only public, indexable pages. `robots.txt` blocks the signed-in areas and the guide preview.

### Search Console routine

- After a deploy that adds or renames pages, use URL inspection and "Request indexing" for the most important new addresses (Google allows about ten a day).
- Each week, check Pages for "Crawled - currently not indexed" (usually thin or duplicate pages: add landing content or merge them) and Performance for queries with impressions on page 1 or 2 but no clicks (improve that page's title and description).
- December 2026 baseline (first four days of data): 614 impressions, 10 clicks, average position 44; 38 of 73 sitemap pages indexed. Demand seen for relative risk, design effect, incidence rate, t-tests, chi-square and questionnaire building.

### Links from other sites

Search positions for competitive terms ("chi square calculator", position 75 to 90 in December 2026) depend mostly on other sites linking to ToProt. Ways to earn links, roughly in order of effort:

- The "Cite this calculator" box on every calculator page: theses, protocols and papers that cite a calculator link to it.
- Research methods and biostatistics course pages, library guides ("LibGuides") and postgraduate research offices at universities, starting with the medical schools in Uganda and East Africa where ToProt already has users. Offer the free calculators and guides as teaching material.
- Directories of research and statistics software, such as AlternativeTo, Product Hunt and SaaSHub, and lists of free research tools.
- Answers on ResearchGate Q&A and similar forums where a calculator or guide answers the question asked. One relevant link, not promotion.
- Published guides that others can cite: each new guide is a page other sites can link to.

## Feature pages (search)

- Four main features and the AI assistant have a public page of their own, built the same way as the calculator pages: `/features/protocol-builder`, `/features/data-studio`, `/features/dissertation-builder`, `/features/manuscript-builder` and `/features/ai-assistant`. Questionnaire Builder (`/tools/questionnaire-builder`) and Literature Explorer (`/literature`) already had public pages, so they are linked to and not repeated. The Questionnaire Builder's page has the "Where this fits in your study" part too (see "Calculator pages" above).
- `/literature` is the search itself, with the parts of a feature page below it: `src/components/marketing/about-literature.tsx`, with its text in `src/lib/features/literature.ts`. Only visitors see those parts, and someone signed in gets the search alone. The page depends on the sign-in, so it is drawn on every visit, and nothing on it may read a file from disk. The citations and the title of the guide are therefore written out, and `src/lib/features/__tests__/literature.test.ts` compares them with the citation engine and the guide.
- The text is in `src/lib/features/pages.ts`. The route (`app/features/[slug]`) builds the pages statically and gives each one a search title, meta description, canonical URL, Open Graph tags, its own share image, and `WebApplication`, `BreadcrumbList` and `FAQPage` structured data. Any other address under `/features/` is a 404.
- Search titles stay within 60 characters including the " | ToProt" the site adds, and descriptions within 160. To add a page, add an entry there: the sitemap, the link from its section on `/features` and the tests pick it up. Add its address to `PAGES` in `e2e/public.spec.ts` as well.
- Pictures carry these pages, `/features`, `/literature` and the Questionnaire Builder's page, and the text beside them stays short. The pictures are not image files: the site draws them from the app's own code (charts, tables, protocol text, checks, citations, forms), so a change to one of those shows here after the next deploy. The drawings are in `src/components/marketing/features/`, one file for each page.
- The drawings show one made-up study, in `src/lib/features/demo/`. Three things in them are real: the literature search, kept with its date (`demo/search.ts`), the one paper from it that `/literature` follows, as PubMed and OpenAlex described it that day (`demo/paper.ts`), and the 13 published BCG vaccine trials in the meta-analysis (`demo/trials.ts`). The assistant's page also quotes two real abstracts (`demo/assistant.ts`). `demo.test.ts` and `literature.test.ts` in `src/lib/features/__tests__/` check them.
- The homepage draws its pictures the same way (`src/components/marketing/home/`), but it is drawn again every five minutes while the site runs, so it may not read files or run the statistics. The results it shows are written out in `demo/carried.ts` and `demo/pictures.ts`, its counts come from `src/lib/features/numbers.ts`, and `first-screen.test.ts` and `homepage-pictures.test.ts` compare them with what the app itself answers. How its four linked pages move is explained at the top of `motion.ts`.
- `/features` follows the order of a study: find evidence, plan, collect and analyse, write, review. Every feature keeps its anchor (`/features#data-studio`), because other pages link to them. A feature with a page of its own links to it, and the others fold their details. The writing section links to both the Dissertation Builder and the Manuscript Builder.
- No feature stands alone, so every page has a "Where this fits in your study" part: the five stages of a project with the page's own stage marked, what reaches the feature, what it passes on, and the software and file formats it works with. The part is one component, `src/components/marketing/study-fit.tsx`. The stages are in `src/lib/features/stages.ts` and follow `lib/protocol/pathways.ts`. The sign-up buttons say "Start a free project", because each feature works inside one. The assistant belongs to no single stage (`stage: "every"`), so its page marks none and says what it does at each.
- Zotero sync, Google Drive and OneDrive are named only while their server settings exist (`src/lib/features/connections.ts`, also used by `/features`). The pages are built with the site, so switching one on shows after the next deploy.
- Everything on these pages must be true of the app today. `src/lib/features/__tests__/pages.test.ts` compares the names and numbers in the text (statistical methods and the plan each needs, protocol sections, sample size formulas, journals, checklists, chapters) with the lists the app uses, so a change to the app that makes the text wrong fails a test. Limits that live in the database, such as rows or analyses a day, are left to `/pricing`. The one exception is the assistant's page, which names its own request limits: `assistant.test.ts` compares them with the defaults in `lib/assistant/limits.ts`, so change the page as well when `ai_settings` is changed with SQL.
- The answers drawn on the assistant's page are examples written for it, not something the AI said, and each is called an example where it is shown. They go through the assistant's own checks (`demo/assistant.ts`), which decide what stays. The page has no recording, because one would have to show a made-up answer as if it were real.
- The box at the top of the assistant's page is real. It is a plain form that goes to `src/app/ask/route.ts`: a signed-in person lands in the assistant with the question in its box, and anyone else signs up first and then lands there (`/register?next=/assistant?ask=...`). The question is never sent on its own, so opening a link cannot spend credits. An account on the Free plan has one question to the literature, paid from its one-time credits. `assistant_literature_access` in `20270401090000_free_literature_question.sql` decides it. The app's usual hold for a question (its worst case, about 260 credits) is more than a free account is given, so for the free one it holds what the account has, needs at least 120, and stops the run at that amount (`maxHoldMicroUsd` in `src/lib/ai/run.ts`).

## Research guides (resource center)

- Guides live in `src/lib/resources/articles.ts`. All nine are written as **drafts with status `in_review`**. Nothing is published automatically.
- To publish a guide: read it and check every claim and every source against the original, then set `status: "published"`, `reviewedBy` and `reviewedOn` (a date, `YYYY-MM-DD`). A guide appears on the public site, in the sitemap and in search only when it has a published status, a named reviewer, a review date and at least one source. A test enforces this.
- Administrators can read drafts at `/resources/preview/<slug>` (signed in as an administrator). The page is never indexed.
- `/resources` stays out of search results until at least one guide is published.
- The sources in the drafts were written from memory of standard references. **Verify every citation (authors, year, journal, volume, pages) before publishing.**

## Security

- Headers on every route: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`. The `X-Powered-By` header is off. A full script-source CSP (with nonces) is a larger change and is not done.
- Secrets: the browser only ever receives the public Supabase URL and anon key. The service-role key, payment keys, webhook secrets, AI keys and the document service address and secret are read on the server only. Row Level Security protects all user data, and the three storage buckets (PDFs, figures, protocol outputs) are private with owner-based policies, size limits and allowed file types.
- Public routes (`/api/literature/*`, `/api/csl/*`, `/api/health`) have a per-IP limit (`src/lib/rate-limit.ts`). It is best-effort and per server instance, backed by edge caching. Per-user limits for AI and payments are in the database. `/api/health` returns only "up or down", never configuration or error text.

## Document service

The FastAPI service on Render (`service/`) generates protocol documents and runs the sample size engine. Only the frontend's server calls it.

- **Shared secret.** Every request except `GET /health` must carry `X-Toprot-Service-Key: <DOC_SERVICE_SECRET>` (`service/app/auth.py`, constant-time comparison). Missing or wrong key: 401. Secret not set on the service (or shorter than 16 characters): 503 for every request, so a missing setting fails closed. `DOC_SERVICE_ALLOW_UNAUTHENTICATED=1` turns the check off for local development only; never set it on Render.
- **Server-only settings.** The frontend reads `DOC_SERVICE_URL` and `DOC_SERVICE_SECRET` in `frontend/src/lib/doc-service.ts`, used by the document and deviation report server actions, the sample size engine and `/api/health`. Neither is `NEXT_PUBLIC`, so neither reaches the browser. `NEXT_PUBLIC_DOC_SERVICE_URL` is still read as a fallback, with a warning in the logs, so the deploy that ships this keeps working; delete it from Vercel once `DOC_SERVICE_URL` is set.
- **Setting it up.** Generate one secret (for example `python -c "import secrets; print(secrets.token_urlsafe(36))"`). In Render set `DOC_SERVICE_SECRET` to it and redeploy. In Vercel (Production) set `DOC_SERVICE_SECRET` to the same value and `DOC_SERVICE_URL` to the service address, then redeploy. Order matters: if Render gets the secret first, document generation fails until Vercel has it too, so set both within a few minutes, or set Vercel first (an extra header is ignored by the old service).
- **ALLOWED_ORIGINS** (Render): `https://www.toprot.org,https://toprot.org`. Browsers never call the service, so this only narrows what a browser would let another site read. Local default: `http://localhost:3010`.
- **Paid Render plan.** The free plan sleeps after 15 minutes without traffic and takes up to a minute to wake, which shows up as a slow first document or a "may be waking up" health result. For launch use **Starter or above** (always on). `render.yaml` still says `plan: free`, so the Blueprint does not change billing by itself; change the plan in the Render dashboard (or set `plan: starter` in `render.yaml`) when you are ready to pay for it.
- Tests: `service/tests/test_auth.py` (`pip install -r service/requirements-dev.txt`, then `python -m pytest service/tests`), `frontend/src/lib/__tests__/doc-service.test.ts`.

## Performance and reliability

- Added database indexes for the foreign-key columns that real queries use: `supabase/migrations/20261118090000_foreign_key_indexes.sql`. Run the check in that file's header against production again after large data growth.
- The PDF library already caps a user at 100 PDFs; its query now also has a hard limit. The references page loads at most 1,000 references per study and says when a study has more. True server-side pagination of references would need the reference manager's browser-side search, grouping and de-duplication to be rewritten, and is not done.
- Public pages are statically generated. Signed-in pages stream a loading placeholder while their data loads (`loading.tsx`).
- The heavy editor, citation and Word-export code loads only on the pages that use it, not on public calculator pages.
- Error handling: `error.tsx`, `global-error.tsx` and `not-found.tsx` give visitors a friendly page with a reference code, never a stack trace. `src/instrumentation.ts` writes every unhandled server error as one structured log line (route pattern, error type, shortened message, the same reference code).
- AI calls run under hard timeouts and cost guards (`src/lib/ai/run.ts`). Text extraction from PDFs runs inside a server action limited to 60 seconds and 20 MB per file. There is no background job queue; if a long-running job is needed later it belongs in a queue or worker, not a serverless request.

## Not done on purpose

- A global rate limiter shared across instances (needs a shared store such as Redis).
- A full CSP with nonces.
- True pagination of the reference list (see above).
- Image optimisation work: the site has no content images beyond a generated social card.

## Research Toolkit directory (`/tools`)

- The directory is a presentation layer. It changes no calculator, formula, result or address. Each tool's own page keeps its full technical name.
- `src/lib/tools/directory.ts` (server) holds one entry per tool: a short label, a one-line description, a Lucide icon, an optional group and search aliases. `src/lib/tools/directory-core.ts` (shared with the browser) holds the categories, accent colours, search scoring, filtering and address state. The browser never downloads the calculator code.
- To add a calculator: register it as before, then add an entry for its slug in `ENTRIES`. A test fails if a tool has no entry, a label is longer than 28 characters, a description is longer than 70, two tools share a label, or an icon is missing.
- Search matches the short label, the full name, keywords, aliases, description and category. One- and two-letter abbreviations (OR, RR, CI) match only an explicit alias or a tool's initials, so they do not match the English word "or". Filler words are ignored in longer searches.
- The selected category and search are kept in the address (`/tools?category=epidemiology&q=odds`), so links can be shared and browser Back and Forward work. The page first renders every tool, so search engines and keyboard users reach all of them.
- Main navigation: Features, Research Tools, Literature, AI Assistant, Resources, Pricing, with How it works, Examples and Documentation under More. Everything stays reachable from the footer.
