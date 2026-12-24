# Admin console

The admin console is at `/admin`. It answers: how many people use ToProt, who pays, what AI costs, what people do, where traffic comes from, and whether payments, credits and AI are working. Everything on it is read from the application's own records. Nothing is seeded or estimated silently.

## Setting it up

1. **Apply the migration** `supabase/migrations/20261119090000_admin_console.sql` to the Supabase project (SQL editor, or `supabase db push`). Until it is applied, every admin page shows "The admin reporting functions are not installed" instead of failing. The migration only adds tables, functions and one view; it changes no existing data and no existing function.
2. **Become an administrator** (once, by you, in the SQL editor). There is deliberately no page or API that grants administrator access:

   ```sql
   insert into app_admins (user_id, role)
   select id, 'owner' from auth.users where email = 'YOUR EMAIL'
   on conflict (user_id) do update set role = 'owner';
   ```

   Roles: `owner` and `admin` can read and change; `viewer` can read only. If you were already added for the old billing page you are an `admin`; run the statement above to make yourself `owner`.
3. **Turn on two-step verification.** In Supabase, Authentication, make sure TOTP multi-factor is enabled. Then open `/admin`: you are sent to `/admin/security` to scan a QR code with an authenticator app. Admin pages and actions refuse a session that has not entered a code. `ADMIN_MFA_REQUIRED=false` turns the requirement off and shows a warning bar; use it only if the project cannot do MFA.
4. **Set environment variables** (Vercel, Settings, Environment Variables; names are in `frontend/.env.local.example`).

| Variable | Needed for | Required |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | All admin data (server only, already set) | Yes |
| `ADMIN_TIMEZONE` | Day and month boundaries, for example `Africa/Kampala` | No, default UTC |
| `ADMIN_MFA_REQUIRED` | Set `false` only to switch MFA off | No |
| `ANALYTICS_SALT` | Salt for the daily visitor code | Recommended |
| `ANTHROPIC_ADMIN_API_KEY` | Cost reconciliation (an Admin API key from the Anthropic Console) | Optional |
| `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` | Recent deployments | Optional |
| `AI_ADMIN_ALERT_EMAIL`, `RESEND_API_KEY` | Emailing critical alerts from the daily job | Optional |
| `SUPPORT_FROM_EMAIL`, `SUPPORT_INBOUND_SECRET` | The support inbox (see Support inbox below) | Optional |
| `SUPPORT_MAILBOXES` | Addresses replies may come from, as local parts (default `support,hello,billing`) | No |
| `BROADCAST_FROM_EMAIL` | Sender of group email, for example `ToProt <hello@toprot.org>` (default: `SUPPORT_FROM_EMAIL`) | No |
| `BILLING_FROM_EMAIL` | Sender of billing emails (purchase receipts, plan and credit notices). Default: billing@ on the domain of `SUPPORT_FROM_EMAIL`, as `ToProt Billing <billing@toprot.org>` | No |
| `MCP_CONNECTOR_SECRET`, `MCP_CONNECTOR_ADMIN_EMAIL` | The admin inbox connector for Claude (see Admin inbox connector below). Off while either is unset | Optional |

5. **Enter your own cost figures** in `/admin/settings`: monthly hosting cost, the payment fee percentage, and your storage limit. Until you do, the console shows them as not available instead of using zero.

## Pages

