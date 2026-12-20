-- Complete purchasing list (Billy 2026-12-20): catalog items for the balance-of-system lines the engine now
-- lists (PV disconnect box, conduit, AC panel, bypass, SPDs, backup panel, earthing hardware, battery and
-- inverter accessories), so suppliers and the ARMINO4 team can price them. Lines with no price stay
-- 'buy elsewhere'. Prices only where a supplier list sells the same part (1SOLARMAN 2026-09-26). Safe to re-run.

insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Conduit 25 mm UV-rated PVC/IMC, 3 m length', 'roof-conduit', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'roof-conduit');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Conduit fittings 25 mm (lot)', 'conduit-fittings-25', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'conduit-fittings-25');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Liquid-tight flexible conduit 25 mm, per metre', 'flex-conduit-25', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'flex-conduit-25');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Roof junction box IP65 ≈ 150 × 150 mm', 'roof-junction-box', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'roof-junction-box');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Cable ties UV black nylon 300 mm', 'cable-ties', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'cable-ties');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'mounting', 'Generic', 'Stainless steel PV cable clip', 'pv-cable-clips', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'pv-cable-clips');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'mounting', 'Generic', 'Roof sealant, neutral-cure silicone 300 ml', 'roof-sealant', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'roof-sealant');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'PV disconnect box, IP65 polycarbonate ≈ 12-way DIN', 'pv-combiner-box', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'pv-combiner-box');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'DIN rail 35 mm', 'din-rail', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'din-rail');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'Cable gland M20 IP68', 'cable-gland-m20', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'cable-gland-m20');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'Earth terminal bar, brass 6-way', 'earth-terminal-bar', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'earth-terminal-bar');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'Insulated ferrules 6 mm², pack', 'ferrules-6', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'ferrules-6');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'PV DC danger labels + string ID tags, set', 'pv-labels', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'pv-labels');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Inverter wall backing (fiber-cement board / steel plate)', 'inverter-wall-backing', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'inverter-wall-backing');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Anchor bolt M10 expansion', 'anchor-bolts-m10', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'anchor-bolts-m10');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'CAT6 outdoor shielded cable, per metre (CT extension)', 'ct-extension-cable', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'ct-extension-cable');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Battery rack / stand or wall bracket', 'battery-rack', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'battery-rack');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Copper tube lug 35 mm²', 'battery-lug-35', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'battery-lug-35');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Copper tube lug 50 mm²', 'battery-lug-50', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'battery-lug-50');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Copper tube lug 70 mm²', 'battery-lug-70', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'battery-lug-70');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Copper tube lug 95 mm²', 'battery-lug-95', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'battery-lug-95');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Copper tube lug 120 mm²', 'battery-lug-120', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'battery-lug-120');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Heat-shrink tubing red/black for battery lugs, set', 'heat-shrink-battery', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'heat-shrink-battery');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Battery comms / BMS cable', 'battery-comms-cable', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'battery-comms-cable');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'Solar AC panel, metal panelboard 12–18 way, main lugs', 'solar-ac-panel', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'solar-ac-panel');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'Manual bypass changeover switch 2-pole (I-0-II)', 'bypass-switch', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'bypass-switch');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'AC SPD Type 2, 2-pole', 'ac-spd', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'ac-spd');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'Backup loads panel, panelboard 8–12 way', 'backup-panel', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'backup-panel');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'protection', 'Generic', 'RCCB 2-pole 30 mA type A', 'rccb', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'rccb');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Conduit 32 mm PVC/IMC with fittings, 3 m length', 'ac-conduit-32', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'ac-conduit-32');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'cable', 'Generic', 'Compression lugs for AC wire (lot)', 'compression-lugs-ac', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'compression-lugs-ac');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Panel labels "Dual power source" + breaker schedule, set', 'panel-labels', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'panel-labels');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Bronze acorn clamp for 16 mm ground rod', 'rod-clamp', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'rod-clamp');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Main earth bar, copper 10-way', 'main-earth-bar', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'main-earth-bar');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Ground inspection pit with cover', 'ground-pit', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'ground-pit');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Ground enhancement compound 11 kg bag', 'ground-enhancement', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'ground-enhancement');
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, tier1, avoid)
  select null, 'other', 'Generic', 'Consumables: wire markers, tape, heat-shrink (lot)', 'consumables', '{}'::jsonb, null, false, false
  where not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'consumables');

insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, valid_until, source_file, description)
  select null, c.id, s.id, 630, '2026-09-26', null, '1SOLARMAN price list 2026-09-26 (from Billy 2026-11-30)', 'Suntree AC SPD 2P SUP1-40-AC400V2P2040K'
  from public.catalog_items c, public.suppliers s
  where c.company_id is null and c.engine_key = 'ac-spd' and s.company_id is null and s.name = '1SOLARMAN'
    and not exists (select 1 from public.supplier_prices x where x.company_id is null and x.catalog_item_id = c.id and x.supplier_id = s.id and x.price_date = '2026-09-26');
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, valid_until, source_file, description)
  select null, c.id, s.id, 550, '2026-09-26', null, '1SOLARMAN price list 2026-09-26 (from Billy 2026-11-30)', 'Distribution box HT 12-way'
  from public.catalog_items c, public.suppliers s
  where c.company_id is null and c.engine_key = 'backup-panel' and s.company_id is null and s.name = '1SOLARMAN'
    and not exists (select 1 from public.supplier_prices x where x.company_id is null and x.catalog_item_id = c.id and x.supplier_id = s.id and x.price_date = '2026-09-26');
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, valid_until, source_file, description)
  select null, c.id, s.id, 20, '2026-09-26', null, '1SOLARMAN price list 2026-09-26 (from Billy 2026-11-30)', 'Battery lug 35 mm² SC35-8-E'
  from public.catalog_items c, public.suppliers s
  where c.company_id is null and c.engine_key = 'battery-lug-35' and s.company_id is null and s.name = '1SOLARMAN'
    and not exists (select 1 from public.supplier_prices x where x.company_id is null and x.catalog_item_id = c.id and x.supplier_id = s.id and x.price_date = '2026-09-26');

-- Check: every new engine key has a catalog item
select count(*) = 37 as all_items_added from public.catalog_items where company_id is null and engine_key in ('roof-conduit', 'conduit-fittings-25', 'flex-conduit-25', 'roof-junction-box', 'cable-ties', 'pv-cable-clips', 'roof-sealant', 'pv-combiner-box', 'din-rail', 'cable-gland-m20', 'earth-terminal-bar', 'ferrules-6', 'pv-labels', 'inverter-wall-backing', 'anchor-bolts-m10', 'ct-extension-cable', 'battery-rack', 'battery-lug-35', 'battery-lug-50', 'battery-lug-70', 'battery-lug-95', 'battery-lug-120', 'heat-shrink-battery', 'battery-comms-cable', 'solar-ac-panel', 'bypass-switch', 'ac-spd', 'backup-panel', 'rccb', 'ac-conduit-32', 'compression-lugs-ac', 'panel-labels', 'rod-clamp', 'main-earth-bar', 'ground-pit', 'ground-enhancement', 'consumables');
