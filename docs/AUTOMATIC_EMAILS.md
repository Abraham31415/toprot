# Automatic emails

The emails ToProt sends by itself when something happens to an account (someone signs up, runs low on credits, cancels a plan).
Built: migration `20261214090000_automatic_emails.sql`, code in `frontend/src/lib/lifecycle/`, managed at **Admin → Automatic email**.

**Every email starts switched off**, except Credits bought (a purchase receipt), which starts on. Open it in the console, read it, send yourself a test (real wording, made-up numbers), then
switch it on. The wording below is the starting text; the live wording is whatever is saved in the console, and changing it there is
recorded in the audit log.

When they go out:
- **Once a day** at 07:13 UTC (Vercel Cron, `/api/email/lifecycle`), for everyone who qualifies at that moment.
- **Straight away** for the person concerned right after onboarding or email confirmation (Welcome), after returning from checkout and when the payment
  provider confirms a payment (Welcome to a paid plan, Credits bought), so a buyer who closes the checkout page still gets theirs.
  The daily run catches anything these miss.
- **When you press "Send due emails now"** in the console.
- At most `lifecycle_daily_max` (Settings → Email, default 40) a day, so support replies, invitations and group email keep room in the
  daily Resend allowance.

Nothing is queued: each run looks at accounts as they are at that moment, so a reminder never goes out after the person has already
done what it asks. A one-time event (a welcome, a first payment) only counts if it happened in the last 3 days, so switching an email
on never mails everyone who signed up or paid months ago.

Not built yet: **11** (renewal payment failed: ToProt records a failed personal renewal the same way as a cancellation, so it cannot
tell them apart yet), **17** (needs ToProt to record when it refuses a paid feature) and **12** (needs device history).

| # | In the console | Key |
|---|---|---|
| 1, 1b | Welcome, Welcome (supervisors) | `welcome`, `welcome_supervisor` |
| 2, 3, 4 | Start your first project, Three things to try, Come back | `first_project`, `three_things`, `come_back` |
| 5 | Welcome to a paid plan | `paid_welcome` |
| 5b | Credits bought | `credits_bought` |
| 6, 14 | Free AI credits almost used, Free AI credits used up | `free_credits_low`, `free_credits_used` |
| 7, 8 | AI credits running low (paid plans), Purchased credits about to expire | `paid_credits_low`, `credits_expiring` |
| 9, 10 | Plan cancelled, Plan ended | `plan_cancelled`, `plan_ended` |
| 13, 15, 16 | Project limit reached, What Pro adds to your project, Working together: Teams | `project_limit`, `pro_value`, `teams` |

Already sent today, and not repeated here:
- **By Supabase:** confirm your email, reset your password. Their wording is edited in the Supabase dashboard (Authentication → Emails).
- **By ToProt:** project and team invitations, review and comment notifications, support replies, and group email.

## How to read each draft

- **Kind.** *Service* emails are about the person's own account or money; they always go out and carry the line "This is a service
  message about your ToProt account." *News* emails are encouragement and tips; they skip anyone who turned off product news, and carry the
  personal unsubscribe link, exactly like group email.
- **Once.** Every email goes to a person at most once (or once per period, where it says so). Nobody gets two automatic emails on the same day.
- **Allowance.** They share the 100-a-day Resend allowance with everything else. Service emails go first; news emails wait for the next day.
- **Sender and replies.** Billing emails (Welcome to a paid plan, Credits bought, AI credits running low, Purchased credits about to
  expire, Plan cancelled, Plan ended) are sent from ToProt Billing <billing@toprot.org> with replies to billing@. The rest are sent from
  `BROADCAST_FROM_EMAIL` (for example ToProt <hello@toprot.org>, or `SUPPORT_FROM_EMAIL` when that is not set). Replies land in the admin inbox.

Placeholders: `{first_name}` (or "there"), `{plan_name}`, `{credits_left}`, `{end_date}` and so on are filled in from the account.
Plan numbers (`{intro_credits}`, `{pro_credits}`) are read from the plans table, so they stay right when prices or credits change.

---

## A. Signing up and getting started

### 1. Welcome

