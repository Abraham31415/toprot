# Launch checklist

What has to be done in dashboards before ToProt takes real users and real money. Nothing here can be done from the repository: each step
is a setting in Vercel, Supabase, Render, Dodo or a monitoring service. Work through it in order, tick each box, and write down who did it
and when.

Status words used below:

- **Verified**: checked by running the code or the tests in this repository.
- **Not verified**: written from the code and the docs, but nobody has seen it work against the real service yet. Check it yourself.

Written on 2026-12-01 from the code on `master` as of pull request #24.

## Done on 2026-12-01

Done in the dashboards with the owner's approval, each step checked afterwards:

- **Supabase production:** migrations `20261201090000` to `20261209090000` applied in the SQL editor, each file in its own transaction.
  A read-only check afterwards confirmed every migration's tables, columns, functions and constraints, row level security on the five
  new tables, and no overspent balances. The project is on the Free plan, which has no backups, so before applying, the rows and functions
  the migrations change were saved to `toprot-prod-snapshot-2026-12-01.json` and `toprot-prod-functions-2026-12-01.sql` (kept outside
  the repository; the function copies were checked against production by md5).
- **Dodo test mode:** created Toprot Pro (Annual) $79.90 a year and the Mini, Standard, Boost and Power packs; archived the three old packs
  ($4.99, $9.99, $16.99); production now maps these test ids (below). The existing test webhook
  (`https://toprot.vercel.app/api/billing/dodo-webhook`, every event type) already delivers with HTTP 200, so no second endpoint was added.
- **Dodo live mode:** the same five products copied from test mode and the three old live packs archived. Production is **not** mapped to
  the live ids yet; that happens at go-live (SQL below).

Still open from this list: `DOC_SERVICE_URL` and `DOC_SERVICE_SECRET` in Vercel (reading the current URL needs the owner's two-step
code), everything in sections 4 to 9, and the live switch in section 3.

### Dodo product ids

| Product | Test id | Live id (mapped in production since 2026-12-04) |
|---|---|---|
| Toprot Pro, monthly $7.99 | `pdt_0NrjMPXbEiMd0NENiQ8ih` | `pdt_0NrivYgaFmYkPudGDGrdO` |
| Toprot Pro (Annual), $79.90 | `pdt_0Nt8FRT6qKKetv2Tcyg3Q` | `pdt_0Nt8GDdOtEkOxVQMBLGGh` |
| Mini: 500 credits, $2.99 | `pdt_0Nt8ER0Bj6ytr1Z9VqhP1` | `pdt_0Nt8GN07qEwdjVSmVyNhn` |
| Standard: 2,000 credits, $9.99 | `pdt_0Nt8Eri7S3w8cAC75V0VX` | `pdt_0Nt8GL1U3ZUFQQbi5Cdjq` |
| Boost: 5,000 credits, $22.99 | `pdt_0Nt8F1qevhRGTJmK2ikjw` | `pdt_0Nt8GImx5ccz2e6kWohwn` |
| Power: 10,000 credits, $42.99 | `pdt_0Nt8FB7LBCvvFr6nhdIG5` | `pdt_0Nt8GGcdZNqieqVFaslLj` |
| Toprot Advanced, monthly $15.99 | none | `pdt_0NtNSF1hrNXkouh9biubl` (mapped and plan active since 2026-12-04) |
| Toprot Advanced (annual), $159.90 | none | `pdt_0NtNRwqvvfmD6WPwb25xf` (mapped and plan active since 2026-12-04) |
| Toprot Teams, monthly $29.99 (3 seats) | none | `pdt_0NtP0vZ44hXQjJWFTrJEv` (`plan/team`; mapped and plan active since 2026-12-05) |
| Extra seat add-on, $6.00 a month (attached to Toprot Teams) | none | `adn_0NtP0dcrim6yn6VINl2JY` (`addon/team_seat`; mapped 2026-12-05) |
| Extra seat (rest of this period), one-time $6.00 | none | `pdt_0NtP19JVIqvSYpJf9TzE5` (`plan/team_seat`; mapped 2026-12-05) |

At go-live, run this in the Supabase SQL editor at the same time as switching Vercel to the live key (product ids are not secret):

