-- Cheaper supplier alert (migration 39): a sent quote is flagged when another supplier the company
-- can see now sells a quoted item for less (posted after the quote), with the saving; mounting,
-- unseen suppliers, out-of-stock, expired, unmet minimum orders, older prices and other companies'
-- dealer prices are left out; the company's own dealer price counts; the quoted supplier's own
-- changes still show.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000038_price_alerts.sql
\ir ../migrations/20261202000039_cheaper_supplier_alerts.sql

create or replace function public.t_expect_error(q text, label text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    raise notice 'ok   (blocked) %: %', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL %: expected an error but the statement succeeded', label;
end $$;
create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
grant execute on function public.t_expect_error(text, text), public.t_expect(boolean, text) to authenticated, anon, service_role;
select public.t_expect(true, 'migrations 38 + 39 apply twice without errors');

insert into public.companies (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000004'), ('a0000000-0000-0000-0000-000000000009'),
  ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'client'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');

-- Shared catalog and two public suppliers.
insert into public.catalog_items (id, company_id, type, brand, model, specs) values
  ('11000000-0000-0000-0000-000000000001', null, 'panel', 'PanelCo', 'P-620', '{}'),
  ('11000000-0000-0000-0000-000000000002', null, 'inverter', 'InvCo', 'H-8K', '{}'),
  ('11000000-0000-0000-0000-000000000003', null, 'battery', 'BatCo', 'B-16', '{}'),
  ('11000000-0000-0000-0000-000000000004', null, 'mounting', 'RailCo', 'Rail 2.4 m', '{}'),
  ('11000000-0000-0000-0000-000000000005', null, 'cable', 'CableCo', 'PV 6 mm²', '{}');
insert into public.suppliers (id, company_id, name) values
  ('22000000-0000-0000-0000-000000000001', null, 'Supplier One'),
  ('22000000-0000-0000-0000-000000000002', null, 'Supplier Two');

-- Prices before the quotes (a week ago).
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, captured_at) values
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000001', 6000, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000001', 80000, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000003', '22000000-0000-0000-0000-000000000001', 120000, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000004', '22000000-0000-0000-0000-000000000001', 540, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000005', '22000000-0000-0000-0000-000000000002', 7200, current_date - 7, 'list', now() - interval '7 days');

insert into public.suppliers (id, company_id, name, listed) values
  ('22000000-0000-0000-0000-000000000003', null, 'Unlisted Supplier', false),
  ('22000000-0000-0000-0000-000000000004', null, 'Linked Supplier', false);
insert into public.supplier_links (supplier_id, company_id) values ('22000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000');

insert into public.clients (id, company_id, name) values ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client');
insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Better', '{}');
insert into public.boms (id, company_id, design_id) values ('b0000000-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000011');
insert into public.bom_lines (company_id, bom_id, catalog_item_id, description, section, qty, unit_price, supplier_id, price_date, sort_order) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000011', '11000000-0000-0000-0000-000000000001', 'PanelCo P-620', 'panels', 16, 6000, '22000000-0000-0000-0000-000000000001', current_date - 7, 1),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000011', '11000000-0000-0000-0000-000000000002', 'InvCo H-8K', 'inverter', 1, 80000, '22000000-0000-0000-0000-000000000001', current_date - 7, 2),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000011', '11000000-0000-0000-0000-000000000003', 'BatCo B-16', 'battery', 1, 120000, '22000000-0000-0000-0000-000000000001', current_date - 7, 3),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000011', '11000000-0000-0000-0000-000000000004', 'Rail 2.4 m', 'mounting', 10, 540, '22000000-0000-0000-0000-000000000001', current_date - 7, 4),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000011', '11000000-0000-0000-0000-000000000005', 'PV cable 6 mm², 100 m', 'dc', 1, 7200, '22000000-0000-0000-0000-000000000002', current_date - 7, 5);
insert into public.quotes (id, company_id, design_id, status, total_php, issued_on, valid_until, quote_no, price_snapshot, created_at) values
  ('f0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000011', 'sent', 500000, current_date - 3, current_date + 27, 'Q-1', '{"draft":false}', now() - interval '3 days');

