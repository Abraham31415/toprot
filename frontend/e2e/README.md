# End-to-end tests (Playwright)

These tests open ToProt in a real browser (Chromium) at phone width (Pixel 7) and laptop width (1366 × 768).
GitHub runs them on every pull request (`.github/workflows/e2e.yml`), so a broken screen shows on the PR before it is merged.

## What they use

- A throwaway local Supabase started in the CI job, with every file in `supabase/migrations` applied. Never the live
  database: the signed-in tests skip themselves unless `NEXT_PUBLIC_SUPABASE_URL` is a 127.0.0.1 or localhost address.
- Test accounts made fresh on every run (addresses end in `@example.test`). No AI, email or payment keys: nothing is
  charged or sent.

## What they check

| File | What it does |
| --- | --- |
| `global.setup.ts` | Makes one test account per screen size (on a test Pro plan, so the meta-analysis can run; nothing is charged), a study with a questionnaire and a systematic review, and logs in through the login form. |
| `microsoft-signin.spec.ts` | "Sign in with Microsoft" shows on log-in and sign-up and sends the browser to Microsoft's sign-in (stopped at Supabase's redirect, with the made-up client the CI Supabase is given); a cancelled sign-in says so. |
| `public.spec.ts` | Public pages load and fit the screen; the dashboard sends a signed-out visitor to log in. |
| `account.spec.ts` | Sign up, a wrong password, log in, start a cross-sectional study and a systematic review. |
| `protocol.spec.ts` | Save a protocol section, build the protocol document, download it as Word. |
| `ai-draft-row.spec.ts` | An AI-drafted Background part keeps its controls on one line: the AI draft tag (which opens what it means), Accept, Add references (search or library) and Draft. |
| `framework.spec.ts` | Give variables a group, draft the conceptual framework (one box per group, confounders marked) and open it full screen with zoom. |
| `questionnaire.spec.ts` | Publish a questionnaire, enter a response, answer by public link, send to Data Studio. |
| `review.spec.ts` | Import a RIS file, screen two studies in, extract their counts with the prevalence form, send them to Data Studio, pool them (meta-analysis of prevalence), see them on risk of bias. |
| `dissertation-results.spec.ts` | A dissertation places a Data Studio result linked to an objective under that objective in the Findings chapter when it opens, once; an AI draft of the results text shows a number not found in the result, and Accept makes it ordinary text. |
| `redcap-export.spec.ts` | Export a dataset from Data Studio for REDCap: the plan check lets a Pro project through, the downloaded zip holds a data dictionary and data with the same fields, and the screen says to use a new, empty project. |
| `pages.spec.ts` | Every main signed-in page opens without an error and fits the screen. |

Every page check also fails on uncaught browser errors and on anything that makes the page wider than the screen.

## Running them yourself

```
cd frontend
npx supabase@3.8.0 init --workdir /tmp/toprot-e2e   # once
node e2e/supabase/copy-migrations.mjs ../supabase/migrations /tmp/toprot-e2e/supabase/migrations
npx supabase@3.8.0 start --workdir /tmp/toprot-e2e
# put the printed API URL, anon key and service role key in .env.local, then:
npm run build && npx playwright install chromium && npm run e2e
```

Without a local Supabase, `npm run e2e` still runs the public-page tests and skips the rest.