| Page | What it shows |
|---|---|
| Dashboard | Users, financial, AI and research KPIs, with a period filter and open alerts |
| Inbox, conversation, new email | Email sent to the support address, replies, and emails you write to users (see Support inbox) |
| Group email | One email to everyone, everyone on a plan, or people you choose, with review, test and progress (see Group email) |
| Automatic email | Emails sent by themselves when something happens to an account: wording, test, on/off, what was sent (see `docs/AUTOMATIC_EMAILS.md`) |
| Users, user detail | Searchable, paged list; per account the plan, payments, credits, AI usage, counts and actions |
| Subscriptions | Counts, renewals, cancellations requested versus access ended, conversion, a paged table |
| Teams | States plainly that Teams are not offered; shows supervisor workspaces |
| Revenue | Collected revenue, refunds, estimated fees, AI cost, estimated contribution, charts, payments list |
| AI Credits, credit ledger | Allocated, consumed, expired, reserved, available, exposure, ledger consistency; per-user ledger |
| AI Costs | Requests, tokens, cost, failures, budgets, limits, reconciliation with Anthropic |
| Traffic and funnel | Page views, visitors, sources, countries, devices, landing pages, funnel and campaigns |
| Research Activity | Aggregate use of tools, with trends |
| System Health | Alerts, payment events, AI failures, storage, job runs, application errors, deployments |
| Audit Logs | Every administrative change, with an integrity check and CSV export |
| Settings | Budgets, per-feature limits, cost figures, administrator safeguards, the email allowance, integration status |
| Guides | Draft and published research guides (see `docs/GUIDES.md`) |

The old `/admin/billing` address redirects to Revenue.

## How access is protected

- Administrators are rows in `app_admins`. Row level security is on with no policy, and the browser roles have no privileges on it, so the website cannot add or change an administrator. A test proves a signed-in user cannot insert into it.
- Every page and every action calls `requireAdmin()` itself; the layout only draws the frame. A signed-out visitor is sent to the login page; a signed-in non-administrator gets a 404.
- Every database function takes the acting administrator's id and re-checks it (`admin_assert`), and none is executable by `anon` or `authenticated`. The service key exists only on the server.
- Changes (suspending an account, promotional credits, settings) need a reason of at least 10 characters, are written to `admin_audit_log` inside the same database function that makes the change, and are rate limited per administrator per hour. Promotional credits are also capped per grant and per day.
- The audit log is append-only (update, delete and truncate are refused by triggers) and each entry stores a SHA-256 hash that includes the previous entry's hash. `admin_audit_verify` recomputes the chain and the Audit page and System Health page show whether it is intact. A database owner can bypass triggers, but not without breaking the chain.
- Opening an account's detail page is itself logged. It shows counts and dates, never project titles or research content.
- CSV exports are limited to 10 per hour, are never cached, neutralise spreadsheet formulas, and are logged.

## Support inbox

`/admin/inbox` shows email sent to `support@toprot.org` (and `hello@` and `billing@` once their routing rules point at the Worker) and lets you reply, or write to any user ("Email this person" on an account page,
or New email). The sidebar shows how many open conversations are unread.

### How mail gets in

`toprot.org` receives mail through **Cloudflare Email Routing** (its MX records point to `route*.mx.cloudflare.net`). A small Cloudflare
Email Worker, `workers/support-email/worker.js`, sits on the support address. For each message it:

1. forwards it unchanged to your own mailbox (`FORWARD_TO`), so you always keep the original with its attachments, and
2. posts a copy to `https://www.toprot.org/api/support/inbound` with `Authorization: Bearer <SUPPORT_INBOUND_SECRET>`.

The endpoint refuses anything without that exact secret (and refuses everything while the secret is unset or shorter than 32
characters), parses the message, keeps the text only and stores it with `support_ingest`. HTML is turned into plain text on the server
and never rendered. Attachments are listed by name, type and size, but not stored: open them in your mailbox. Messages over 4 MB are
stored as headers only, with a note. Repeated deliveries of the same Message-ID are stored once, and at most 300 messages an hour are
stored (`support_inbound_per_hour`); beyond that they are refused here but still reach your mailbox.

A reply joins its conversation by its In-Reply-To or References header, otherwise by the same sender and subject (ignoring Re: and
Fwd:) within 60 days. Only the conversation's own contact can add to it. A new message reopens a closed conversation; a conversation
marked as spam stays there.

### How mail goes out

