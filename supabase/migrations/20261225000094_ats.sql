-- ATS on the schematic and purchasing list (Billy 2026-12-25): catalog items for the 2-pole automatic transfer
-- switches the engine can list, with the 1SOLARMAN prices (list 2026-09-26). No tables or rules change. Safe to re-run.

insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'Automatic transfer switch (ATS) ' || a || ' A 2-pole 230 V', 'ats-2p-' || a, '{}'::jsonb, null, false, false
  from unnest(array[63, 100, 125, 160, 200, 250]) a
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'ats-2p-' || a);

insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, valid_until, source_file, description)
  select null, c.id, s.id, v.price, '2026-09-26', null, '1SOLARMAN price list 2026-09-26 (from Billy 2026-11-30)', v.description
  from (values
    ('ats-2p-63', 3200, 'Suntree ATS 2P 63 A SQ8W-63-AC230V2P63A'),
    ('ats-2p-100', 4500, 'Suntree ATS 2P 100 A SQ8W-100-AC230V2P'),
    ('ats-2p-125', 4500, 'Suntree ATS 2P 125 A SQ8M-125-AC230V2P'),
    ('ats-2p-160', 5600, 'Suntree ATS 2P 160 A SQ8M-250-AC230V2P'),
    ('ats-2p-200', 5800, 'Suntree ATS 2P 200 A SQ8M-250-AC230V2P'),
    ('ats-2p-250', 6000, 'Suntree ATS 2P 250 A SQ8M-250-AC230V2P')
  ) as v(engine_key, price, description)
  join public.catalog_items c on c.company_id is null and c.engine_key = v.engine_key
  join public.suppliers s on s.company_id is null and s.name = '1SOLARMAN'
  where not exists (select 1 from public.supplier_prices x where x.company_id is null and x.catalog_item_id = c.id and x.supplier_id = s.id and x.price_date = '2026-09-26');

-- Check: should say true
select count(*) = 6 as ats_items_priced
  from public.catalog_items c
  where c.company_id is null and c.engine_key like 'ats-2p-%'
    and exists (select 1 from public.supplier_prices x where x.catalog_item_id = c.id);
