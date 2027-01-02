# Toprot Data Studio

Code: `frontend/src/lib/datastudio/` (engine, data layer), `frontend/src/components/datastudio/` (interface),
`frontend/src/app/studies/[id]/data/` (pages and server actions), `frontend/src/app/data-studio/` (navigation entry).
Schema: `supabase/migrations/20261126090000_data_studio.sql`.

This document is the architecture audit, the design record, the deployment guide and the implementation status report.

---

## 1. Architecture audit (what existed before Data Studio)

| Area | Found | Reused? |
|---|---|---|
| Frontend | Next.js 16 App Router, React 19, TypeScript, Tailwind v4 semantic tokens, Lucide icons, `components/ds` design system | Yes: same tokens, `Button`, layout patterns, `AppFrame`/`AppShell`, `StudyNav` |
| Backend | Next.js server actions and route handlers on Vercel; a small Python FastAPI service on Render's **free** plan (`service/`) for document generation and sample sizes | Server actions only. The Python service was **not** used (see decision D1) |
| Database / auth | Supabase Postgres, Supabase Auth, row level security everywhere, migrations in `supabase/migrations` | Yes |
| Permissions | `public.study_role()` is the single source of truth; `can_read_study` / `can_write_study` in RLS; `requireProject()` in `lib/collab/access.ts` on the server | Yes, unchanged. Data Studio adds no new permission system |
| Statistics | `lib/stats/` (TypeScript, jStat distributions): t-tests, chi-square, Fisher, ANOVA, Tukey, Pearson/Spearman, simple regressions, epidemiology 2x2, diagnostics, 20+ sample-size methods, **validated against SciPy/statsmodels** (`scripts/gen_stats_reference.py`) | Yes: extended, never replaced |
| Sample size / power | Complete calculators under `/tools` (`lib/tools`, `lib/stats/samplesize.ts`) | Linked from Data Studio, not duplicated |
| Visualisation | None (no chart library in the bundle) | New dependency-free SVG renderer |
| Manuscripts | TipTap editor (`components/writing`), HTML paste supported, Word export | Integration by HTML copy/paste of tables (see status) |
| AI | `lib/ai/runAiOperation`: credit reservation, metering in Postgres, model routing, per-feature config in `ai_features`, plan gating in `ai_reserve` | Yes: new feature key `data_analyst` |
| Billing / plans | Plans `free`, `pro`, `team` as rows (`plans`), limits in data, `billing_user_plan()`, `collab_project_plan()` | Yes: new `ds_plan_limits` table keyed by `plans` |
| Storage | Private Supabase Storage buckets with RLS on `storage.objects` | Yes: two new private buckets |
| Tests | Vitest; DB tests against a scratch Postgres with every migration applied (`AdminDb` harness) | Yes |
| Hosting limits | Vercel serverless (request body 4.5 MB; server-action body 1 MB by default); Render free tier sleeps and has 512 MB RAM | Shaped decisions D1 to D3 |

What was missing: dataset storage and versioning, file import, a data editor, profiling, data cleaning, multivariable models,
nonparametric tests, survival analysis, reliability statistics, charts, result persistence, reporting and AI interpretation of results.

## 2. Architecture decisions

**D1. Compute runs in TypeScript on the Next.js server, not in the Python service.** The existing statistics engine is TypeScript and already
validated against SciPy. The Python service runs on Render's free plan (cold starts of up to a minute, 512 MB RAM, no job queue), which is
not acceptable for interactive analysis and would need a paid plan plus a job system. Datasets are bounded by plan limits (100,000 rows
and 500 variables at most), and every method completes in milliseconds to a few seconds at that size, so analyses run synchronously in
a server action with per-user rate limits and a daily quota. Bootstrap and permutation methods also run here: they are capped at
20,000 resamples and 100,000 relabellings, which take well under a few seconds at plan limits. *Revisit when:* mixed models, GEE or
multiple imputation are added (they are heavier and better served by statsmodels/R in an isolated worker with a queue).

**D2. The server is the only writer.** The browser can read Data Studio tables through RLS but cannot insert or update them, and cannot touch
the data bucket. Server actions check the project role, re-parse uploads, replay cleaning steps and recompute statistics before storing
anything. A stored checksum or result therefore never comes from the browser. (The browser preview uses the same code paths, but its output is
never trusted.)

**D3. Uploads go straight to Storage.** Files are uploaded by the browser to `ds-uploads/<study>/<user>/…` (RLS: own folder, writable
projects only), then the server downloads, validates and deletes them. This avoids the 1 MB server-action and 4.5 MB Vercel body limits
without raising them globally.

**D4. Immutable, checksummed versions.** Each version is canonical JSON, gzip-compressed, stored at `ds-data/<study>/<dataset>/<version>.json.gz`,
with a SHA-256 checksum of the canonical form. Reading verifies the checksum. Versions cannot be updated (trigger), "restore" creates a new
version, and moving the "current" pointer is compare-and-set so concurrent editors cannot overwrite each other. Analyses reference a version.

**D5. Analysis definitions drive the interface.** `engine/registry.ts` lists each method's fields, tier and assumptions; the form is generated
from it and the server validates against the same definitions (`engine/params.ts`).

**D6. Numbers never come from an LLM.** The AI analyst receives the rendered result (tables, estimates, diagnostics, variable names and
labels) and never data rows. After answering, every number in its text is checked against the numbers it was given; untraceable numbers are
shown to the user as a warning. AI usage is metered by the existing credit system; analyses consume no AI credits.

**D7. No new paid services or heavy dependencies.** XLSX reading, charts, CSV handling and linear algebra are implemented in-repo (about
2,000 lines in total) rather than adding SheetJS (licence and CVE history), Plotly (3 MB) or a numerics library.

## 3. Data model

| Table | Purpose |
|---|---|
| `ds_plan_limits` | Per-plan limits: datasets per project, rows, columns, upload size, project storage, versions per dataset, analyses per day, method tier, export formats |
| `ds_datasets` | A named dataset in a project; `current_version_id`; soft delete (`deleted_at`) |
| `ds_versions` | Immutable versions: number, parent, storage path, SHA-256, size, variable dictionary, cleaning operations applied, import report, engine version, creator |
| `ds_analyses` | Saved analyses: method, validated settings, structured result, engine version, duration, version reference. Result/config immutable; title and pin editable |
| `ds_charts` | Saved chart specifications (chart + style), tied to a version |
| `ds_usage` | Compute metering (imports, versions, analyses, failed analyses, exports). Not visible to browsers |