Replies go out through Resend from the address the person wrote to: a message to `billing@toprot.org` is answered from
`ToProt Billing <billing@toprot.org>`, one to `hello@` from `ToProt <hello@toprot.org>`, and anything else from `SUPPORT_FROM_EMAIL` (for
example `ToProt Support <support@toprot.org>`). The addresses replies may come from are `SUPPORT_MAILBOXES` (default
`support,hello,billing`) on the domain of `SUPPORT_FROM_EMAIL`, which must be verified in Resend; a new email lets you choose one of them.
Reply-To is the same address, so answers come back to the inbox. A reply quotes the message it answers and carries the threading
headers, so it stays in the person's own thread. Sending is recorded first (with an audit entry `support.email` holding the recipient
and subject, never the text), then sent, then the provider's answer is recorded: the console says "Sent" only when Resend accepted the
message, and a refused send stays in the conversation marked "Not sent". Each administrator may send 40 emails an hour
(`support_sends_per_hour`), and support email counts towards the same daily and monthly Resend quota as collaboration email. Read-only
administrators can read the inbox but cannot send or file conversations. Closing, reopening and marking as spam are audited
(`support.status`).

### Setting it up

1. Apply `supabase/migrations/20261212090000_support_inbox.sql`.
2. In Resend, check `toprot.org` is a verified domain (it is the domain the collaboration emails already use).
3. In Vercel, set `SUPPORT_FROM_EMAIL` (for example `ToProt Support <support@toprot.org>`) and `SUPPORT_INBOUND_SECRET` (32 or more
   random characters, for example the output of `openssl rand -hex 32`), then redeploy.
4. In Cloudflare (toprot.org > Email > Email Routing):
   - Destination addresses: make sure your own mailbox is listed and verified.
   - Email Workers: create a Worker, paste `workers/support-email/worker.js` into the editor and deploy it (or run `npx wrangler deploy`
     in that folder). Under the Worker's Settings > Variables and Secrets add `INBOX_URL` = `https://www.toprot.org/api/support/inbound`,
     `FORWARD_TO` = your own mailbox, and the secret `INBOUND_SECRET` = the same value as `SUPPORT_INBOUND_SECRET`.
   - Routing rules: edit (or create) the rule for `support@toprot.org` and set its action to **Send to a Worker**, choosing this Worker.
     It replaces "Send to an email", and the Worker does the forwarding instead.
5. Send a test email to `support@toprot.org` from another account. It should arrive in your mailbox and in `/admin/inbox`. Reply from
   the console and check the reply arrives and its own reply comes back into the same conversation. If nothing reaches the inbox, the
   Worker's logs (Workers > your Worker > Logs) show the endpoint's answer: 401 means the two secrets differ.
6. Optionally do the same for `hello@toprot.org` and `billing@toprot.org` (edit each routing rule: **Send to a Worker**, same Worker). Leave
   the catch-all on your mailbox: it receives mail for every made-up address, which is mostly spam.

## Group email

`/admin/email` sends one message to everyone with an account, everyone on a plan (Free, Pro, Team), or people you tick in a list (the
Users page has a shortcut for each plan). Each person gets their own email; nobody sees anyone else's address.

- **Product news** (new features, tips, announcements): people who turned off "Product news by email" (on their Notifications page, or
  with the link in a previous email) are left out. Each email ends with the person's own unsubscribe link and carries the
  List-Unsubscribe headers, so Gmail and Apple Mail show their own one-click "Unsubscribe". The link opens `/unsubscribe/<token>`,
  which asks before changing anything; mail apps' one-click requests go to `/api/unsubscribe/<token>`.
- **Service notice** (changes to terms or prices, planned downtime, security): goes to everyone in the audience, without an unsubscribe
  link. Use it only for things people need to know about their account or the service.

Suspended accounts and addresses that were never confirmed are always left out. `{first_name}` in the message becomes each person's
first name, or "there". Messages are plain text; replies go to the support address and arrive in the inbox.

**How a send works.** Saving takes you to a review page: the exact list of recipients (with who is left out and why), the email as it
will look, and a button that sends a test copy to you. Sending needs a ticked confirmation, and the list is taken again at that moment:
if the number changed (someone joined, left or unsubscribed) nothing is sent and the page asks you to confirm the new number. Starting,
test copies and stopping are audited (`broadcast.send`, `broadcast.test`, `broadcast.cancel`); drafts are not. Each administrator may
start 10 group emails a day (`broadcast_sends_per_day`), and one may go to at most 5,000 people (`broadcast_max_recipients`).

