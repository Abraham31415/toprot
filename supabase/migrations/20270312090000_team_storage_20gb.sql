-- Team storage total: 20 GB shared by the team, as the plan says (was 50 GB, set in 20261202090000_ds_account_storage.sql).
--   Account storage   Free 250 MB   Pro 5 GB   Advanced 20 GB   Team 20 GB shared by the team
-- Read by ds_project_limits, ds_storage_usage, the form-response storage guard and the team documents total, and shown on the pricing
-- page, so this one row is the whole change. Nothing already stored is removed: a team above 20 GB keeps its data, and new datasets,
-- saved versions, documents and form responses are refused (storage_full) until it is back under the total.
-- Safe to run more than once.

update public.ds_plan_limits set max_account_storage_bytes = 21474836480, updated_at = now()   -- 20 GB
 where plan_key = 'team' and max_account_storage_bytes is distinct from 21474836480;
