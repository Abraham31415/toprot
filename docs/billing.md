# Billing, plans and payments

Code: `frontend/src/lib/billing/`, `frontend/src/app/billing/`, `frontend/src/app/api/billing/`, `frontend/src/app/admin/billing/`.
Schema: `supabase/migrations/20261115090000_billing_plans_payments.sql` (extends `20261109120000_ai_usage_credits.sql`).

## Plans and prices (launch configuration, `20261201090000_pricing_credits_annual.sql`)

| Plan | Monthly (USD) | Annual (USD) | AI credits | Projects | Checkout |
|---|---:|---:|---|---|---|
| Free | 0 | n/a | 150 once per account (never reset or re-granted) | 3 | n/a |
| Pro | 7.99 | 79.90 | 2,000 a month | 25 | **on** |
| Advanced | 15.99 | 159.90 | 5,000 a month | 50 | **off** |
| Team | 29.99 for 3 seats | 299.90 | 9,000 shared a month, +2,000 per extra paid seat | unlimited team projects (fair use) | **off** |

Credit packs, for active paid subscribers only (`packs_require_subscription = 1`), each lasting 365 days from purchase:

| Pack | Credits | Price (USD) | Per 1,000 credits |
|---|---:|---:|---:|
| Mini | 500 | 2.99 | 5.98 |
| Standard | 2,000 | 9.99 | 5.00 |
| Boost | 5,000 | 22.99 | 4.60 |
| Power | 10,000 | 42.99 | 4.30 |

Every pack credit costs more than any plan credit (the dearest plan credit is Pro monthly at 4.00 per 1,000). A database test checks this from the rows, so a later price change that breaks it fails CI. The retired packs (`credits_2000`, `credits_5000`, `credits_10000`) are switched off, not deleted, because past payments refer to them.

Extra Team seats keep the existing $6.00 per seat and 2,000 shared credits per seat each month (the brief did not set them).

### Credit rules

- **Monthly credits reset each month with no rollover**, on monthly and annual billing alike.
- **Monthly credits are spent first**, then purchased credits (earliest expiry first).
- **Purchased credits last 12 months** (365 days) and do not depend on a subscription. They stay usable after the subscription ends; the person then spends Free's introductory credits (if any are left) first, then the purchased ones.
- Team credits go only to the team pool, never to members. Unused shared grant credits expire at the end of each period; purchased team credits keep their own expiry.
- Upgrades start at once. A subscription that Dodo renews is upgraded **in place** (see "Upgrades and cancellation at Dodo"): the paid period and billing date stay, and the difference is charged for the rest of it. A plan that does not renew automatically is upgraded by a new payment, and the new paid time starts after the time already paid for. A downgrade waits until the paid period ends (`downgrade_at_period_end`).

### Annual billing: period logic

- A subscription has one **paid period**: one month, or one year when `ai_subscriptions.billing_interval = 'year'`. Each payment records its interval in `payments.billing_interval`, and the price comes from `billing_prices` rows of kind `plan` (monthly) or `plan_annual` (yearly) for the same plan key.
- AI credits are granted per **monthly slice** of the paid period. `billing_credit_slice(start, end, now)` returns the slice containing `now`: from `start + n months` to `start + (n + 1) months`, cut at the period end. Month ends follow Postgres calendar arithmetic (31 January, then 28 February, then 31 March).
- `ai_entitlement` returns the current slice, so the first AI call in a new slice opens a fresh `ai_credit_periods` row with that month's allowance. The previous slice's leftover is never read again, which is the no-rollover rule. A monthly subscription is a single slice, so its behaviour is unchanged.
- Renewals (`billing_start_renewal_payment`) bill the subscription's own interval at the stored price. Refunds work as before.
- Team annual checkout is **not built**. The `plan_annual` price row for `team` exists so the price lives in the database, but team billing (`team_apply_payment`) still sells monthly periods only. Team is off sale; add annual team periods before switching it on, if wanted.

### Dodo products to create (test mode first, then live)