- **When:** right after someone finishes onboarding (chooses student/researcher), or confirms their email after signing up with email and
  password (they chose their account type on the sign-up form), for accounts created in the last 3 days. Once.
- **Kind:** Service.

**Subject:** Welcome to ToProt, {first_name}

```
Hi {first_name},

Welcome to ToProt. Your free account is ready, with room for {free_projects} projects and {intro_credits} AI credits to try the
research assistant.

The best first step is to start a protocol. You enter your study once (title, objectives, population, variables), and ToProt builds
the rest from it: the data dictionary, data collection form, analysis templates, table shells and the methods section.

Start a protocol: {site}/dashboard

You can also use these straight away:
- Literature: search OpenAlex, PubMed and Crossref, and keep what you find in your library.
- Research tools: sample size and statistics calculators that show their formulas and assumptions.
- Data Studio: upload a dataset and get descriptive statistics, common tests and a Table 1.

If you get stuck, reply to this email. It comes straight to us.

ToProt.org
```

### 1b. Welcome (supervisors)

- **When:** right after someone finishes onboarding as a supervisor, or confirms their email after signing up as one. Once. Sent instead of 1.
- **Kind:** Service.

**Subject:** Welcome to ToProt, {first_name}

```
Hi {first_name},

Welcome to ToProt. Your supervisor workspace is ready.

When a student invites you to their project, you can read their protocol section by section, comment on each section, set tasks
with due dates and record your decision. You'll be notified when a student invites you or asks for a review.

Open your workspace: {site}/supervisor

If you have a question, reply to this email. It comes straight to us.

ToProt.org
```

### 2. Start your first project

- **When:** 2 to 5 days after sign-up, only if the person has not created or joined a project yet.
- **Kind:** News.

**Subject:** Ready to start your first protocol?

```
Hi {first_name},

You joined ToProt a couple of days ago but haven't started a project yet. Here's the quickest way in:

1. Open your dashboard and choose New project.
2. Give it a working title. You can change it later.
3. Fill in the objectives. Each section has prompts, and ToProt checks your methods as you go.

Start now: {site}/dashboard

Not sure what a finished protocol looks like? Have a look at the sample study first: {site}/examples

ToProt.org
```

### 3. Three things to try

- **When:** 7 to 10 days after sign-up, only if the person has at least one project.
- **Kind:** News.

**Subject:** Three things to try in {project_title}

```
Hi {first_name},

Now that your project is set up, these are the three things that save the most time:

- Add your references. Search the literature from inside your project, save papers to your library, and cite them as you write.
- Check your sample size. Each calculator shows its formula, assumptions and references, so the justification is ready for your
  protocol.
- Work through a reporting checklist. CONSORT 2025, STROBE and PRISMA are built in.

Open your project: {project_link}

ToProt.org
```

### 4. Come back

- **When:** 30 days without signing in. At most once every 90 days, and twice in all.
- **Kind:** News.

**Subject:** Your ToProt work is where you left it

(If the person has no project, the line about it is left out.)

```
Hi {first_name},

It's been a while since you last opened ToProt.

{project_title} is saved exactly where you left it: {project_link}

If ToProt wasn't what you needed, we'd really like to know why. Just reply; every reply is read.

ToProt.org
```

---

## B. Plans and AI credits

### 5b. Credits bought

- **When:** each successful credit pack purchase in the last 3 days, personal or for a team (the buyer gets it). Never for a test
  payment. Sent as soon as the payment is confirmed (or they return from checkout) and by the daily run, and not held back by the one-email-a-day rule.
- **Kind:** Service. Starts switched on.
- Added by migration `20270212090000_credits_bought_email.sql`.

**Subject:** Your {credits} AI credits are ready

```
Hi {first_name},

Thank you for your purchase. {credits} AI credits are now in {credits_place}.
They stay usable until {expiry_date}.

Your receipt comes separately from our payment provider.

You can see your balance on your billing page: {billing_link}

ToProt.org
```

### 5. Welcome to a paid plan

- **When:** the first successful payment for Pro, Advanced or Teams, in the last 3 days (not renewals, not credit packs).
- **Kind:** Service.

**Subject:** Welcome to {plan_name}