Functions: `ds_project_limits(study)`, `ds_meter_analysis(actor, study, method, ms, failed)` (atomic check-and-record),
`ds_project_bytes(study)`, `ds_admin_overview(days)` (aggregates only, no research data). All are service-role only.
Triggers: version immutability and consistency, dataset-count limit (advisory-locked), analysis-result immutability.
Audit: imports, versions, restores, merges, deletions and exports are written to the existing `collab_events` log via `collab_log`.

## 4. Statistical methods and validation

Conventions: SD with n - 1; quantiles R type 7; skewness/kurtosis bias-adjusted (SPSS/SciPy `bias=False`); CIs t-based for means, Wilson for
proportions, log/Woolf for ratios; complete-case analysis with the number excluded always reported; AIC/BIC count regression coefficients only
(statsmodels and Stata convention; R adds 2 for the residual variance).

| Method | Validated against | Tolerance |
|---|---|---|
| Descriptives (mean, SD, quartiles, CI, skewness, kurtosis) | NumPy / SciPy | 1e-8 relative |
| Shapiro-Wilk (Royston AS R94), n = 3 to 200 | SciPy `shapiro` | W 1e-6, p 1e-5 |
| Levene (median), Welch ANOVA | SciPy, statsmodels `anova_oneway` | 1e-8 / 1e-7 |
| Mann-Whitney (exact and asymptotic), Wilcoxon signed-rank (exact and approximate), Kruskal-Wallis, Friedman | SciPy | 1e-8 to 1e-10 |
| Kendall tau-b, partial correlation, Bonferroni/Holm/BH | SciPy, statsmodels `multipletests` | 1e-8 |
| OLS: coefficients, SEs, p, CIs, R², adj R², F, AIC, BIC, log-likelihood, HC3 SEs, Breusch-Pagan, VIF, Cook's D, Durbin-Watson, interactions | statsmodels `OLS` | 1e-8 (CIs 1e-7: jStat t-quantile precision) |
| Logistic regression: coefficients, SEs, p, LL, LR test, McFadden R², AIC, AUC | statsmodels `Logit` | 1e-6 to 1e-9 |
| Likelihood-ratio chi-square; Mantel-Haenszel OR, RGB CI, MH test, Breslow-Day | SciPy, statsmodels `StratifiedTable` | 1e-6 to 1e-8 |
| Cohen's kappa (unweighted, linear, quadratic, SE, CI), Fleiss' kappa | statsmodels `inter_rater` | 1e-7 |
| Kaplan-Meier with Greenwood SE, log-rank, Cox PH (Breslow) | statsmodels `SurvfuncRight`, `survdiff`, `PHReg` | 1e-6 to 1e-10 |
| Cronbach's alpha, ICC1/ICC2/ICC3 point estimates | Explicit two-way ANOVA in NumPy | 1e-8 |
| Factorial ANOVA and ANCOVA: Type II and Type III sums of squares, F, p (two-way with covariate, three-way), homogeneity-of-slopes tests, covariate slope | statsmodels `anova_lm` (`C(x, Sum)` coding) | SS and F 1e-8, p 1e-7, df exact |
| Poisson GLM with offset: coefficients, SEs, log-likelihood, deviance, Pearson chi-square, AIC, HC0 robust SEs | statsmodels `GLM(Poisson)` | 1e-8 |
| Gamma GLM (log link): coefficients, SEs, scale, log-likelihood, deviance, Pearson, AIC, HC0 robust SEs | statsmodels `GLM(Gamma(Log))` | 1e-8 (HC0 1e-7) |
| Negative binomial NB2 with offset: coefficients, alpha, SEs (incl. alpha), log-likelihood, AIC, deviance, HC0 robust SEs | statsmodels `NegativeBinomial(nb2)` (Newton) | coefficients and alpha 1e-7, SEs 1e-6, log-likelihood and AIC 1e-9 |
| Multinomial logistic: coefficients, SEs, log-likelihood, null log-likelihood, LR test, AIC | statsmodels `MNLogit` | coefficients and SEs 1e-7, log-likelihoods 1e-9 (statsmodels fits the null model iteratively; ours is closed form) |
| Factors associated with an outcome: crude and adjusted ORs, CIs, p-values, joint Wald tests, LR statistic, with one category set aside | statsmodels `Logit`, SciPy `chi2_contingency` (`scripts/gen_factors_reference.py`) | 1e-6, chi-square 1e-7 |
| Fisher's exact test with more than two rows (Mehta-Patel network) | every possible table worked through in Python | 1e-9 |
| Prevalence ratios, crude and adjusted: estimates, robust CIs and p-values, joint Wald tests, AIC, with a category where no one has the outcome set aside | statsmodels `GLM(Poisson)` with `cov_type="HC0"` (`scripts/gen_more_tables_reference.py`) | 1e-6 |
| Continuous outcome, crude and adjusted differences in means: estimates, CIs, p-values, F tests, t-test, one-way ANOVA, R², Breusch-Pagan | statsmodels `OLS`, SciPy `ttest_ind` | 1e-7 (CIs 3e-7: t quantile precision) |
| Hazard ratios, crude and adjusted (Breslow ties), log-rank tests, LR statistic, with a category with no events set aside | statsmodels `PHReg(ties="breslow")`, `survdiff` | 1e-5 (log-rank 1e-9) |
| Several diagnostic tests side by side: sensitivity, specificity, PPV, NPV, accuracy with Wilson CIs, AUC with DeLong CIs | statsmodels `proportion_confint(method="wilson")`, rank AUC and DeLong's variance in NumPy | 1e-12 (table text to its decimals) |
| Ordinal (proportional-odds) logistic: slopes, thresholds, log-likelihood, AIC, slope SEs | statsmodels `OrderedModel(distr="logit")` | estimates 1e-7, log-likelihood 1e-10, SEs 1e-5 (statsmodels uses a numerical Hessian) |
| PCA: eigenvalues, loadings (sign-normalised), Bartlett's sphericity test, KMO | NumPy `eigh` / explicit formulas | eigenvalues 1e-10, loadings 1e-8, Bartlett 1e-9, KMO 1e-10 |
| Bootstrap (mean, median): resamples, SE, percentile and BCa intervals | Bit-for-bit Python port of the engine's seeded generator; BCa from SciPy's own `_bca_interval` on the same resamples; independently, `scipy.stats.bootstrap` (different generator) | resamples and percentile 1e-12, BCa 1e-8; SciPy Monte Carlo BCa within 3% |
| Permutation test (difference in means): exact and Monte Carlo p | `scipy.stats.permutation_test` (exact, 1,716 relabellings); Python port of the generator (Monte Carlo); SciPy Monte Carlo | exact 1e-12; Monte Carlo identical to the port, within 0.01 of SciPy's |
| Direct standardisation (Fay-Feuer gamma CI, as R `epitools::ageadjust.direct`), indirect standardisation (SMR, exact Poisson CI and test) | SciPy `gamma`, `chi2`, `poisson` | rate 1e-12, CIs and p 1e-7 |
| Games-Howell p-values and Welch df | SciPy `studentized_range` (independent of jStat's Tukey distribution) | df 1e-8, p 1e-6 |
| ICC1/2/3 (single and average) with CIs; Cronbach's alpha and its Feldt CI | Published example: Shrout & Fleiss (1979) Table 4 (6 targets, 4 judges) and the CIs printed by R `psych::ICC` for the same data; alpha = ICC(3,k) identity | Published values to 2 decimals (±0.005); identity 1e-10 |
| AUC and DeLong SE | Published example: Hanley & McNeil (1982) rating data (AUC 0.893); DeLong SE from an independent midrank implementation (Sun & Xu 2014) in NumPy | AUC ±0.0005 of the published value; SE 1e-10 |
| Hosmer-Lemeshow (deciles of risk) | Independent NumPy recomputation only (see below) | 1e-6 |
| Existing `lib/stats` methods (t-tests, chi-square, Fisher, ANOVA, Tukey, epi 2x2, diagnostics, sample sizes) | SciPy/statsmodels (pre-existing suite) | unchanged |

Reference values: `frontend/scripts/gen_datastudio_reference.py` (SciPy 1.13.1, statsmodels 0.14.6; versions recorded in the JSON).
The second batch of references uses its own random generator, so earlier reference values are unchanged.

External checks: R is not installed in the build environment, so the methods that had no statsmodels equivalent were checked against
published worked examples (cited in `engine-reference.test.ts`) or an independent implementation, as listed above. Limits of those checks:
- The ICC and alpha intervals are checked to the two decimals printed in the published sources, not to full precision.
- Hosmer-Lemeshow is checked only against an independent NumPy implementation of the same grouping (deciles by sorted position). R's
  `ResourceSelection::hoslem.test` groups by quantile cut points instead, which gives different groups when predicted risks are tied, so the
  statistic is not expected to match it exactly. It has not been compared with R.
- Still not externally validated (implemented from published formulas, covered by behaviour tests): Hedges-Olkin CI for d, McNemar,
  Cochran's Q, sign test, Bland-Altman CIs, Harrell's C, and the informal proportional-odds check (separate binary logits; a Brant test is
  not computed). These should be checked against R (`exact2x2`, `DescTools`, `BlandAltmanLeh`, `survival`) when R is available.

Edge cases with automated tests (`__tests__/runners.test.ts`): empty and all-missing data, constant variables, perfect multicollinearity
(the offending term is named), too few observations for the model, logistic separation, sparse tables (Fisher recommended), zero events,
zero cells (corrected and disclosed), invalid types and unknown variables, values near 1e12, extreme outliers (reported, never removed),
duplicate identifiers and suspicious missing codes (import and profile); for the second batch: Table 1 with missing values, p-values off
by default and a single-category group refused; empty factorial cells with interactions refused (with the reason); negative or fractional
counts, non-positive gamma outcomes and non-positive exposures refused; Poisson overdispersion flagged; a negative binomial model with no
overdispersion refused in favour of Poisson; fewer than three outcome categories and separation in multinomial and ordinal models; a constant
variable in PCA named; identical results from the same seed and different results from a different seed; exact permutation p-values for small
groups; standardisation without a standard, or with a standard that varies within a stratum, refused. A failed method returns a clear reason
and no partial result.

## 5. Plans and quotas

Seeded in `ds_plan_limits` (edit with SQL; nothing is hard-coded):

Statistical methods follow the researcher's **subscription tier**. Teams adds collaboration (shared projects and datasets, team workspaces,
role-based permissions, team administration), not exclusive access to statistical methods, so Teams has exactly the statistics of Advanced.