| Dodo product | Type | Price | Map as (`kind`, `product_key`) |
|---|---|---:|---|
| Toprot Pro | subscription, monthly | 7.99 | `plan`, `pro` (existing product, update the price if needed) |
| Toprot Pro (annual) | subscription, yearly | 79.90 | `plan_annual`, `pro` |
| Mini: 500 credits | one-time | 2.99 | `pack`, `mini_500` |
| Standard: 2,000 credits | one-time | 9.99 | `pack`, `standard_2000` |
| Boost: 5,000 credits | one-time | 22.99 | `pack`, `boost_5000` |
| Power: 10,000 credits | one-time | 42.99 | `pack`, `power_10000` |

Advanced is on sale since 2026-12-04 (live ids in docs/LAUNCH_CHECKLIST.md). For Team, see "Teams seats at Dodo" below.

### Teams seats at Dodo

Three Dodo items, mapped in `billing_provider_products` (migration `20261210090000_team_seat_addon.sql`):

| Dodo item | Type | Price | Map as (`kind`, `product_key`) |
|---|---|---:|---|
| Toprot Teams | subscription, monthly | 29.99 (3 seats) | `plan`, `team` |
| Extra seat | **add-on** (Products > Add-ons), attached to Toprot Teams | 6.00 per seat a month | `addon`, `team_seat` (the add-on id) |
| Extra seat (rest of this period) | one-time | 6.00 | `plan`, `team_seat` |

- **Sign-up with more than 3 seats:** the checkout has the Teams product with the extra seats as add-on units, so every renewal bills them.
  Verification also checks that the Dodo subscription carries exactly the extra seats sold (`seat_mismatch` otherwise).
- **Adding seats mid-period:** a one-off payment of the full seat price per seat (the one-time product), verified exactly as before.
  Once it is granted, the app raises the add-on quantity on the subscription with Dodo's change-plan, `proration_billing_mode:
  do_not_bill`: nothing is charged and the billing date stays, so the next renewal bills the new seat count.
- **Lowering seats:** takes effect in ToProt at the next renewal, as before. The add-on quantity at Dodo is lowered at once (again
  do_not_bill), so the next renewal bills the lower count.
- **Retries:** `provider_seat_sync_pending` stays set until Dodo is confirmed to carry the target quantity (`team_seat_sync_done`). The
  daily `/api/billing/maintenance` run retries every flagged team, and a refunded seat payment is brought back the same way.
- **Not verified against Dodo yet:** a real Teams checkout with add-ons and a real change-plan call. Make one Teams purchase with an
  extra seat, add a seat, lower a seat, and check the subscription's add-ons in the Dodo dashboard after each step, then refund.
- Team annual checkout is still not built.

```sql
insert into billing_provider_products (provider, kind, product_key, product_id) values
  ('dodo', 'plan_annual', 'pro', 'pdt_...'),
  ('dodo', 'pack', 'mini_500', 'pdt_...'), ('dodo', 'pack', 'standard_2000', 'pdt_...'),
  ('dodo', 'pack', 'boost_5000', 'pdt_...'), ('dodo', 'pack', 'power_10000', 'pdt_...')