```
Hi {first_name},

Thank you for subscribing to {plan_name}. Your plan is active now.

What's included:
{plan_bullets}

Your receipt comes separately from our payment provider.

You can see your credits, change your plan or cancel at any time on your billing page: {site}/billing

Thank you for supporting ToProt.

ToProt.org
```

### 6. Free AI credits almost used

- **When:** someone on the free plan has 30 or fewer of their introductory credits left. Once.
- **Kind:** News.

**Subject:** You've used most of your free AI credits

```
Hi {first_name},

You have {credits_left} of your {intro_credits} free AI credits left. They don't renew on the free plan.

Everything that doesn't use AI stays free: protocols, references and citation formatting, literature search, the calculators and the
Data Studio essentials.

If you'd like more help from the assistant, Pro adds {pro_credits} AI credits every billing period, plus PDF questions and paper
comparison.

See the plans: {site}/pricing

ToProt.org
```

### 7. AI credits running low (paid plans)

- **When:** a paid plan has 10% or less of this period's credits left, and the next top-up is more than 3 days away. Once per period.
- **Kind:** Service.

**Subject:** Your AI credits are running low

```
Hi {first_name},

You have {credits_left} AI credits left this billing period. Your plan adds {monthly_credits} more on {renewal_date}.

If you need more before then, you can buy a credit pack. Purchased credits last {pack_months} months and are used after your plan's
credits.

Buy credits: {site}/billing

ToProt.org
```

### 8. Purchased credits about to expire

- **When:** 14 days before a credit pack expires with credits still unused. Once per pack.
- **Kind:** Service.

**Subject:** {credits} AI credits expire on {expiry_date}

```
Hi {first_name},

{credits} of the AI credits you bought expire on {expiry_date}. After that date they can't be used or refunded.

Use them in the research assistant: {site}/assistant

ToProt.org
```

### 9. Plan cancelled

- **When:** someone cancels a paid plan (it stays active until the end of the paid period).
- **Kind:** Service.

**Subject:** Your {plan_name} plan won't renew

```
Hi {first_name},

Your {plan_name} plan has been cancelled and won't renew. You keep everything it includes until {end_date}.

After that, your account moves to the free plan. Your projects, references and data stay in your account. The free plan allows
{free_projects} projects, so if you have more you won't be able to start new ones, but you can still open the ones you have.
{purchased_credits_line}

You can subscribe again whenever you like: {site}/billing

If something about ToProt didn't work for you, please reply and tell us. It helps us more than anything.

ToProt.org
```

`{purchased_credits_line}` appears only when the person has unused purchased credits: "Your {n} purchased AI credits stay usable until
{date}."

### 10. Plan ended

- **When:** the day a cancelled plan's paid period ends.
- **Kind:** Service.

**Subject:** Your account is now on the free plan

```
Hi {first_name},

Your {plan_name} plan ended on {end_date}, and your account is now on the free plan.

Your projects, references and data are still in your account. {purchased_credits_line}

If you'd like your plan back, you can subscribe again at any time: {site}/billing

ToProt.org
```

### 11. Renewal payment failed

- **When:** the payment provider reports that a renewal payment failed.
- **Kind:** Service.

**Subject:** We couldn't renew your {plan_name} plan

```
Hi {first_name},

The payment to renew your {plan_name} plan didn't go through, so your plan may stop on {end_date}.

To keep it, check your payment details on your billing page: {site}/billing

If you think this is a mistake, reply to this email and we'll look into it.

ToProt.org
```

---

## C. Encouraging free users to subscribe

Each of these goes out at the moment a paid plan would clearly help: the person has run into a limit, or is using ToProt enough to
benefit. Email 6 (free AI credits almost used) belongs here too.

Rules for this group:
- At most one of them every 14 days per person, and at most five in total.
- They stop the moment the person subscribes, and are never sent to someone who already has a paid plan or belongs to a paid team.
- All are *News*: anyone who turned off product news, or unsubscribed, doesn't get them.
- Prices and numbers come from the plans and prices tables, so they never go out of date. No discounts are offered.

### 13. Project limit reached

- **When:** a free user has as many projects as the free plan allows (3). Once.
- **Kind:** News.

**Subject:** You've used all {free_projects} free projects

