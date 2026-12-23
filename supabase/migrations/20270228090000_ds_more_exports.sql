-- Data Studio: more dataset exports. Excel, Stata (.dta), SPSS (.sav), an R script and a Stata do-file (each with the CSV) are added
-- to every plan that already includes the Python export (Pro, Advanced and Team). Free keeps CSV. Safe to run more than once.

update public.ds_plan_limits
set exports = array(select distinct e from unnest(exports || array['xlsx', 'dta', 'sav', 'r', 'do']) as e order by e),
    updated_at = now()
where 'python' = any(exports)
  and not (exports @> array['xlsx', 'dta', 'sav', 'r', 'do']);