on conflict (provider, kind, product_key) do update set product_id = excluded.product_id;
```

### Switching on Advanced and Team checkout (not done; needs the provider)

1. Create and map the products above.
2. Make one test-mode purchase of each and confirm it verifies and grants the right credits.
3. Then: `update plans set active = true where plan_key = 'advanced';` and, for Teams, `update billing_settings set value_num = 1 where key = 'teams_billing_enabled'; update plans set active = true where plan_key = 'team';`

## How it works

- **Plans, prices, packs and quotas are data.** Tables `plans`, `billing_prices`, `credit_packs`, `billing_settings`. Change them with SQL; the pricing page, billing page and checkout read them. Nothing is hard-coded in the app.
- **Two credit pools.** Plan credits (the existing per-period allowance: introductory credits on Free, monthly credits on a paid plan) and purchased credits (expiring *lots*). A reservation and a charge use plan credits first, then purchased lots by earliest expiry. Every movement is written to `ai_credit_transactions`.
- **Plan gating is in Postgres.** `ai_reserve` refuses a feature the user's plan does not include (`plan_required`). A trigger on `studies` enforces the plan's project limit. Neither the browser nor the model can change either.
- **Payments.** A `pending` payment row is created at the stored price *before* checkout. Credits or a subscription are issued only by `billing_fulfill_payment`, which the backend calls after it has re-fetched the transaction from Flutterwave and checked status, reference, amount and currency. It is idempotent, and one provider transaction can never pay for two orders.
- **Three ways a payment is confirmed**, all running the same verification: the customer's redirect (`/billing/return`), the webhook (`/api/billing/webhook`), and a daily reconciliation job (`/api/billing/maintenance`) that re-checks anything still pending and expires credits.

## Dodo Payments (the active provider when `DODO_PAYMENTS_API_KEY` is set)

Schema: `supabase/migrations/20261116090000_billing_provider_dodo.sql`. Dodo is a merchant of record: it sells to the customer, handles tax and pays ToProt out. It renews Pro monthly automatically. The Flutterwave code stays in the repo but is used only when no Dodo key is set. Dodo mobile money support is **not confirmed**; checkout is in USD.

Setup, in test mode first:

1. Apply the Dodo migration in Supabase.
2. In Dodo (Test Mode) create the products in "Dodo products to create" above. Prices must match the database; a payment below the stored price is rejected.
3. Map them with the SQL above (the `pdt_` ids are not secret).
4. In Dodo, Developer > Webhooks: add `https://www.toprot.org/api/billing/dodo-webhook`, subscribe to payment and subscription events, and copy the signing secret.
5. In Vercel set `DODO_PAYMENTS_API_KEY` (test key), `DODO_PAYMENTS_WEBHOOK_SECRET` (`whsec_...`) and `CRON_SECRET`, then redeploy.
6. Make a test purchase. The plan or credits appear only after the backend has re-fetched the payment from Dodo and checked product, amount and currency. A repeated webhook changes nothing.
7. Live: finish Dodo's product information and verification, use the live key and set `BILLING_LIVE_ENABLED=true`. A live key is refused without that flag.

Behaviour: a renewal arrives as `payment.succeeded` for a known subscription and is verified like a first payment. It is recorded at the plan the Dodo subscription is on (its product, looked up in `billing_provider_products`), so a plan changed at Dodo renews at that plan's price. Cancelling stops renewal at the end of the paid period; access is kept until then. Refunds are done by hand (`billing_refund_payment`) after refunding in Dodo. Prices are shown before tax. Not yet exercised against Dodo's live API: confirm one purchase, one renewal and one cancellation in test mode.

### Upgrades and cancellation at Dodo

Schema: `supabase/migrations/20261215090000_billing_plan_change.sql`. Code: `app/billing/actions.ts` (`cancelRenewal`, `resumeRenewal`, `previewUpgrade`, `upgradePlan`), `lib/billing/dodo.ts`, `lib/billing/dodo-fulfil.ts`.