```
Hi {first_name},

You now have {free_projects} projects, which is the most the free plan allows.

To start another one, you can either delete a project you no longer need, or move to Pro. Pro allows up to {pro_projects} projects
and adds {pro_credits} AI credits every billing period, from {pro_price} a month.

Compare the plans: {site}/pricing

ToProt.org
```

### 14. Free AI credits used up

- **When:** a free user's introductory credits reach 0. Once (it follows 6 if both apply, at least 14 days apart).
- **Kind:** News.

**Subject:** Your free AI credits are used up

```
Hi {first_name},

You've used all {intro_credits} of your free AI credits, so the research assistant can't take new requests on the free plan.

Your protocols, references, literature search, calculators and Data Studio essentials keep working as before. None of them use credits.

Pro gives you {pro_credits} AI credits every billing period, from {pro_price} a month, and adds:
- the full research assistant, working from your own protocol and references
- questions answered from your PDFs, and papers compared side by side
- more Data Studio methods: regression, diagnostic accuracy and ROC curves, reliability, Bland-Altman agreement and bootstrapping

Move to Pro: {site}/billing

ToProt.org
```

### 15. What Pro adds to your project

- **When:** 14 to 28 days after sign-up, for free users who are actively working: they have a project and used ToProt on at least 3
  different days in the last 30. Once.
- **Kind:** News.

**Subject:** What Pro would add to {project_title}

```
Hi {first_name},

You've been working on {project_title} for a couple of weeks now. Here's what Pro would add to the same project:

- The full research assistant, working from your protocol and references, with {pro_credits} AI credits every billing period.
- Questions answered from your PDFs, and papers compared side by side.
- More Data Studio: regression, diagnostic accuracy and ROC curves, reliability, Bland-Altman agreement and bootstrapping, with SVG,
  PNG and Python exports.
- Room for up to {pro_projects} projects.

Pro is {pro_price} a month. Your project stays exactly as it is, and you can cancel at any time.

If your analysis needs survival analysis, Cox regression or PCA, Advanced includes every Data Studio method.

See the plans: {site}/pricing

ToProt.org
```

### 16. Working together: Teams

- **When:** a free user who is not in a team has 2 or more other people in one of their projects (the most the free plan allows; on
  Free they can only review). Once.
- **Kind:** News.

**Subject:** Working on {project_title} together?

```
Hi {first_name},

{member_count} other people are already part of {project_title}. On the free plan they can review and comment, but not edit.

ToProt Teams gives a research group one shared workspace where everyone can edit: shared projects, references and documents, a team chat, and a shared pool
of {team_credits} AI credits each month that you can set limits on.

Teams is {team_price} a month with 3 paid seats included, and {seat_price} a month for each extra seat. Supervisors and other guest
reviewers join on a free guest seat.

Set up a team: {site}/teams

ToProt.org
```

### 17. Tried a paid feature

- **When:** a free user tries something their plan doesn't include (an AI feature, or a Data Studio method), and hasn't subscribed a
  day later. At most once every 30 days. Needs a small addition first (see "Check before turning these on").
- **Kind:** News.

**Subject:** {feature_name} is part of {required_plan}

```
Hi {first_name},

Yesterday you tried {feature_name} in {project_title}. It's part of {required_plan}, which isn't included in the free plan.

{required_plan} is {required_plan_price} a month and also includes:
{required_plan_bullets}

Once you subscribe, {feature_name} works straight away in the same project: {site}/billing

ToProt.org
```

---

## D. Security (later)

### 12. New sign-in

A "new sign-in to your account" email needs ToProt to remember which devices each person has used, which it does not do yet. Worth
adding later; not part of the first set.

---

## Check before turning these on

- **9 and 10:** confirm that nothing is removed when a plan ends, including Data Studio files above the free plan's storage limit. The
  wording promises that projects, references and data stay.
- **11:** check what Dodo Payments does after a failed renewal (whether it retries, and whether it emails the customer itself) and
  adjust the wording so the two emails don't contradict each other. This one also needs ToProt to handle Dodo's failed-payment event.
- **5:** check that Dodo sends the receipt email to the customer.
- **17:** ToProt refuses a paid feature on the free plan but does not record that it happened. This email needs that refusal written
  down (which feature, which project, when).
