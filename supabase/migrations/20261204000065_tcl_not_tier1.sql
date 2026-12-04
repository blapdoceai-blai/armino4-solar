-- Migration 65 (4 Dec 2026): TCL panels are not marked BNEF Tier 1 any more.
-- TCL / TCL Zhonghuan was not found on BloombergNEF's PV module Tier 1 list, Q4 2026 (dated 18 Nov 2026),
-- checked 4 Dec 2026. Billy chose to drop the flag. The panel recommendation then ranks TCL after Tier 1
-- brands, and new designs with a TCL panel get the "not marked BNEF Tier 1 — verify" warning.
-- Saved designs keep their old checks until they are saved again. Safe to run twice.
update public.catalog_items
   set tier1 = false,
       specs = jsonb_set(specs, '{tier1}', 'false'::jsonb),
       specs_source = coalesce(specs_source, '') || case when coalesce(specs_source, '') like '%BNEF Q4 2026%' then '' else '; not on BNEF Tier 1 Q4 2026 (checked 2026-12-04)' end,
       updated_at = now()
 where type = 'panel'
   and lower(brand) in ('tcl', 'tcl solar', 'tcl zhonghuan')
   and (tier1 or coalesce((specs ->> 'tier1')::boolean, false));

-- Check: should return true.
select not exists (
  select 1 from public.catalog_items
   where type = 'panel' and lower(brand) in ('tcl', 'tcl solar', 'tcl zhonghuan')
     and (tier1 or coalesce((specs ->> 'tier1')::boolean, false))
) as tcl_not_tier1;