```sql
insert into public.billing_provider_products (provider, kind, product_key, product_id) values
  ('dodo', 'plan', 'pro', 'pdt_0NrivYgaFmYkPudGDGrdO'),
  ('dodo', 'plan_annual', 'pro', 'pdt_0Nt8GDdOtEkOxVQMBLGGh'),
  ('dodo', 'pack', 'mini_500', 'pdt_0Nt8GN07qEwdjVSmVyNhn'),
  ('dodo', 'pack', 'standard_2000', 'pdt_0Nt8GL1U3ZUFQQbi5Cdjq'),
  ('dodo', 'pack', 'boost_5000', 'pdt_0Nt8GImx5ccz2e6kWohwn'),
  ('dodo', 'pack', 'power_10000', 'pdt_0Nt8GGcdZNqieqVFaslLj')
on conflict (provider, kind, product_key) do update set product_id = excluded.product_id;
```

---

## 1. Vercel environment variables

Project settings > Environment Variables. Set Production values first. After any change, redeploy: Vercel only reads variables at build
and start time.

### Required in Production

| Variable | What it is | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Public by design. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key | Public by design; row level security protects the data. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key | Server only. Never prefix with `NEXT_PUBLIC_`. |
| `NEXT_PUBLIC_SITE_URL` | `https://www.toprot.org` | Used in links and emails. |
| `ANTHROPIC_API_KEY` | AI provider key | Server only. |
| `DOC_SERVICE_URL` | Address of the document service on Render | **New.** Server only. |
| `ORCID_CLIENT_ID`, `ORCID_CLIENT_SECRET` | From ORCID developer tools (public API) | **New, optional.** Server only. Turns on "Link with ORCID" in account settings and "Sign in with ORCID" on the log-in page. Redirect URI: `<site>/auth/orcid/callback`. |
| `SECRETS_KEY` | `openssl rand -base64 32` | **New.** Server only. Seals stored Zotero keys and cloud storage tokens. Keep it the same across deploys; changing it means everyone reconnects. Turns on Zotero sync. |
| `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET` | Google Cloud console: an OAuth client (web) with the Drive API switched on; scope `drive.file` only | **New, optional.** Server only. Turns on "Connect Google Drive" in account settings. Redirect URI: `<site>/account/cloud/callback`. `drive.file` is non-sensitive, so Google's basic verification is enough. Needs `SECRETS_KEY`. |
| `GOOGLE_PICKER_API_KEY`, `GOOGLE_CLOUD_PROJECT_NUMBER` | Google Cloud console: an API key restricted to the Google Picker API and your site address; the project number from the project dashboard | **New, optional.** Server only (handed to the signed-in person's browser when they open the Picker). Needed for "Google Drive" buttons that bring files in. |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | Microsoft Entra app registration for personal and work or school accounts; delegated `Files.ReadWrite`, `User.Read`, `offline_access` | **New, optional.** Server only. Turns on "Connect OneDrive". Redirect URI: `<site>/account/cloud/callback`. Some universities need their IT admin to approve the app. Needs `SECRETS_KEY`. |
| `DOC_SERVICE_SECRET` | Shared secret sent as `X-Toprot-Service-Key` | **New.** Same value as on Render; at least 16 characters. |
| `CRON_SECRET` | Protects `/api/billing/maintenance` and `/api/collab/dispatch` | Vercel cron sends it automatically once set. |
| `DODO_PAYMENTS_API_KEY` | Dodo key (test first, then live) | See section 3. |
| `DODO_PAYMENTS_WEBHOOK_SECRET` | Dodo webhook signing secret (`whsec_...`) | See section 3. |
| `RESEND_API_KEY` | Email sending (notifications, AI alerts) | Without it, emails are skipped and logged. |
| `AI_ADMIN_ALERT_EMAIL`, `AI_ALERT_FROM_EMAIL` | Where AI budget alerts go, and the sender | |

### Recommended

| Variable | What it is |
|---|---|
| `ANALYTICS_SALT` | Salt for the daily anonymous visitor code. |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Contact address shown on the site, for example `support@toprot.org`. |
| `SUPPORT_FROM_EMAIL`, `SUPPORT_INBOUND_SECRET` | The admin support inbox: sender of replies, and the secret shared with the Cloudflare Email Worker. See `docs/ADMIN.md`, Support inbox. |
| `SUPPORT_MAILBOXES`, `BROADCAST_FROM_EMAIL` | Optional: addresses replies may come from (default `support,hello,billing`), and the sender of group email (default `SUPPORT_FROM_EMAIL`). See `docs/ADMIN.md`. |
| `MCP_CONNECTOR_SECRET`, `MCP_CONNECTOR_ADMIN_EMAIL` | Optional: the admin inbox connector for Claude. Off while unset. See `docs/ADMIN.md`, Admin inbox connector. |
| `LITERATURE_MAILTO`, `NCBI_API_KEY`, `OPENALEX_API_KEY` | Polite-pool identification and higher rate limits for literature search. |
| `ANTHROPIC_ADMIN_API_KEY` | Lets the admin console read provider-side usage for reconciliation. |
| `ADMIN_TIMEZONE` | Time zone for admin reports. |

### Only when going live with payments

| Variable | Value |
|---|---|
| `BILLING_LIVE_ENABLED` | `true`. A live Dodo key is refused without it, so a live key cannot be used by accident. |

### Remove

- [ ] **Delete `NEXT_PUBLIC_DOC_SERVICE_URL`** once `DOC_SERVICE_URL` is set and a deploy has succeeded. The app still reads it as a
  fallback and logs `doc_service_env_deprecated` while it exists. Verified: the fallback and the warning are covered by
  `doc-service.test.ts`.
- [ ] Do not set `ADMIN_MFA_REQUIRED=false` in Production.

### Preview deployments

Preview deployments currently return HTTP 500 on every page because the Supabase variables are scoped to Production only.

- [ ] Create a separate Supabase project for previews (do not point previews at production data).
- [ ] Add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` with the **Preview** scope, using
  that project's values.
- [ ] Give Preview a Dodo **test** key only, and never `BILLING_LIVE_ENABLED`.
- [ ] Optionally give Preview its own `DOC_SERVICE_URL` and `DOC_SERVICE_SECRET` (a second Render service), or leave them unset:
  document generation then shows "not configured" in previews.
- [ ] Open a preview URL and confirm the home page and `/login` load. **Not verified.**

---

## 2. Supabase production

### Apply migrations

Apply, in filename order, every migration from `20261201090000` on that is not yet in production (SQL editor, or `supabase db push`
against the production project):

| Migration | Adds |
|---|---|
| `20261201090000_pricing_credits_annual.sql` | Launch prices, annual Pro, credit packs |
| `20261202090000_ds_account_storage.sql` | Data Studio storage caps per account and team |
| `20261203090000_reporting_checklists.sql` | Reporting checklists (STROBE, CONSORT, PRISMA, STARD, CARE) |
| `20261204090000_ds_variable_mappings.sql` | Protocol to Data Studio variable mapping |
| `20261205090000_ds_dataset_links.sql` | Dataset lineage links |
| `20261206090000_project_context.sql` | Shared project context (tab removed; text copied to Discussion by `20270317090000`) |
| `20261207090000_review_tasks.sql` | Tasks from supervisor comments |
| `20261208090000_ai_commit_respects_reservations.sql` | Fix: AI charges no longer take credits another request is holding |
| `20261209090000_consort_2025.sql` | CONSORT 2025 checklist; existing CONSORT marks move to the CONSORT 2010 list |
| `20261212090000_support_inbox.sql` | Support inbox in the admin console (see `docs/ADMIN.md`, Support inbox) |
| `20261213090000_group_email.sql` | Group email, replies from the address written to, the product news choice (see `docs/ADMIN.md`, Group email) |
| `20261214090000_automatic_emails.sql` | Automatic emails (welcome, credit and plan notices, invitations to subscribe), all switched off (see `docs/AUTOMATIC_EMAILS.md`) |
| `20261215090000_billing_plan_change.sql` | Upgrading a renewing plan in place (Pro to Advanced) without cancelling it; refunding an upgrade goes back to the old plan; renewals at the plan Dodo bills (see `docs/billing.md`, Upgrades and cancellation at Dodo). **Applied 2026-12-06** |
| `20261216090000_evidence_and_inline_comments.sql` | Evidence table (`study_evidence`) and comments on manuscript passages (`review_threads.anchor`, `collab_manuscript_threads`). Apply before deploying the code that uses it; the code already live keeps working with it. |
| `20261217090000_search_log_and_screening.sql` | Search log, screening decisions and PRISMA settings (`study_searches`, `reference_screening`, `study_review_settings`). Needs `20261216090000` first. |
| `20261231090000_approval_integrity.sql` | Fix: only a reviewer (supervisor) on the project can be recorded as approving a protocol version or an amendment, and only in their own name. Before this, a project owner could write a supervisor's id as the approver straight through the database API. Safe to apply before or after the code deploy; afterwards run the two checks at the end of the file (expect no rows). Applied 2026-12-09 in the SQL editor. |
| `20261231100000_account_deletion.sql` | Fix: deleting an account (from the new Account settings page or the Supabase dashboard) no longer fails for people who edited a locked protocol, saved a dataset version, created a review task or approved a review. The guards allow only clearing a deleted person's name. Apply before deploying the Account settings page; until then, deleting such an account fails and changes nothing. Applied 2026-12-09 in the SQL editor. |

- [x] Before applying, check which of these are already there: `select * from supabase_migrations.schema_migrations order by version desc limit 20;`
  (if migrations were run by hand, check for the tables instead).
- [x] Take a backup first (Database > Backups) or confirm point-in-time recovery is on. The Free plan has none; a targeted snapshot was taken instead (see "Done on 2026-12-01").
- [x] Before and after `20261208090000`, check for overspent balances: `select count(*) from ai_credit_periods where used_mcr > allowance_mcr;` and `select count(*) from ai_credit_lots where used_mcr > credits_mcr;`. Rows from before the fix are left as they are.
- [ ] After applying, run the Database Linter (Advisors > Security) and confirm no new table is listed without row level security.
- [x] `20261215090000_billing_plan_change.sql` applied 2026-12-06 in the SQL editor, in one transaction, before its code was deployed (the
  code already live keeps working: its three-argument renewal call still resolves). Before: the three billing functions it replaces
  matched the repository apart from whitespace (md5 of the function bodies with whitespace removed), and copies were saved to
  `toprot-prod-functions-2026-12-06.sql` (outside the repository). The text run was checked against the file by SHA-256. After: all five
  functions match a scratch build of the repository by md5, only `service_role` can execute them, and two calls with made-up ids
  returned the expected refusals. It adds no table.

Each of these migrations is tested against a scratch PostgreSQL 18 database with the Supabase shim in the repository, including one test
per row level security policy. **Verified** there; **not verified** against the production project.

### Other Supabase settings

- [ ] Authentication > URL configuration: Site URL `https://www.toprot.org`, redirect URLs for `https://www.toprot.org/**` and `https://toprot.org/**`.
- [ ] Authentication > Multi-factor: TOTP enabled (admin pages require it, see `docs/ADMIN.md`).
- [ ] Make yourself an administrator: `insert into app_admins (user_id) select id from auth.users where email = 'YOUR EMAIL';`
- [ ] Storage: the buckets created by the migrations exist and are private: `ds-data`, `ds-uploads`, `manuscript-figures`,
  `protocol-outputs`, `research-pdfs`, `team-documents`.
- [ ] Auth emails use your own SMTP (Authentication > SMTP) so sign-up emails are not rate limited by the shared sender. **Not verified.**

---

## 3. Dodo Payments (live)

Do all of this in **test mode** first, make the test purchases in step 6, then repeat steps 2 to 5 in live mode.

1. [x] Finish Dodo's business verification and product information for live mode. Done: product, identity and bank verification
   approved; the dashboard shows "Live payments are active" (checked 2026-12-04).
2. [x] Create the products (done in both modes on 2026-12-01). Prices must match the database exactly (a payment below the stored price is rejected):

   | Product | Type | Price (USD) | Map as (`kind`, `product_key`) |
   |---|---|---:|---|
   | Toprot Pro | subscription, monthly | 7.99 | `plan`, `pro` |
   | Toprot Pro (annual) | subscription, yearly | 79.90 | `plan_annual`, `pro` |
   | Mini: 500 credits | one-time | 2.99 | `pack`, `mini_500` |
   | Standard: 2,000 credits | one-time | 9.99 | `pack`, `standard_2000` |
   | Boost: 5,000 credits | one-time | 22.99 | `pack`, `boost_5000` |
   | Power: 10,000 credits | one-time | 42.99 | `pack`, `power_10000` |

3. [x] Map the product ids in Supabase. Done 2026-12-04: production maps the **live** ids (the SQL under "Dodo product ids" above;
   checked with a select afterwards).
4. [x] Webhook: Developer > Webhooks. Live mode already had `https://toprot.vercel.app/api/billing/dodo-webhook` (every event type, created
   2026-11-11); its signing secret is in `DODO_PAYMENTS_WEBHOOK_SECRET` since 2026-12-04, so test-mode deliveries now fail signature checks.
   Original note: Test mode already has one (`https://toprot.vercel.app/api/billing/dodo-webhook`, every event type, delivering).
   In **live** mode add `https://www.toprot.org/api/billing/dodo-webhook` with payment and subscription events and put its signing secret
   into `DODO_PAYMENTS_WEBHOOK_SECRET` when you switch to the live key (each endpoint has its own secret).
5. [x] Set `DODO_PAYMENTS_API_KEY` (live key) and `BILLING_LIVE_ENABLED=true` in Vercel Production, then redeploy. Done 2026-12-04.
   The live key's permissions: Checkout write, Customers write, Payments read, Subscriptions write, Products read; everything else none.
   Checked: `/pricing` shows Pro as "Available", which the app shows only for a live key with the live flag on.
6. [ ] In test mode: one monthly Pro purchase, one annual Pro purchase, one pack purchase, one renewal (Dodo lets you advance a test
   subscription) and one cancellation. Each must show in `/admin/billing` with the right credits. Partly verified: the test webhook log shows test pack purchases and a
   Pro subscription (subscription.active, .renewed and .updated events) delivered to production with HTTP 200 on 12 November. The annual plan and the new packs
   have not been bought yet.
7. [ ] After going live, make one real low-value purchase (the Mini pack) and refund it in Dodo, then record the refund with
   `billing_refund_payment` as described in `docs/billing.md`.

Advanced was switched on on 2026-12-04 and Team on 2026-12-05 (`teams_billing_enabled = 1`, `plans.active` for `team`). Not yet
tested with a real payment: one Teams purchase with more than 3 seats, adding seats, lowering seats, and a refund (see "Teams seats
at Dodo" in `docs/billing.md`).

- [ ] Upgrading and cancelling on `/billing` (pull request #41; its migration is applied). **Not verified** against Dodo. Once deployed:
  upgrade a Pro subscription to Advanced, then check in Dodo the charge, the subscription's product and that the next billing date did not
  move, and in `/admin/billing` the plan and the extra credits. Then cancel the renewal, resume it, and refund the upgrade (see
  "Upgrades and cancellation at Dodo" in `docs/billing.md`).

---

## 4. Document service (Render)

- [ ] Set `DOC_SERVICE_SECRET` on Render to the same value as Vercel, and `ALLOWED_ORIGINS` to `https://www.toprot.org,https://toprot.org`.
  Set Vercel first, then Render, within a few minutes (see `docs/growth-and-hardening.md`).
- [ ] Never set `DOC_SERVICE_ALLOW_UNAUTHENTICATED` on Render.
- [ ] Generate a protocol document and a deviation report from a test project. **Not verified** in production.
- [ ] If the service is on a free Render plan it sleeps when idle; the first document after a pause can take up to a minute. Consider a paid
  instance before launch.

---

## 5. Resources: citation check

Research guides are published only when they pass the gate in `src/lib/resources/guide-core.mjs` (a named reviewer, at least three
sources, every source marked verified, no `[VERIFY]` markers). The build decides whether the Resources section shows guides.

- [ ] For each guide you intend to publish: `cd frontend && npm run guides -- check <slug>`.
- [ ] `npm run guides -- verify-dois <slug>` looks each DOI up at Crossref. Compare every result (title, authors, year, journal) with the
  reference by eye; the script prints what it found and does not decide for you.
- [ ] Check every non-DOI source (books, web pages) by hand.
- [ ] Have a named reviewer read the guide, then `npm run guides -- publish <slug> --reviewer "Name"`, commit and deploy.
- [ ] Reporting checklists: the DOIs for STROBE, CONSORT 2025 (and the replaced CONSORT 2010), PRISMA 2020, STARD 2015 and CARE were checked
  at Crossref on 2026-12-01. The guides "How to choose a study design" and "Reporting guidelines explained" cite CONSORT 2025; the
  draft guide's sources still need the usual review before it is published.

---

## 6. Legal review

None of these pages has had a lawyer's review. **Not verified.**

- [ ] Terms of service and privacy policy (`/terms`, `/privacy`): payments through Dodo as merchant of record, refunds, cancellation at
  the end of the paid period, credit expiry, AI processing by a third-party provider, data retention and deletion.
- [ ] Data protection: Uganda's Data Protection and Privacy Act 2019 (registration with the Personal Data Protection Office if it applies)
  and, for users in the EU or UK, the GDPR. Research data in Data Studio may be health data.
- [ ] The supervision review wording: an approval in ToProt is an internal record, not ethics committee approval (the app already says so).
- [ ] Consent and questionnaire templates: the app says the ethics committee's own requirements come first; confirm that wording.

---

## 7. Uptime monitor

- [ ] Add a monitor (for example UptimeRobot or Better Stack) on `https://www.toprot.org/api/health`, every 5 minutes, alerting by email.
  The route always answers HTTP 200 with JSON such as `{"supabase":{"ok":true,...},"docService":{"ok":true,...}}`, so use a
  **keyword** monitor that alerts when the body contains `"ok":false` (or does not answer at all). It is rate limited to 30 requests a
  minute per address, which a 5-minute monitor never reaches. The route's behaviour is **verified** by `health.test.ts`; the monitor
  itself is **not verified**.
- [ ] Add a second monitor on the document service's own `GET /health` (it needs no secret).
- [x] Support inbox (2026-12-06): the Cloudflare Email Worker is deployed and the `support@toprot.org` routing rule points at it. A test
  email from another account arrived in Gmail and in `/admin/inbox`, and the reply from the console arrived in the sender's inbox.
- [x] Route `hello@` and `billing@` to the same Worker (2026-12-06). Still to check: a reply to each goes out from that address.
- [x] Group email (2026-12-06): migration applied, a test copy and a real send to one person were accepted by Resend. Still to check: the unsubscribe link and Gmail's own "Unsubscribe" turn off product news for that person. Snapshot, quota,
  retry, cancel and unsubscribe rules are **verified** by tests; a real batch delivery through Resend is **not verified**.
- [ ] Automatic emails: apply `20261214090000_automatic_emails.sql`, then in `/admin/automatic-email` read each email, send yourself a test
  and switch on the ones you want. Who-gets-what, once-only, one-a-day, quota and unsubscribe rules are **verified** by tests against the
  real schema; real deliveries are **not verified** until the first ones go out (check "Recently sent" on each email's page).
- [ ] Confirm the four Vercel cron jobs ran (Vercel > Cron Jobs): `/api/billing/maintenance` at 03:17 UTC, `/api/collab/dispatch` at 04:47 UTC,
  `/api/email/broadcasts` at 00:23 UTC and `/api/email/lifecycle` at 07:13 UTC.

---

## 8. AI budgets

Budgets are rows in `ai_settings`, changed with SQL (see `docs/ai-credits.md`).

- [ ] Set the platform daily budget, for example `update ai_settings set value_num = 10000000 where key = 'platform_daily_budget_micro_usd';` ($10 a day).
  When it is reached, AI requests are refused for the rest of the UTC day rather than overspending.
- [ ] Review the free introductory credits (`free_intro_credits`) and each plan's monthly credits in `plans`.
- [ ] Set a monthly spend limit in the AI provider's console as a second, independent cap.
- [ ] Confirm `AI_ADMIN_ALERT_EMAIL` receives the budget alert: lower the budget briefly in a quiet hour, make one request, restore it.
  **Not verified.**

---

## 9. Smoke test after the production deploy

With a fresh account in a private window. **Not verified** until someone does it.

- [ ] Sign up, confirm the email, sign in, sign out, reset the password.
- [ ] Create a project; write a protocol section; add a protocol variable.
- [ ] Add a reference by DOI; insert a citation in a manuscript; export the manuscript to Word.
- [ ] Generate the protocol document (document service).
- [ ] Data Studio: import a small CSV, run a descriptive analysis (and, on a Pro account, a meta-analysis), link a protocol variable on the mapping page,
  validate the dataset on its lineage page.
- [ ] Reporting checklist: mark two items; open the consistency report.
- [ ] Add abbreviations and definitions in the protocol; ask the AI assistant a question about the project (uses credits).
- [ ] Invite a second account as supervisor; comment; make a task from the comment; assign it; mark it done.
- [ ] Questionnaire Builder: add a question with skip logic, copy the XLSForm sheets into a spreadsheet, and load it in KoBoToolbox's
  form preview.
- [ ] Buy the Mini credit pack (live) and check the credits arrive; refund it.
- [ ] Check `/api/health` returns 200 and the admin console opens with two-step verification.
- [ ] Five-stage flow: on a cross-sectional project, open each stage from the stage bar on a phone; build the protocol document in Writing
  and download it; mark REC approved; publish a questionnaire as a public link and submit one response; turn the responses into a dataset;
  start the dissertation from the approved protocol and add a linked Data Studio figure; cut an article from it.
- [ ] Retake the homepage screenshots (frontend/public/screenshots) so they show the stage bar and the Needs-you dashboard, then use the
  dashboard picture in the homepage hero again. The Features page draws its own pictures and needs none.