| | Free | Pro | Advanced | Team |
|---|---|---|---|---|
| Datasets per project | 3 | 25 | 50 | 50 |
| Rows / variables | 5,000 / 100 | 100,000 / 500 | 250,000 / 1,000 | 250,000 / 1,000 |
| Cells per dataset (all plans, fixed in code) | 3,000,000 | 3,000,000 | 3,000,000 | 3,000,000 |
| Upload size | 5 MB | 25 MB | 50 MB | 50 MB |
| Project storage | 25 MB | 500 MB | 1 GB | 1 GB |
| Account storage (all projects) | 250 MB | 5 GB | 20 GB | 20 GB shared by the team |
| Merge and append datasets | no | yes | yes | yes |
| Versions per dataset | 20 | 200 | 500 | 500 |
| Analyses per person per project per day | 60 | 600 | 1,500 | 1,500 |
| Method tier | basic | standard | advanced | advanced |
| Methods | descriptives, Table 1, frequencies, several yes/no variables in one table, normality, crosstabs, t-tests, one-way ANOVA, nonparametric tests, correlation | + factors associated with an outcome (crude and adjusted ORs, prevalence ratios, or differences in means for a continuous outcome), several diagnostic tests side by side, linear, logistic, multinomial and ordinal regression, Poisson/negative binomial/gamma GLMs, factorial ANOVA and ANCOVA, epidemiology 2x2, age standardisation and SMR, diagnostic accuracy, ROC, kappa, **reliability (alpha, ICC), Bland-Altman**, Friedman, McNemar, Cochran's Q, partial correlation, bootstrap CIs, permutation tests | every method: + survival (Kaplan-Meier, log-rank, Cox, factors associated with time to an event), Mantel-Haenszel, PCA | same as Advanced |
| Exports | CSV | CSV, Excel, Stata, SPSS, REDCap, R, Stata do-file, SVG, PNG, Python | same as Pro | same as Pro |
| AI analyst | no | yes (AI credits) | yes (AI credits) | yes (AI credits) |