**The email allowance.** All email the app sends (support replies, group email, invitations, notifications) shares one daily and monthly
allowance, set in Settings > Email to what your Resend plan allows (free plan: 100 a day, 3,000 a month). A group email larger than what
is left today sends what it can at once and the rest automatically once a day (the `/api/email/broadcasts` job, just after midnight UTC),
until everyone has it. "Send more now" uses whatever is left today. "Stop sending" leaves everyone still waiting out; emails already
handed to Resend cannot be recalled. The page counts sent, waiting, failed, left out and (for news) unsubscribed afterwards. A
recipient is "Sent" when Resend accepted the email, which does not prove it reached the inbox.

**Setting it up.** Apply `supabase/migrations/20261213090000_group_email.sql`. Optionally set `BROADCAST_FROM_EMAIL` (for example
`ToProt <hello@toprot.org>`) in Vercel; without it group email comes from `SUPPORT_FROM_EMAIL`. If you upgrade Resend, raise the two
email limits in Settings.

## Account suspension

Suspending an account writes a row to `account_suspensions` and bans the user in Supabase Auth. The request proxy checks the row on every page and action and sends the person to `/suspended`, so it takes effect immediately even though an existing sign-in token lasts up to an hour. Payment webhooks, sign-out and the auth callback are not blocked. Restoring deletes the row and lifts the ban. Administrators cannot be suspended.

## Credits

The existing credit rules are unchanged and still enforced in the database: only active Pro subscribers can buy packs, subscription credits are spent before purchased ones, purchased credits survive a subscription ending, and reservations are taken under row locks. The console adds one new way to add credits: an audited, capped promotional grant, stored as a separate expiring lot with a transaction of kind `adjustment`. It never edits a payment, a subscription or an existing lot. An administrator can take back the unused part of a grant they issued.

## What is real, estimated or unavailable

- **Recorded:** counts of accounts, payments, subscriptions, credit movements, AI requests, projects, calculations, references and documents. These cover the whole history.
- **Estimated, and labelled "Estimate":** MRR and ARR (active subscriptions at the current price), payment fees (the percentage you set), contribution (revenue minus refunds, estimated fees, AI cost and the hosting figure you entered), exposure from unused credits.
- **Tracked going forward only:** page views, visitors, sources, countries, devices, calculator runs and literature searches. They begin when this version is deployed; there is no earlier history and the console says when tracking began.
- **Not available:** chargebacks (the payment integration does not record disputes), Vercel Web Analytics data (Vercel offers no query interface, only drains), database size and bandwidth, and anything for Teams. Where a figure needs a setting that is not set, it shows "Not available", never zero.
- **Currencies** are listed separately and never converted or added together. MRR, fees and contribution use USD only.

## Traffic tracking

ToProt records page views itself, in its own database, without cookies and without storing addresses. Each event holds the page (ids removed), the referring site's name, campaign tags (`utm_source`, `utm_medium`, `utm_campaign`), the country the host reports, a device category, and a visitor code that changes every day. Private pages (the workspace, account and admin pages) are not tracked; Do Not Track and Global Privacy Control are respected; bots are ignored. A first-visit campaign is kept in an HttpOnly cookie for 30 days so a later registration can be credited to it. Events older than 400 days are deleted by the daily job.

If you also want Vercel Web Analytics, switch it on in Vercel; to bring its data in here you would add a Vercel drain pointing at an endpoint you build. That needs a paid Vercel plan and is not part of this version.

## Alerts

`admin_scan_alerts` runs from the daily job and when the dashboard opens. It raises, once per finding: failed subscription renewals, AI spend above three times a typical day or 90 percent of the daily budget, credit grants with no audit entry, a spike in new accounts, provider events received but never finished, repeated application errors, PDF storage near your configured limit, and the daily job not having run for 36 hours. Critical ones are emailed when `AI_ADMIN_ALERT_EMAIL` and `RESEND_API_KEY` are set; warnings stay on the console.

## Spending safeguards

Enforced in the application before a request starts: the daily platform budget (existing), a new monthly platform budget (`platform_monthly_budget_micro_usd`, default $150, 0 turns it off), per-user concurrent and per-minute limits, and per-feature limits on iterations, tool calls and cost per operation. A person's own spending limit is their credit balance. All are editable on the Settings page with a reason.

