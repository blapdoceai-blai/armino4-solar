-- Migration 68 (2026-12-06): link the checked Deye SUN-6K-SG06LP1-EU-BM2 datasheet to the built-in Deye 6 kW.
--
-- The built-in product 'deye-sun-6k-sg06lp1' (One Solar ₱45,000, "Deye 1P 6 kW hybrid 18/18 A (SUN-6K-SG06LP1)")
-- was added on Dec 1 with values borrowed from the SG05LP1 sheet, tagged "(specs unverified)". On Dec 6 the
-- SUN-3-6K-SG06LP1 sheet was read and its models added as new products, all checked automatically, but the
-- 6 kW came in as "SUN-6K-SG06LP1-EU-BM2", whose model code doesn't match the built-in one
-- ("SUN-6K-SG06LP1-EU"), so the two were never joined. Designs kept the unverified built-in (it has the price).
--
-- This copies the checked values and the datasheet onto the built-in product (same id, same prices, same
-- engine id, so saved designs and quotes keep working), moves any price or battery pairing from the
-- duplicate, and retires the duplicate. Re-runnable: does nothing once the duplicate is retired.

do $$
declare
  o public.catalog_items;   -- built-in, priced
  b public.catalog_items;   -- read from the datasheet, checked
  v_model text := 'Deye SUN-6K-SG06LP1-EU-BM2 6 kW';
begin
  select * into o from public.catalog_items
   where engine_key = 'deye-sun-6k-sg06lp1' and company_id is null;
  if o.id is null then raise notice 'Built-in Deye 6 kW not found: nothing to do'; return; end if;

  select * into b from public.catalog_items
   where id <> o.id and type = 'inverter' and company_id is null and status <> 'rejected'
     and public.catalog_model_key(brand, model) = 'sun6ksg06lp1eubm2'
     and specs_review = 'checked'
   order by specs_checked_at desc nulls last
   limit 1;
  if b.id is null then raise notice 'No checked SUN-6K-SG06LP1-EU-BM2 product (already linked?): nothing to do'; return; end if;

  -- Checked values on the built-in product. Keeps its engine id; fields the reading lacks keep the old values.
  update public.catalog_items c set
    model           = v_model,
    specs           = ((o.specs || b.specs) - 'specsUnverified')
                      || jsonb_build_object('id', o.engine_key, 'brand', 'Deye', 'model', v_model),
    specs_review    = 'checked',
    specs_checked_as = b.specs_checked_as,
    specs_checked_by = b.specs_checked_by,
    specs_checked_at = b.specs_checked_at,
    specs_reading   = b.specs_reading,
    specs_problems  = b.specs_problems,
    datasheet_path  = coalesce(b.datasheet_path, c.datasheet_path),
    source_supplier = coalesce(c.source_supplier, b.source_supplier),
    specs_source    = coalesce(b.specs_source, 'Checked against the SUN-3-6K-SG06LP1 datasheet')
                      || '; joined to the built-in Deye 6 kW on 2026-12-06 (migration 68)',
    updated_at      = now()
  where c.id = o.id;

  -- Any price or battery pairing on the duplicate moves to the built-in product.
  update public.supplier_prices set catalog_item_id = o.id where catalog_item_id = b.id;
  insert into public.compatibility (company_id, inverter_id, battery_id, max_parallel, verified_by, verified_on, document_path)
    select company_id, o.id, battery_id, max_parallel, verified_by, verified_on, document_path
      from public.compatibility where inverter_id = b.id
    on conflict do nothing;
  delete from public.compatibility where inverter_id = b.id;

  -- Retire the duplicate: hidden from everyone, and out of the equipment lists.
  update public.catalog_items set
    status = 'rejected',
    engine_key = null,
    review_note = 'Same product as the built-in Deye SUN-6K-SG06LP1 (One Solar price); its checked values were moved there on 2026-12-06 (migration 68).',
    updated_at = now()
  where id = b.id;
end $$;

-- Check: one visible Deye 6 kW, checked, priced, no "unverified" flag.
select
  c.model,
  c.specs_review = 'checked'                        as specs_checked,
  not (c.specs ? 'specsUnverified')                 as no_unverified_flag,
  c.specs ->> 'maxInputCurrentPerMpptA'             as amps_per_mppt,
  c.specs ->> 'mpptCount'                           as mppts,
  (select count(*) from public.supplier_prices p where p.catalog_item_id = c.id) > 0 as has_price,
  (select count(*) from public.catalog_items d
    where d.status <> 'rejected' and d.type = 'inverter'
      and public.catalog_model_key(d.brand, d.model) like 'sun6ksg06lp1eu%') = 1 as one_6kw_left
from public.catalog_items c
where c.engine_key = 'deye-sun-6k-sg06lp1' and c.company_id is null;