**Team limits equal Advanced** (`20261202090000_ds_account_storage.sql`), except that the account storage total (20 GB, `20270312090000_team_storage_20gb.sql`) is shared by the team.

**Account storage.** Every import and every saved version (cleaning, restore, merge, append) is checked against two totals: the project's
storage and the account's. The account is whoever's plan governs the project: an active team's projects count against the team's shared
total, and every other project counts against its owner's total. Deleted datasets do not count. `ds_storage_usage(study)` returns both
numbers; the Data Studio page shows them, and `prepareUpload` refuses an upload early when the account is already full.
**Merge and append** are refused by the `combineDatasets` server action on plans without `ds_plan_limits.can_combine` (Free), before any
data is read; the browser hides the panel too.

**Export formats** are checked by the `authorizeExport` server action against `ds_plan_limits.exports`; the file itself is made in the
browser. `20270228090000_ds_more_exports.sql` added Excel, Stata, SPSS, R and the Stata do-file to the paid plans, and
`20270328090000_ds_redcap_export.sql` adds REDCap to every plan that has SPSS. Apply the second before deploying the code that offers it.

**Where entitlements live.** `frontend/src/lib/datastudio/entitlements.ts` is the single place that compares tiers: `canUseMethod` (browser
locks), `checkMethodAccess` (the `runAnalysisAction` server action, before any data is loaded or metered), `upgradePrompt`, and
`planComparison` (pricing page). The tier each method needs is its `tier` in `engine/registry.ts`; the tier each plan grants is
`ds_plan_limits.method_tier`, which must equal `PLAN_METHOD_TIER` (tested in `data-studio.db.test.ts`). An unrecognised tier is treated as
`basic`. Tests: `entitlements.test.ts` (full method x plan matrix), `run-action-entitlements.test.ts` (server action refuses per plan).

The limits that apply are those of the plan governing the **project** (`collab_project_plan`), so collaborators work within the owner's or
team's plan. The **Advanced** plan (`plan_key = 'advanced'`, created by `20261127090000`, configured by `20261128090000_subscription_plans_final.sql`)
is priced at $15.99 but **inactive**: it is shown on the pricing page as not yet open and cannot be bought until the provider products are
mapped and tested (docs/billing.md). Advanced's 250,000 rows x 1,000 variables are still bounded by the fixed 3,000,000-cell limit per
dataset. Analyses and charts never use AI credits; only the AI analyst does.

```sql
update ds_plan_limits set max_rows = 20000 where plan_key = 'free';
update ds_plan_limits set exports = array['csv','svg'] where plan_key = 'free';
update ai_features set enabled = false where feature_key = 'data_analyst';   -- AI analyst kill switch
select ds_admin_overview(30);                                              -- usage without research data
```

## 6. Security and privacy

- Authentication from the session cookie; project role checked server-side on every action (`requireProject`), backed by the same database
  function as RLS. Deleting a dataset or a saved result requires the owner role; typing the dataset name confirms deletion.
- Browser writes to every Data Studio table and the data bucket are revoked (tested). Uploads: own folder only, writable projects only (tested).
- Upload validation: extension allow-list, magic-byte sniffing (binary-as-text and OLE/zip mismatches refused), size limit before and after
  upload, zip-bomb guards in the XLSX reader (declared size, entry count, total expansion), row/column limits enforced during parsing.
- Expressions for computed variables and filters use an in-repo parser and evaluator; nothing reaches `eval` or `Function` (tested).
- CSV exports neutralise formula injection (`= + - @` tab and CR prefixes) while leaving numbers alone (tested). The data file of the
  REDCap export is the exception: only REDCap reads it and would store the added apostrophe, so it holds the exact values (section 11).
- Raw uploads are deleted after import; deleted datasets have their files removed from storage.
- No user-supplied code is executed anywhere. Python scripts are exported for the user to run themselves.
- AI analyst: aggregated results only; the exact text sent is shown to the user; untrusted user context is length-limited and passed through the
  existing injection detector; output numbers are verified.
- Prepare with AI: column names, labels, types, ranges and counts only, never a row, and no private column (section 12).
- Analyse with AI: the same column descriptions, without any category's answers, plus the protocol's objectives, planned analyses and variables (section 13).

## 7. Deployment

1. Apply `supabase/migrations/20261126090000_data_studio.sql` (Supabase SQL editor or `supabase db push`). It creates tables, functions,
   policies and the two private buckets, seeds `ds_plan_limits` for existing plans, and adds the `data_analyst` AI feature to Pro and Team.
   It does not modify existing tables or rows other than appending `data_analyst` to the Pro and Team `ai_features` arrays.
2. Deploy the frontend as usual. No new environment variables. The AI analyst needs the existing `ANTHROPIC_API_KEY`.
3. Check: open a project, Data Studio tab, import a CSV, run descriptive statistics, open Results.

Rollback: the feature is additive. Hiding it means removing the two navigation entries; dropping it means dropping the `ds_*` tables, the
functions, the two buckets and the `data_analyst` feature row.

## 8. Running the tests

```bash
cd frontend
npx vitest run src/lib/datastudio            # engine, data layer, AI grounding, DB schema (needs the scratch Postgres for the .db test)
python scripts/gen_datastudio_reference.py   # regenerate reference values (needs scipy and statsmodels)
```

## 9. Implementation status

Legend: **Done** = interface, server logic, validation, persistence and automated tests. **Partial** = usable but with a stated gap.
**Deferred** = not built; nothing in the interface claims it.

### Done
- Data Studio navigation (main sidebar and project tab), project-scoped datasets, permissions, plan limits, metering, audit events.
- Import: CSV, TSV, TXT, XLSX (multi-sheet, dates, shared/inline strings), JSON (records or columns). Encoding detection (BOM, UTF-8
  validation, Windows-1252 fallback), delimiter detection, header option, skip rows, decimal comma, day/month order, type overrides,
  missing tokens, duplicate names, sanitised names with original header kept as label, ID detection, suspicious missing codes, mostly-numeric
  text, ragged rows, duplicate rows, all-empty columns, preview before import.
- Spreadsheet view: virtualised rows, sort, find, missing-only filter, inline editing, keyboard navigation, delete, copy, paste a block,
  value labels shown, missing and out-of-range highlighting. Variable view with every property editable.
- Data dictionary (variable view plus CSV export), quality profile (missingness, distributions, outliers, invalid ranges, inconsistent
  spelling, sparse categories, duplicates, identical variables).