## Limitations

- Charts are simple and have no zoom; every chart has its numbers underneath.
- "Daily active" and "monthly active" count recorded actions, not sign-ins (the sign-in service keeps only the latest sign-in).
- The Anthropic reconciliation uses the documented `cost_report` endpoint, which Anthropic marks legacy in favour of `/v1/organizations/analytics/cost`. It has not been run against a live key.
- Scheduled reports by email are not built. Exports are on demand.
- Page-tracking and job-run records start empty; the System Health and Traffic pages say so until data arrives.
- The support inbox sends one email at a time to one person. There is no bulk or newsletter sending, and attachments cannot be sent or kept.

## Admin inbox connector (MCP)

The support inbox can also be worked from Claude (or any other MCP client) through a small MCP server built into the site. It has seven
tools: `list_conversations`, `read_conversation`, `preview_email` (shows exactly what would go out and sends nothing), `send_email`,
`set_conversation_status`, `add_attachment` and `list_attachments`. Sending goes through the same path as the console (`sendSupportEmail`),
so the same sender rules, the 40 an hour limit, the Resend quota and the `support.email` audit entry apply. Audit entries made through the
connector show `mcp <ip>` in the IP column.

### Attachments

Files for emails live in the private bucket `support-files` (migration `20270307090000_support_email_files.sql`) and are listed at
Inbox > Files for emails. A file is added once and attached by its id, up to 5 files and 15 MB per email; each file up to 10 MB (PDF,
PNG, JPEG, GIF, WebP, TXT, CSV, DOCX, XLSX, PPTX).

- **Console:** Files for emails > Add file. The browser uploads straight to storage with a signed address, then the server checks the file.
  The reply and new email forms then show a tick box for each file.
- **Connector:** `add_attachment` takes a small file (up to 150 KB) as `content_base64`. For a bigger file it takes `size_bytes` and
  `sha256` and answers with an `upload_url` that accepts one `PUT` of the raw bytes for two hours. A caller that cannot reach that address
  (Claude's cloud sessions cannot reach Supabase) can use a file added in the console instead: `list_attachments` shows it. Then pass
  `attachments: ["<file_id>"]` to `preview_email` and `send_email`.

A file is only attachable after the server has read it back, checked its first bytes against its type, and recorded its size and SHA-256
(for a connector upload these must match what was declared). Sending reads the bytes again and refuses to send if the SHA-256 has changed.
The message in the conversation and the `support.email` audit entry record each file's name, type and size; adding and removing files are
audited as `support.file_add` and `support.file_delete`.

### Turning it on

1. In Vercel, set `MCP_CONNECTOR_SECRET` to 32 or more random characters (for example the output of `openssl rand -hex 32`) and
   `MCP_CONNECTOR_ADMIN_EMAIL` to the email of the administrator the connector acts as (a row in `app_admins`), then redeploy.
2. In Claude, add a custom connector with the address `https://www.toprot.org/api/mcp/<MCP_CONNECTOR_SECRET>` and no OAuth details.

Other MCP clients that can send a header may use `https://www.toprot.org/api/mcp` with `Authorization: Bearer <MCP_CONNECTOR_SECRET>`.

### Security

- Claude's custom connectors offer OAuth or no authentication, and cannot send a fixed header, so the secret is part of the address.
  Treat the whole address as a password. Anyone who has it can read the inbox and send as ToProt support.
- The connector does not ask for the administrator's two-step code; the secret stands in for the sign-in. It can only use the inbox
  functions above, never accounts, credits, settings or exports, and the database still checks the administrator on every call
  (a read-only administrator can read but not send).
- While either variable is unset, the secret is shorter than 32 characters, or the email is not an administrator, every request gets a
  plain 404. A wrong secret gets the same 404.
- To turn it off, remove `MCP_CONNECTOR_SECRET` and redeploy. To replace a leaked address, set a new secret, redeploy, and update the
  connector in Claude.
- The address appears in request logs (Vercel). Keep log access to the people who may read the inbox.

