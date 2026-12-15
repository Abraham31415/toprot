-- Claude Sonnet 5.5 cache-read price.
--
-- Additive and safe to run more than once. Depends on the AI credit system (20261109120000_ai_usage_credits.sql).
--
-- The assistant and PDF Compare now use prompt caching. Anthropic prices a Sonnet 5.5 cache read at $0.10 per million tokens; the row
-- had $0.20, which would have charged users twice the real cost of every cached token. Prices are in micro-USD per million tokens
-- ($1.00 / MTok = 1,000,000), as in the rest of this table. Nothing else in the row changes.

update public.ai_model_pricing
   set cache_read_micro_per_mtok = 100000,
       cache_prices_verified     = true,
       pricing_verified_on       = date '2026-12-10',
       source                    = 'Anthropic pricing (cache read corrected to $0.10 / MTok)',
       updated_at                = now()
 where model_id = 'claude-sonnet-5-5'
   and cache_read_micro_per_mtok <> 100000;