- Cleaning: compute (safe expressions, 33 functions), recode (values, ranges, missing), bands, standardise/normalise/centre, log and other
  transforms, outlier flags (never deletion), single imputation with indicator, replace, text clean-up, filter, remove duplicates, remove
  missing, sort, insert/delete rows and variables, rename, type conversion, wide-to-long, long-to-wide, merge (left/inner, many-to-one) and
  append. Each with preview, confirmation for destructive steps, undo/redo, a description, and a replayable log.
- Versioning: immutable checksummed versions, history with steps, view any version, restore, concurrent-edit protection.
- 46 analyses (section 4), with assumption checks, effect sizes, warnings, charts and generated methods text; rules-based test-selection
  guide with design questions and causal caveats.
- Factors associated with an outcome (`associated_factors`, Pro): one table for a yes/no outcome with n (%), crude OR, p, adjusted OR, p and
  the reference category on its own row (`engine/factors.ts`, `engine/factors-runner.ts`). Rules: each crude estimate uses everyone with that
  factor recorded and the adjusted model uses complete cases, or the same people for both when asked; both numbers are in the table. Fisher's
  exact test when more than 20% of expected counts are below 5 or any is below 1, otherwise chi-square; a number gets one OR per unit. A
  category where everyone or no one has the outcome is "Not estimable" with the reason, and its people are set aside from the adjusted model,
  as Stata does. If the adjusted model still cannot be fitted, the crude results stay and the factor that stops it is named. The cut-off field
  only feeds the methods text, which is written from the results. Binary outcomes only: linear, Cox and Poisson need other columns (means or
  person-time instead of n (%)), so they are not in this table.
- Several yes/no variables in one table (`findings_table`, all plans): n (%) each, overall and by group.
- The same layout for three other outcomes (`engine/factors.ts` with a measure; runners in `engine/factors-runner.ts`):
  `prevalence_ratios` (Pro: Poisson regression with robust HC0 errors; chi-square or Fisher's exact test), `factors_continuous` (Pro: mean
  (SD) in each category, differences in means from linear regression; t-test or one-way ANOVA) and `hazard_ratios` (Advanced: events n (%),
  Cox with Breslow ties; log-rank test; Schoenfeld test of proportional hazards). For prevalence and hazard ratios a category where no one
  has the outcome is set aside from the crude and the adjusted model, with a warning naming how many people.
- Several diagnostic tests side by side (`diagnostic_compare`, Pro, `engine/tests-runner.ts`): one row per test against one reference
  standard with sensitivity, specificity, PPV, NPV and accuracy (Wilson CIs) and the AUC (DeLong CI); a second table with the counts and
  likelihood ratios. A measurement gets its AUC only. Each test uses the people with it recorded, or the same people for all when asked.
