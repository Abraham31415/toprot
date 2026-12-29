-- Data Studio: export a dataset for REDCap (one zip with a data dictionary, the data and the steps). It is added to every plan that
-- already includes the SPSS export (Pro, Advanced and Team), as every plan exports to CSV and paid plans to the other formats.
-- Apply before deploying the app: the export menu offers REDCap to everyone, and the server refuses it on a plan without this entry.
-- The version before it ignores the entry, except that the pricing page shows it as "REDCAP". Safe to run more than once.

update public.ds_plan_limits
set exports = array(select distinct e from unnest(exports || array['redcap']) as e order by e),
    updated_at = now()
where 'sav' = any(exports)
  and not ('redcap' = any(exports));