- **Cancel renewal** sends `PATCH /subscriptions/{id}` with `cancel_at_next_billing_date: true` only. Until 2026-12-06 it also sent `status: "cancelled"`, which is Dodo's *immediate* cancellation; that is why the button did not work. The app now checks that Dodo confirms the subscription will stop renewing, records it (`billing_mark_subscription_cancel`), and shows the result or the error next to the button (no browser pop-up). Failures are logged as `dodo_cancel_error`. If Dodo says the subscription is already stopped, that is recorded rather than reported as a failure.
- **Resume renewal** (`cancel_at_next_billing_date: false`) undoes a cancellation while the subscription is still active at Dodo, so a customer does not need a second subscription. A subscription Dodo has closed cannot be resumed; the customer subscribes again after it ends.
- **Upgrade in place** (for example Pro to Advanced), for an active subscription that renews and is not set to end:
  1. The billing page shows the charge first: Dodo's preview (`POST .../change-plan/preview`), or our estimate (the price difference for the rest of the period) if the preview cannot be read. The customer confirms.
  2. `billing_start_plan_change` writes a pending payment row (kind `subscription`, `meta.plan_change = true`, the subscription id) before anything is sent to Dodo. It refuses downgrades, the same plan, a cancelled renewal, a plan not on sale, and a second upgrade within 30 minutes of a pending one.
  3. `POST /subscriptions/{id}/change-plan` with the new product (same billing interval), `proration_billing_mode: prorated_immediately_keep_cycle`, `effective_at: immediately`, `on_payment_failure: prevent_change`, and our reference in the payment metadata.
  4. Nothing is granted until the charge is re-fetched from Dodo and verified: succeeded, our reference (or the payment id Dodo returned for this change), the customer's own subscription, which is now on the new plan's product. If the charge arrives before Dodo has switched the product, the webhook is told to retry. `billing_fulfill_payment` then switches the plan, keeps the paid period and billing date, records the real amount, and adds the new plan's extra monthly credits for the rest of the current month, prorated (half a month left on Pro to Advanced adds 1,500 credits, not 3,000). From the next month the new plan's full allowance applies, and the next renewal bills the new plan's full price.
  5. A charge marked `plan_change` that is not one of ours (for example a change made in Dodo's dashboard) is not treated as a renewal; it is logged as `dodo_unmatched_plan_change` for a person to look at.
- **Refunding an upgrade** (`billing_refund_payment` on the upgrade's payment) returns the plan to the one it was upgraded from and takes back what is left of that month's extra credits; the subscription itself continues. Also change the plan back in Dodo, or the next renewal bills the higher plan.
- **Downgrades** are unchanged: the customer cancels the renewal and subscribes to the smaller plan once the paid period ends.

Dodo setup for upgrades: the monthly and annual products of every plan a customer can upgrade to must exist and be mapped in `billing_provider_products` (`plan` and `plan_annual`). Production already maps Advanced monthly and annual (live ids in `docs/LAUNCH_CHECKLIST.md`). The webhook must receive `payment.*` and `subscription.*` events (already required).

Deploying: apply `20261215090000_billing_plan_change.sql` in the Supabase SQL editor, then merge (applied to production on 2026-12-06). The migration works with the code already deployed (the renewal function keeps its three arguments as the first three, with the two new ones defaulted). If the code is deployed first, renewals still work (they fall back to the three-argument call) and only the upgrade button reports that it cannot check the upgrade until the migration is in.

Not yet exercised against Dodo's API. Production takes live payments, so the check is a real low-value run on the owner's own account: with an active monthly Pro subscription, upgrade to Advanced, then check in the Dodo dashboard that the charge is the prorated difference, the subscription's product is Advanced and its next billing date has not moved, and in `/billing` that the plan, credits and payment history are right. Then cancel the renewal, resume it, cancel it again, and refund the upgrade in Dodo and with `billing_refund_payment` if wanted. (A test-mode check needs a separate deployment with a Dodo test key; preview deployments have no database yet.)

## Going live with Flutterwave (dormant alternative): checklist

1. Apply the migration in Supabase (production).
2. Create a Flutterwave account and use **test mode** first. Copy the test **secret key** (`FLWSECK_TEST-...`).
3. In Flutterwave: Settings > Webhooks. URL `https://www.toprot.org/api/billing/webhook`. Choose a random **secret hash** and enable retries.
4. In Vercel (Project > Settings > Environment Variables) set:
   - `FLW_SECRET_KEY` = the test secret key
   - `FLW_WEBHOOK_HASH` = the secret hash from step 3
   - `CRON_SECRET` = 16+ random characters (the daily job runs only with it)
5. Redeploy. Make a test purchase with Flutterwave's test cards. Confirm the plan or credits appear only after the confirmation, and that a second webhook delivery changes nothing.
6. To go live: use the live secret key and set `BILLING_LIVE_ENABLED=true`. **A live key is refused without that flag**, so it cannot be used by accident.
7. Make yourself an administrator (in the Supabase SQL editor): `insert into app_admins (user_id) select id from auth.users where email = 'YOUR EMAIL';` then open `/admin/billing`.
8. Review the Terms and Privacy pages. They were updated to match this behaviour but are not legal advice.

## Ugandan Mobile Money

Mobile Money is charged in UGX. UGX prices are intentionally **not** seeded. Set them yourself (and check Flutterwave's fees and your enabled payment methods) before offering it:

```sql
insert into billing_prices (kind, product_key, currency, amount) values
  ('plan', 'pro', 'UGX', 29000), ('pack', 'credits_2000', 'UGX', 18000),
  ('pack', 'credits_5000', 'UGX', 36000), ('pack', 'credits_10000', 'UGX', 62000);
```

(Example numbers only.) Checkout offers `mobilemoneyuganda` only for UGX. Flutterwave applies `payment_options` only if "Disable preferred payment methods" is off in your dashboard.

## Recurring payments: what is and is not built

Subscriptions are **manual-renewal**: each month is its own verified payment, and the Billing page invites renewal during the last `renewal_window_days` of the period. This is deliberate. Flutterwave's documentation does not confirm recurring or tokenised charges for Ugandan Mobile Money, and card recurring depends on the merchant account. **Confirm with Flutterwave which of these your merchant account supports before adding automatic renewal.** If it does, the work is a Flutterwave payment plan plus handling renewal webhooks (matching them to a user); the schema already has `provider_subscription_id` for it.

## Operating it

```sql
-- change a price or quota (takes effect immediately)
update billing_prices set amount = 8.99 where kind = 'plan' and product_key = 'pro' and currency = 'USD';
update plans set monthly_credits = 2500, max_projects = 40 where plan_key = 'pro';
update plans set ai_features = array_append(ai_features, 'pdf_qa') where plan_key = 'free';
update credit_packs set expiry_days = 180 where pack_key = 'credits_2000';
-- estimated payment fee used in the admin margin (check your merchant agreement)
update billing_settings set value_num = 3.8 where key = 'payment_fee_pct';
```

Refunds are made in the Flutterwave dashboard, then recorded here so credits or the subscription are removed:
`select billing_refund_payment('<payment id>', 'reason');`

## Economics (initial proposals, to validate)

At the default `credit_value_micro_usd = 1000`, 2,000 credits is about $2.00 of AI cost. A $7.99 Pro month leaves about $5.99 before payment fees. The admin page shows revenue, AI cost and an *estimated* margin (USD payments only, fee percentage from `billing_settings`). Purchased credits are not a cost until used, so margin on pack sales is a moving estimate. Validate prices against real usage before treating them as final.

## What has and has not been verified

Verified by automated tests on a scratch Postgres and with mocked Flutterwave responses: credit pools, reservation, charging order, expiry, concurrency, idempotent fulfilment, amount and currency checks, plan gating, project limits, privileges, webhook authentication, route behaviour, and that the existing 55-test ledger suite still passes unchanged.

**Not verified:** a real Flutterwave test-mode transaction (needs your keys), the redirect-return flow end to end, Mobile Money, and the response shape of `verify_by_reference` on your account (the primary path verifies by transaction id, which is documented).

## Credit pack rules

- Credit packs can only be bought while the customer has an active paid subscription (a subscription set not to renew still counts until the end of the paid period). Controlled by the billing setting `packs_require_subscription` (1 = subscribers only, 0 = anyone). Subscribing itself is always allowed.
- The hourly checkout attempt limit (`max_pending_payments_per_hour`, 30 while testing, 10 by default) counts only pending and succeeded payments, so failed checkouts never lock a customer out.
- Migration: `supabase/migrations/20261117090000_billing_pack_rules.sql`.