- Reference categories can be chosen in every regression (`references`), and Table 1 can give row percentages (`percent: "row"`).
- Table 1 builder (`table1`): chosen variables overall and by an optional group; mean (SD) or median [Q1, Q3] chosen per variable; n (%)
  for categorical variables; missing counts; decimal places; optional p-values (off by default) with the test named on each row (Welch t-test
  or Welch ANOVA, Mann-Whitney or Kruskal-Wallis, chi-square, or Fisher's exact for sparse 2x2 tables). Exports through the result tables.
- Factorial ANOVA and ANCOVA (`anova_factorial`): up to four factors with all interactions, covariates, Type II or Type III sums of squares
  (stated in the table title and key results), partial eta-squared, cell statistics, Levene's test on residuals, and a homogeneity-of-slopes
  test for each factor × covariate pair.
- Generalized linear models (`glm`): Poisson, negative binomial (NB2, alpha by maximum likelihood) and gamma with a log link; exposure
  offsets; rate ratios (ratios of means for gamma); HC0 sandwich SEs; deviance, Pearson chi-square / df, AIC, BIC, LR test; overdispersion
  and excess-zero checks for Poisson; a boundary-corrected LR test of alpha = 0 for negative binomial.
- Multinomial logistic (`multinomial_logistic`, chosen reference category, joint Wald tests per term) and ordinal proportional-odds logistic
  (`ordinal_logistic`, thresholds and an informal proportional-odds check).
- PCA (`pca`) on standardized variables: eigenvalues, explained variance, loadings, communalities, scree plot, Bartlett's test and KMO.
- Bootstrap CIs for the mean and median (`bootstrap_ci`, BCa and percentile) and a two-group permutation test (`permutation_test`, exact when
  feasible, otherwise Monte Carlo). Both use the seeded mulberry32 generator; the seed is a form field, stored with the settings, shown in the
  result and in the methods text, so results reproduce exactly.
- Direct and indirect standardisation with SMRs (`standardization`) on dataset variables (events, population or person-time, strata,
  optional groups, a standard population or standard rates, or the pooled data or a reference group as the standard).
- Python export templates for every method above (statsmodels/SciPy code that reproduces the analysis).
- Results: history with pinning, version tracking with "computed on older data" warning, re-run on the current version, reporting styles
  (decimals, p-value style, leading zero) that never alter stored results, copy tables as HTML for Word or the manuscript editor, CSV,
  reproducibility record (method, settings, version, checksum, engine), Python script export.
- Visualisation: histogram (with normal curve), bar (counts, percent, mean, grouped), box, means with CI, scatter (with fit), Q-Q, correlation
  heatmap, several yes/no variables (percentage with each, overall or by group, with Wilson 95% CIs, as dots, bars or a heatmap; the same
  numbers as the "Several yes/no variables in one table" analysis, whose figure it is). Charts show variable labels, not column names. AI
  (Describe your chart, the figures in Analyse with AI, and a question about the plan that asks for a chart) picks the chart type that fits
  from this list; analysis charts add KM curves with CIs and censoring, ROC, forest plots, residual plots, Bland-Altman. Editor for titles, labels,
  fonts, sizes, palettes (colour-blind safe and grayscale), line and marker sizes, axis limits, grid, legend; style templates; SVG and PNG at
  96/300/600 dpi.
- Stata (.dta, formats 114, 115 and 117 to 119) and SPSS (.sav, plain or bytecode-compressed), read by the app's own readers in
  lib/datastudio/parse/dta.ts and sav.ts, keeping variable labels, value labels, missing codes, measures and dates. SPSS portable (.por),
  zlib-compressed SPSS (.zsav), Stata 9 and older, Parquet and .xls are not read; the import screen explains what to do instead.
- Dataset exports (`lib/datastudio/write/`), made in the browser: CSV and Excel (codes or labels), Stata (.dta), SPSS (.sav), REDCap (data
  dictionary and data, section 11), and the CSV with an R script or a Stata do-file that applies the labels and missing codes.
- Meta-analysis (`meta_analysis`) of study-level rows: odds ratios, risk ratios and risk differences from counts, mean and standardised mean
  differences, or estimates with standard errors; common-effect or random-effects (DerSimonian-Laird or REML) models with Q, I², tau², a
  prediction interval and a forest plot, checked against metafor.
- Estimated marginal means with Tukey or Bonferroni pairwise comparisons for factorial ANOVA/ANCOVA, and the Cox proportional-hazards test
  from Schoenfeld residuals (as R cox.zph) with residual plots; both checked against R (scripts/gen_posthoc_cox_reference.R).
- Phone use: common analyses as quick picks, wide result tables read as stacked cards, and results copied as tab-separated text.
- Manuscript links: Data Studio result tables and saved charts can be placed in a Writing document as linked tables and figures;
  "Update linked tables and figures" refreshes them from the saved analysis or chart, and tables and figures are numbered on export.
- Admin visibility: /admin/data-collection shows Data Studio counts (no data), and /admin/plan-limits sets the storage limits.
- AI Research Analyst: since Jan 2027 a conversation under each result in Results and Reporting (no section of its own; `?section=ai` opens Results). Quick starts (explain, results and methods text, assumptions, captions, what next, and the results of the objective the result answers, from every result linked to it), then the researcher's own questions with follow-ups (`chatAboutResult`, last 6 turns as context). Grounded in saved results, credits metered (data_analyst), every number checked against the result, "what was sent" disclosure. AI can propose an analysis or a rerun; the person runs it.

### Partial
- **Comments on outputs / supervisor feedback**: reviewers can read every dataset, result and chart under existing project permissions; there is
  no comment thread on a result yet (project discussion remains the place for feedback).
- **Charts**: violin, density, pair plot, bubble, line/longitudinal trend, funnel and calibration plots are not built; multi-panel layouts are not
  built. PDF export is via the SVG (vector) rather than a direct PDF file.
- **Report generation**: results export as CSV/HTML/Python; a single assembled Word/PDF analysis report is not built.

### Deferred (with reason)
- Repeated-measures ANOVA, MANOVA, mixed models, GEE, time-varying Cox covariates: need validated implementations
  (statsmodels-equivalent) and, for some, a worker (decision D1). The test guide states these are not yet available when it would recommend them.
- Factor analysis (with rotation), propensity scores, multiple imputation, mediation and moderation, interrupted time series, survey
  weighting. Zero-inflated count models. A formal Brant test for the proportional-odds assumption.
- Analysis pipelines (saved, re-runnable chains across datasets). Today: cleaning logs replay on save, analyses re-run on new versions, and
  settings export as Python.
- Background job queue, cancellation and progress for long jobs (not needed at current limits; see D1).
- Arbitrary user code execution (R or Python). Deliberately not built: it needs an isolated sandbox service.
- Datasets larger than 3 million cells: the whole version is loaded into the browser, so `MAX_CELLS` in `lib/datastudio/server.ts` caps it.
  Server-side paging of the grid would lift this.

## 10. Recommended next steps

1. Validate the remaining methods listed as "not externally validated" (and Hosmer-Lemeshow) against R when R is available, and tighten the
   ICC and alpha CI checks from two decimals to full precision.
2. A Brant test for ordinal models.
3. When mixed models or multiple imputation are needed: a paid, isolated Python worker (statsmodels) with a queue, called with a dataset
   version id and returning a structured result in the same `AnalysisResult` format. Budget: a small always-on instance (Render Starter or
   Fly.io shared CPU, about 7 to 10 USD a month) rather than the free tier.

## 11. REDCap export

`lib/datastudio/write/redcap.ts` makes `<name> REDCap.zip`: `1 <name> data dictionary.csv` (18 columns, uploaded first), `2 <name> data.csv`
(for the Data Import Tool) and `Read me first.txt` (the steps, and every change made to the names and values). **It has not been tried in a
real REDCap**, as there was none to test against. The rules below come from published help, and `__tests__/redcap.test.ts` reads both files
back and holds them to these rules, on awkward data and on random datasets.

| REDCap's rule | What the export does |
|---|---|
| Uploading a data dictionary replaces the fields a project has | The steps, and the message on screen, say to use a new, empty project |
| Field names: a-z, 0-9 and `_`; a letter first, no `_` last, no `___` (`__` becomes `_`); unique; not a reserved word or `<form>_complete`; a warning above 26 characters, an error above 100 | Names are made lower-case and tidied in both files. Reserved, one-letter and `redcap_` names get `v_` in front. The old name goes in the Field Annotation |
| The first field is the record ID: text, up to 100 characters, without `+ & # '` or line breaks. Rows that share one are refused, or merged by older versions | The variable with the role id, if every row has its own value (capitals, accents and spaces do not count). Otherwise the rows are numbered in `record_id` and the ID is an ordinary field |
| New projects number new records themselves, which some versions do not let you turn off once there are records. Record IDs show in web addresses, so they should not identify a person | The text file says both when the person's own IDs are the record IDs |
| Answer options are `code, label \| code, label`; a code holds letters, digits, dots, hyphens and underscores; a value that is not a code is refused | A labelled variable is a radio field, or a drop-down list above 10 options. Up to 20 unlabelled values become options that show the code. On a scale, or with more of them, it is a number or text field with the labels in the Field Note |
| Validation is for text fields only: `integer`, `number`, `date_ymd`, `datetime_ymd`, `datetime_seconds_ymd`; a value that does not match is refused | Chosen from the values in the column. A date column with other text in it is a text field. Numbers have no exponent |
| A value outside the minimum or maximum gives a warning and is imported | The valid range goes with number fields; the text file counts the values outside it |
| Labels are shown as HTML; `\|` separates answer options | `\|` becomes `/`, `<=` becomes `≤`, and a space follows any other `<` |
| Large files can run out of memory (REDCap's FAQ mentions 500 KB) | From 0.5 MB, the text file suggests the background import, or splitting the file |

Missing codes stay in the data, as answer options or explained in the Field Note. A date field cannot hold a code such as NA, and an answer
option cannot hold one such as N/A: those cells are left empty, and the person is told on screen and in the text file. A "choose all that
apply" question stays one 0/1 field for each option, as Data Studio stores it. Measurement levels, roles, formulas, protocol links and
checkbox fields are not carried over.

The data file holds the exact values, without the apostrophe `csvCell()` puts before text such as `=5`; in the dictionary such text gets a
space in front, which does not show in REDCap. In both files a backslash before a quotation mark gets a space after it: PHP's CSV reader,
which REDCap may use with its default settings, would otherwise miss the end of the cell.

Sources, read in December 2026:
[REDCap's Help & FAQ, copy of UT Southwestern](https://www.utsouthwestern.edu/edumedia/edufiles/research/center_translational_medicine/redcap-faq.pdf),
[Vanderbilt's Data Dictionary guide, copy of the University of Chicago](https://cri.uchicago.edu/wp-content/uploads/2015/12/REDCap-Data-Dictionary.pdf),
[Women's College Hospital user guide](https://www.womensacademics.ca/wp-content/uploads/2022/12/REDCap-WCH-User-Guide-V1.0-26OCT2022.pdf),
[UConn Health on the Data Import Tool](https://health.uconn.edu/clinical-research-center/wp-content/uploads/sites/50/2023/06/DATA-IMPORT-TOOL.pdf),
the REDCap knowledge base checked by its author against version 17.6.5
([data dictionary](https://bdeveer.github.io/REDCap_KB_RAG/RC-FD-03_Data-Dictionary/),
[its columns](https://bdeveer.github.io/REDCap_KB_RAG/RC-FD-08_Data-Dictionary-Column-Reference-and-Advanced-Techniques/),
[validation](https://bdeveer.github.io/REDCap_KB_RAG/RC-DE-05_Field-Validations/),
[CSV import](https://bdeveer.github.io/REDCap_KB_RAG/RC-IMP-04_Record-Data-CSV-Import/),
[record names](https://bdeveer.github.io/REDCap_KB_RAG/RC-API-03_Import-Records/)), and
[PHP's fgetcsv](https://www.php.net/manual/en/function.fgetcsv.php).

## 12. Prepare with AI

A panel beside the data (`components/datastudio/prepare-panel.tsx`, cards in `prepare-cards.tsx`), opened by one button above the data views.
The person says what they need, sees what it would make with its counts, and adds it or leaves it out. The rules are in
`lib/datastudio/prepare/`, all pure and tested.

**AI proposes, ToProt calculates, the person approves.** AI returns a small plan (`PlanSchema` in `plan.ts`): names of columns, groups of
existing answers, formulas and checks. `readPlan` turns it into drafts, and `build` (`build.ts`) makes each draft one ordinary `Operation`, so
Undo, Save version, the cleaning report and the exported scripts need nothing new. The plan is checked on the server and built again in the
browser from the data on screen; `saveVersion` recomputes it as always. A plan cannot delete, overwrite or fill in anything, because its
schema has no way to say so.

| File | What it does |
|---|---|
| `columns.ts` | What each column holds: yes/no (and how yes is written), number, category, date, acuity text, private. What one row is: a patient, an eye or a row |
| `eyes.ts` | Right and left eye pairs, from names first, then labels |
| `formula.ts` | Refuses unknown columns, answers no row has and arithmetic on text. `is_yes(x)` becomes the values the column really holds. Says a formula in words |
| `build.ts` | Any of these, composite, count, merge, group, formula, bands, z-score, split answers, both eyes |
| `rules.ts` | Found in your data, dates in order, the dataset against the protocol |
| `tasks.ts` | The list of tasks, and which requests fixed rules answer |
| `send.ts` | What is sent to AI |
| `plan.ts` | The instructions, the plan's schema, and reading the answer |

**Findings.** An examination is often a category for each part of each eye, such as "Normal", "Opacity" or "Not assessable". AI says only which
answers mean nothing was found and which mean not known, for columns whose answers it was sent. Every other answer counts as yes. The card
lists those answers under each column, and the person can change what any of them means, in both eyes at once.

**Blanks.** "Any of these", a composite outcome and a count ask what a blank means, and never assume. "Not examined" and the like are answers,
so they stay not known either way. A code declared as missing (99 Refused) reads as blank everywhere in Data Studio; when a blank counts as
no, so does it, and the card says how many. Either eye is not known when one eye is no and the other blank. Worse and better eye need both.

**What is sent** (`whatIsSent`): for each column its name, label and type, the range of a number, how many cells are filled and blank, how many
are yes, how many different answers. From the protocol: design, question, and variables except identifiers. Never a row. Columns that look
like an ID, name, date of birth, phone number, address or free text are left out with their names. The answers of a category are sent only
after the person agrees, with the exact lines shown first. All the
answers agreed to go at once, up to 60 columns. In a wide dataset the descriptions get shorter, then the least relevant columns go by name
only; a right and a left eye column always stay together, and a request about eyes puts them first. The panel says when some were left out.
`/terms#ai-data-studio` and the privacy page say the same, so change them together.

**Ready for each objective** (`ready.ts`, task `ready`, no AI). Each planned analysis of the protocol is filled the way Data Studio fills
it (the planned outcome and exposure, with the protocol's exposures and covariates as factors) and its columns are held to what the method
needs with `fitsFilter` and `validateParams`, the same checks a run uses. The card lists each objective with its analyses as ready, already
run, or what is wrong: a yes/no outcome with four answers, an age with too many values to compare groups, acuity written as text, a variable
with no column. Where a step fixes it, "Make it ready" puts the request in the box ("Group the answers of Visual impairment into yes and
no, as my protocol defines Visual impairment") and the person presses Prepare as usual. A column made here still has to be linked to the
protocol variable in Variables. "Found in your data" lists the count of analyses that are not ready first.

**Groups from operational definitions** (task `definitions`). The protocol's operational definitions (front matter) are sent under FROM THE
PROTOCOL in their own room (2,000 characters), and the instructions say a step that makes a defined thing follows its cut-offs, groups and
name. "Found in your data" offers the groups when a definition that sets groups or cut-offs matches a number or category column by name.

**Questionnaire labels and missing codes** (task `codes`, no AI). The same codebooks as the Variables view (`codebook.ts`: each saved
questionnaire and the protocol variables), the one that labels most columns first, added as one step. "Found in your data" offers it when
two or more number columns hold a few whole numbers with no labels.

**Credits.** Feature `data_prepare` (migration `20270402090000_data_prepare.sql`), paid plans only, Standard mode only. Both eyes, the protocol
comparison, rows that break a check, and choosing the columns or groups yourself use no AI on any plan. Without the migration the panel
works and only the AI part says it is not available.

**Not done yet.** Visual acuity written as text (6/18, CF, HM) is not converted. The groups Clean, Create and Reshape are not listed; a
request AI cannot place points to the existing form. No row-by-row use of AI.

## 13. Analyse with AI

A panel beside the analyses (`components/datastudio/analyse-panel.tsx`), opened by one button above the planned analyses. It has two steps.

**1. Plan.** With a protocol, AI reads the objectives, the planned analyses and the protocol variables with their linked columns, and
proposes one analysis per objective, starting with the characteristics table. Without objectives (a dataset with no project, or a project
with no objectives yet), the person writes the aim in one sentence and may pick the main outcome column; AI proposes the characteristics
table and then the analyses. Once the dataset is linked to a project with objectives, the plan follows the objectives. "Use the protocol's
plan" fills the same list from the planned analyses with no AI and no credits.

**2. Check and run.** Each proposal shows its objective, the method, the variables prefilled, one sentence on why this test, and what to
check first (an assumption, a sparse category). The person ticks, changes (opens the ordinary form, prefilled) or drops each one, then runs
the ticked ones. Every number comes from ToProt's engine, never from AI, and each result is linked to its objective, so the dissertation's
results fill in per objective as before.

**AI proposes, ToProt checks.** `readAnalysePlan` (`lib/datastudio/analyse/plan.ts`) maps each item to the method's fields and checks it with
`validateParams`, the same check every run uses. A proposal that names an unknown column, a wrong kind of column or an unknown objective is
left out with its reason, shown under "Left out". A method above the project's plan shows "Needs Pro" or "Needs Advanced" and is not ticked.
At most 14 proposals.

**What is sent** (`analyseText` in `send.ts`): design, research question, objectives, planned analyses, protocol variables (not identifiers),
and for each column its name, label, type, range and counts, linked columns first. Never a row, never a category's answers, never a private
column. The aim and the typed extra request are capped at 400 and 600 characters. The panel shows the exact text sent.

**Credits.** Feature `data_analyse` (migration `20270403090000_data_analyse.sql`), paid plans only. "Use the protocol's plan", changing a
proposal and running it use no AI.

**Figures.** The plan may add at most one figure per objective where a figure helps (`figures` in `AnalysePlanSchema`), as a Visualization
Studio chart. Each is checked by drawing it once from the data (`readChart` in `lib/datastudio/chart-ai.ts`); one that cannot be drawn is
left out with its reason. "Draw" opens the Visualization Studio with it set up. Factors tables and models get no separate figure: their
forest plot comes with the result, and the panel says so under them.

**Follow-up questions.** Step 2 has "Ask about this plan" (`askAboutPlan` in `analyse-actions.ts`, `FOLLOW_UP_RULES` and `planText` in
`analyse/send.ts`). It sends the same column details and analysis log, the plan on screen as text and the last four turns, and returns an
answer plus any changed or added items, checked by `readAnalysePlan`. A change is shown under its answer and joins the plan only when
the person presses "Add to the plan" (it replaces a not-yet-run row for the same objective and method). Metered as `data_analyse`.

## 14. Describe your chart

A box at the top of the Visualization Studio. The person writes what they want to see ("age by ocular finding"); AI picks the chart type
and columns with a one-line reason (`suggestChart` in `chart-actions.ts`, `CHART_SYSTEM` in `chart-ai.ts`). ToProt draws it once on the
server to check it, then the form is filled and the chart drawn from the data in the browser; the person adjusts it as usual. Sent: the
request and the column lines (`chartText`), the columns the request names first, never a row or a private column. Metered as
`data_analyse` (no new feature or SQL). On a phone the chart shows above its settings.

## 15. Adjust for (factors tables)

The four "factors associated with" tables choose their adjusted model by a rule, `adjustRule` (`lib/datastudio/engine/adjust.ts`):
`protocol` (the main exposure, meaning the first factor the protocol names as an exposure, and every factor it names as a covariate),
`p` (factors with a crude p-value below `cutoff`, 0.2 if empty, read from a crude-only run when the analysis runs), `all`, or `pick`
(by hand; the default for settings saved before this). A form filled from the protocol starts on `protocol`. The set used is written
back to the saved settings, `keyResults.adjust_rule` records the rule, and the methods text says how the set was chosen, so the
results chat can explain it.

Before running, the form shows the set and the model's room (`modelRoom`: people, events in the smaller outcome group or everyone
for a measurement, coefficients after setting aside categories the engine would set aside), with a warning below 10 per coefficient and
how many coefficients the data support. Analyse with AI sets `adjust_rule` too, is told to keep within about 10 events per coefficient,
and a proposal whose model is still too large says so first in its "Check first" line.

## 16. Analysis log

One record per dataset of what was done and why, built from what is already saved (`lib/datastudio/log.ts`, `log-server.ts`):

- **Data steps:** each saved step of each version. Any step may carry a `note` (in `OperationSchema`); Prepare sets it to the request
  the step answered, for example `Asked in Prepare with AI: "visual impairment as worse than 6/18"`. Label-only setting changes in one
  version are counted as one line.
- **Analyses:** each completed run, with how its adjusted factors were chosen (from `adjustRule`) and `result.why`: the reason Analyse
  with AI gave, the planned objective's note, or the suggestion it came from. A re-run keeps the earlier why.
- **Suggestions** (`ds_suggestions`, SQL `20270405090000_ds_suggestions.sql`): one AI step's proposal for another. The results chat may
  return one suggestion with its answer (`SuggestionSchema`); an analysis is kept only if it passes `validateParams` on the dataset's
  current version. It waits in the target step (the Statistical Laboratory, or Prepare) until the person opens or dismisses it. Opening
  only fills the form or the request box; nothing runs by itself. Without the SQL, suggestions are not saved and the chat says so.

`logText` (newest entries that fit 6,000 characters) is sent to the results chat, the analyst's writing tasks (so methods text can say
how factors were chosen), Analyse with AI and Prepare with AI, wrapped as untrusted text, never rows. The Results section shows the log
folded under "Analysis log".