-- Before the quote: Supplier Two already sold the inverter cheaper (the installer chose anyway): no alert.
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, captured_at) values
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000001', 6000, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000001', 80000, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000003', '22000000-0000-0000-0000-000000000001', 120000, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000004', '22000000-0000-0000-0000-000000000001', 540, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000005', '22000000-0000-0000-0000-000000000002', 7200, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000002', 79000, current_date - 7, 'list', now() - interval '7 days');

-- After the quote:
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, stock, min_qty, valid_until, for_company_id) values
  -- panel: Supplier Two ₱5,800 and Linked Supplier ₱5,700 (cheapest wins); Unlisted ₱5,000 is not visible
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000002', 5800, current_date, 'list', 'in_stock', null, null, null),
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000004', 5700, current_date, 'list', 'in_stock', null, null, null),
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000003', 5000, current_date, 'list', 'in_stock', null, null, null),
  -- battery: cheaper but out of stock, cheaper but expired, cheaper only from 10 pieces, cheaper for company B only
  (null, '11000000-0000-0000-0000-000000000003', '22000000-0000-0000-0000-000000000002', 100000, current_date, 'list', 'out_of_stock', null, null, null),
  (null, '11000000-0000-0000-0000-000000000003', '22000000-0000-0000-0000-000000000004', 101000, current_date - 30, 'list', 'in_stock', null, current_date - 1, null),
  (null, '11000000-0000-0000-0000-000000000003', '22000000-0000-0000-0000-000000000004', 102000, current_date, 'list', 'in_stock', 10, null, 'bbbbbbbb-0000-0000-0000-000000000000'),
  -- rails: cheaper elsewhere, but mounting is bought as a set
  (null, '11000000-0000-0000-0000-000000000004', '22000000-0000-0000-0000-000000000002', 400, current_date, 'list', 'in_stock', null, null, null),
  -- cable: a dealer price for company A from the linked supplier
  (null, '11000000-0000-0000-0000-000000000005', '22000000-0000-0000-0000-000000000004', 6900, current_date, 'list', 'in_stock', null, null, 'aaaaaaaa-0000-0000-0000-000000000000');
-- The quoted supplier also cut its panel to ₱5,900 (a "down" alert); the saving elsewhere is measured from ₱5,900.
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file)
  values (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000001', 5900, current_date, 'list');

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
create temporary table t_a as select * from public.price_alerts();
select public.t_expect((select string_agg(kind || ':' || description || coalesce('@' || other_supplier_name, ''), ',' order by kind, description) from t_a)
  = 'cheaper_elsewhere:PV cable 6 mm², 100 m@Linked Supplier,cheaper_elsewhere:PanelCo P-620@Linked Supplier,down:PanelCo P-620',
  'panel and cable cheaper elsewhere; inverter (cheaper before the quote), battery (out of stock, expired, min order, other company) and rails (a set) are not');
select public.t_expect((select current_price_php = 5700 and impact_php = -3200 and supplier_name = 'Supplier One'
                        from t_a where kind = 'cheaper_elsewhere' and description = 'PanelCo P-620'),
  'panel: ₱5,700 at Linked Supplier, 16 × ₱200 below the quoted supplier''s ₱5,900 now = ₱3,200 saving');
select public.t_expect((select current_price_php = 6900 and impact_php = -300 from t_a where description like 'PV cable%'),
  'cable: the company''s dealer price from a linked supplier counts');
select public.t_expect((select other_supplier_name is null from t_a where kind = 'down'), 'the quoted supplier''s own change names no other supplier');

select public.mark_price_alerts_seen('f0000000-0000-0000-0000-000000000001');
select public.t_expect((select count(*) = 0 from public.price_alerts()), 'Mark as seen hides cheaper-supplier alerts too');
reset role;
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, captured_at)
  values (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000002', 75000, current_date, 'list', now() + interval '1 minute');
set role authenticated;
select public.t_expect((select count(*) = 1 and min(impact_php) = -5000 and min(other_supplier_name) = 'Supplier Two' from public.price_alerts()),
  'a new cheaper price after "seen" shows again (inverter ₱75,000 vs ₱80,000)');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect_error($q$select * from public.price_alerts()$q$, 'crew still refused');
reset role;
