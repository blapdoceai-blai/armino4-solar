-- Equipment tab (migration 85): the ARMINO4 team sees every shared panel, inverter and battery, hidden ones too,
-- with price, datasheet and use counts; installers and suppliers are refused.
\set ON_ERROR_STOP 1
\ir ../migrations/20261210000085_equipment_monitor.sql

insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-000000000001', 'owner@sun.test'),
  ('ad000000-0000-0000-0000-000000000001', 'team@armino4.test');
insert into public.companies (id, name) values ('c1000000-0000-0000-0000-000000000000', 'Sun Co'), ('d1000000-0000-0000-0000-000000000000', 'Other Co');
insert into public.profiles (user_id, company_id, role) values
  ('c0000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000000', 'owner');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');

-- Four test products: priced with PDF, hidden for no price, hidden for no datasheet, removed (rejected).
insert into public.catalog_items (id, company_id, type, brand, model, engine_key, datasheet_path, specs_source, status, hidden_no_price) values
  ('11000000-0000-0000-0000-000000000001', null, 'panel', 'Zeta', 'ZP-600 600 W', 'zeta-600', 'armino4/zeta.pdf', 'read', 'approved', false),
  ('11000000-0000-0000-0000-000000000002', null, 'inverter', 'Zeta', 'ZI-8K 8 kW', 'zeta-8k', null, 'Zeta datasheet v1, typed 2026-12-01', 'approved', true),
  ('11000000-0000-0000-0000-000000000003', null, 'battery', 'Zeta', 'ZB-16 16 kWh', 'zeta-16', null, null, 'retired', true),
  ('11000000-0000-0000-0000-000000000004', null, 'battery', 'Zeta', 'ZB-old', 'zeta-old', null, null, 'rejected', false);
-- The insert trigger hides new shared equipment until priced; set the panel back as shown.
update public.catalog_items set hidden_no_price = false where id = '11000000-0000-0000-0000-000000000001';

insert into public.suppliers (id, company_id, name) values
  ('5b000000-0000-0000-0000-000000000001', null, 'Alpha Solar'),
  ('5b000000-0000-0000-0000-000000000002', null, 'Beta Solar'),
  ('5b000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000000', 'Sun Co own list');
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, stock, captured_at) values
  (null, '11000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001', 6500, '2026-12-01', 'a.pdf', null, now() - interval '2 days'),
  (null, '11000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000002', 6100, '2026-12-05', 'b.pdf', null, now() - interval '2 days'),
  -- Beta's newest row is out of stock: Beta no longer counts, so Alpha's ₱6,500 is the cheapest.
  (null, '11000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000002', 6000, '2026-12-08', 'b2.pdf', 'out_of_stock', now()),
  -- An installer's own price is counted, never shown.
  ('c1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000003', 5000, '2026-12-09', 'own', null, now());

-- One real client design + quote using the panel and the inverter; a test client's design is left out.
insert into public.clients (id, company_id, name) values
  ('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000000', 'Juan Cruz'),
  ('e1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000000', 'TEST E2E');
update public.clients set is_test = true where name = 'TEST E2E';
insert into public.sites (id, company_id, client_id, name) values
  ('f1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000000', 'e1000000-0000-0000-0000-000000000001', 'Home'),
  ('f1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000000', 'e1000000-0000-0000-0000-000000000002', 'Home');
insert into public.surfaces (id, company_id, site_id, name, type) values
  ('f2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000000', 'f1000000-0000-0000-0000-000000000001', 'Roof', 'roof'),
  ('f2000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000000', 'f1000000-0000-0000-0000-000000000002', 'Roof', 'roof');
insert into public.designs (id, company_id, client_id, site_id, option_label, assumptions, inverter_id, status) values
  ('d0000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000000', 'e1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'Good', '{}', '11000000-0000-0000-0000-000000000002', 'checked'),
  ('d0000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000000', 'e1000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000002', 'Good', '{}', '11000000-0000-0000-0000-000000000002', 'checked');
insert into public.design_arrays (company_id, design_id, surface_id, panel_id, count) values
  ('c1000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 12),
  ('c1000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000002', 'f2000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', 12);
insert into public.quotes (company_id, design_id, status) values
  ('c1000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001', 'draft'),
  ('c1000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000002', 'draft');

set role authenticated;
set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000001';
do $$ begin
  perform * from public.list_equipment_monitor();
  raise exception 'FAIL installer listed the equipment monitor';
exception when insufficient_privilege then raise notice 'ok   installers cannot open the Equipment list'; end $$;
reset request.jwt.claim.sub;
do $$ begin
  perform * from public.list_equipment_monitor();
  raise exception 'FAIL signed-out caller listed the equipment monitor';
exception when insufficient_privilege then raise notice 'ok   signed-out callers are refused'; end $$;

set request.jwt.claim.sub = 'ad000000-0000-0000-0000-000000000001';
do $$
declare p record; i record; b record;
begin
  select * into p from public.list_equipment_monitor() where id = '11000000-0000-0000-0000-000000000001';
  select * into i from public.list_equipment_monitor() where id = '11000000-0000-0000-0000-000000000002';
  select * into b from public.list_equipment_monitor() where id = '11000000-0000-0000-0000-000000000003';
  if p.price_php <> 6500 or p.price_supplier <> 'Alpha Solar' or p.price_date <> '2026-12-01' then
    raise exception 'FAIL cheapest current shared price: % % %', p.price_php, p.price_supplier, p.price_date; end if;
  if p.priced_suppliers <> 1 or p.other_prices <> 1 then raise exception 'FAIL supplier counts % %', p.priced_suppliers, p.other_prices; end if;
  raise notice 'ok   price = cheapest current shared price (out of stock left out), installer prices only counted';
  if p.designs <> 1 or p.quotes <> 1 or p.last_quoted_at is null then raise exception 'FAIL panel use % %', p.designs, p.quotes; end if;
  if i.designs <> 1 or i.quotes <> 1 then raise exception 'FAIL inverter use % %', i.designs, i.quotes; end if;
  if b.designs <> 0 or b.quotes <> 0 or b.last_quoted_at is not null then raise exception 'FAIL battery use'; end if;
  raise notice 'ok   designs and quotes counted, test clients left out';
  if i.price_php is not null or not i.hidden_no_price or i.specs_source is null or i.datasheet_path is not null then raise exception 'FAIL inverter row'; end if;
  if b.status <> 'retired' then raise exception 'FAIL retired battery row'; end if;
  raise notice 'ok   hidden products listed with their state';
  if exists (select 1 from public.list_equipment_monitor() where id = '11000000-0000-0000-0000-000000000004') then
    raise exception 'FAIL rejected product listed'; end if;
  if exists (select 1 from public.list_equipment_monitor() m where m.type not in ('panel', 'inverter', 'battery')) then
    raise exception 'FAIL accessories listed'; end if;
  raise notice 'ok   removed products and accessories left out';
end $$;
reset role;

\ir ../migrations/20261210000085_equipment_monitor.sql
do $$ begin raise notice 'ok   migration 85 applies twice'; end $$;
