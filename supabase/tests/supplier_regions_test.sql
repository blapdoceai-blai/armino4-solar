-- Supplier regions (migration 62): suppliers record where they deliver; companies and clients a
-- region; latest_prices carries the supplier's area; only the supplier, the installer that owns a
-- typed-in supplier or the ARMINO4 team (typed-in lists only) set an area; an installer's new typed-in
-- supplier starts in the company's region; the cheaper-supplier alert only suggests suppliers that
-- deliver to the job's region.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000038_price_alerts.sql
\ir ../migrations/20261204000062_supplier_regions.sql
\ir ../migrations/20261204000062_supplier_regions.sql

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
select public.t_expect(true, 'migration 62 applies twice without errors');

insert into public.companies (id, name, region) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Cebu Installer', 'VII'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Manila Installer', 'NCR');
-- Migration 77: prices, purchasing lists and quotes need an open list or a plan; these companies have a plan.
update public.company_billing set plan = 'enterprise', plan_until = null;
insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000004'),
  ('b0000000-0000-0000-0000-000000000001'), ('5a000000-0000-0000-0000-000000000001'), ('ad000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');

select public.t_expect_error($q$insert into public.clients (company_id, name, region) values ('aaaaaaaa-0000-0000-0000-000000000000', 'X', 'Region 7')$q$, 'unknown client region refused');

insert into public.catalog_items (id, company_id, type, brand, model, specs) values
  ('11000000-0000-0000-0000-000000000001', null, 'panel', 'PanelCo', 'P-620', '{}'),
  ('11000000-0000-0000-0000-000000000002', null, 'inverter', 'InvCo', 'H-8K', '{}');
insert into public.suppliers (id, company_id, name, island_group, regions_served, delivers_nationwide) values
  ('22000000-0000-0000-0000-000000000001', null, 'Manila Supply', 'luzon', '{NCR}', false),
  ('22000000-0000-0000-0000-000000000002', null, 'Manila Cheap', 'luzon', '{NCR}', false),
  ('22000000-0000-0000-0000-000000000003', null, 'Cebu Supply', 'visayas', '{VII}', false),
  ('22000000-0000-0000-0000-000000000004', null, 'Visayas Wide', 'visayas', '{}', false),
  ('22000000-0000-0000-0000-000000000005', null, 'Nationwide Co', 'luzon', '{NCR}', true);
update public.suppliers set registered_at = now() where id = '22000000-0000-0000-0000-000000000003';
insert into public.supplier_members (user_id, supplier_id) values ('5a000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000003');

select public.t_expect(public.supplier_serves_region('22000000-0000-0000-0000-000000000001', 'NCR')
  and not public.supplier_serves_region('22000000-0000-0000-0000-000000000001', 'VII')
  and public.supplier_serves_region('22000000-0000-0000-0000-000000000004', 'NIR')
  and not public.supplier_serves_region('22000000-0000-0000-0000-000000000004', 'XI')
  and public.supplier_serves_region('22000000-0000-0000-0000-000000000005', 'BARMM')
  and public.supplier_serves_region('22000000-0000-0000-0000-000000000001', null),
  'serves: listed region, whole island group when none listed, nationwide, any supplier without a job region');

-- Prices: before the quote, then cheaper ones after it.
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, captured_at) values
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000003', 6500, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000003', 80000, current_date - 7, 'list', now() - interval '7 days');
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file) values
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000002', 5000, current_date, 'list'),   -- Manila only
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000004', 6200, current_date, 'list'),   -- Visayas
  (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000002', 60000, current_date, 'list'),  -- Manila only
  (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000005', 78000, current_date, 'list');  -- nationwide

insert into public.clients (id, company_id, name, region) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Cebu client', null),
  ('c0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Davao client', 'XI');
insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Better', '{}'),
  ('d0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'Better', '{}');
insert into public.boms (id, company_id, design_id) values
  ('b0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000002');
insert into public.bom_lines (company_id, bom_id, catalog_item_id, description, section, qty, unit_price, supplier_id, price_date, sort_order)
select 'aaaaaaaa-0000-0000-0000-000000000000', b, i, d, s::public.bom_section, q, p, '22000000-0000-0000-0000-000000000003', current_date - 7, n
from (values
  ('b0000000-0000-0000-0000-000000000001'::uuid, '11000000-0000-0000-0000-000000000001'::uuid, 'PanelCo P-620', 'panels', 16, 6500, 1),
  ('b0000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000002', 'InvCo H-8K', 'inverter', 1, 80000, 2),
  ('b0000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', 'PanelCo P-620', 'panels', 16, 6500, 1),
  ('b0000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000002', 'InvCo H-8K', 'inverter', 1, 80000, 2)) v(b, i, d, s, q, p, n);
insert into public.quotes (id, company_id, design_id, status, total_php, issued_on, valid_until, quote_no, price_snapshot, created_at) values
  ('f0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001', 'sent', 500000, current_date - 3, current_date + 27, 'Q-1', '{"draft":false}', now() - interval '3 days'),
  ('f0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000002', 'sent', 500000, current_date - 3, current_date + 27, 'Q-2', '{"draft":false}', now() - interval '3 days');

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) > 0 and bool_and(supplier_island is not null) from public.latest_prices),
  'latest_prices carries the supplier''s island group');
create temporary table t_a as select * from public.price_alerts();
select public.t_expect((select string_agg(client_name || ':' || description || '@' || other_supplier_name, ',' order by client_name, description) from t_a where kind = 'cheaper_elsewhere')
  = 'Cebu client:InvCo H-8K@Nationwide Co,Cebu client:PanelCo P-620@Visayas Wide,Davao client:InvCo H-8K@Nationwide Co',
  'cheaper elsewhere: Cebu job (company region) gets Visayas and nationwide suppliers, Davao job only nationwide; the cheaper Manila-only prices are never suggested');

-- Areas: the installer cannot change a shared or registered supplier; its own typed-in supplier starts in the company region.
select public.t_expect_error($q$select public.set_supplier_area('22000000-0000-0000-0000-000000000001', 'visayas', '{}', null, false)$q$, 'installer cannot change a shared supplier''s area');
insert into public.suppliers (id, name) values ('22000000-0000-0000-0000-000000000009', 'Our hardware store');
select public.t_expect((select island_group = 'visayas' and regions_served = '{VII}' from public.suppliers where id = '22000000-0000-0000-0000-000000000009'),
  'a new typed-in supplier starts in the company''s region (VII)');
select public.set_supplier_area('22000000-0000-0000-0000-000000000009', 'visayas', array['VII', 'VI', 'VII'], 'Cebu City, Mandaue', false);
select public.t_expect((select regions_served = '{VI,VII}' and cities_served = 'Cebu City, Mandaue' from public.suppliers where id = '22000000-0000-0000-0000-000000000009'),
  'installer sets its own supplier''s area (regions sorted, duplicates dropped)');
select public.t_expect_error($q$select public.set_supplier_area('22000000-0000-0000-0000-000000000009', 'visayas', '{R7}', null, false)$q$, 'unknown region refused');
select public.t_expect_error($q$select public.set_supplier_area('22000000-0000-0000-0000-000000000009', null, '{}', null, true)$q$, 'island group required');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect_error($q$select public.set_supplier_area('22000000-0000-0000-0000-000000000009', 'luzon', '{}', null, false)$q$, 'crew cannot change an area');
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.set_supplier_area('22000000-0000-0000-0000-000000000003', 'visayas', array['VII', 'NIR'], null, false);
select public.t_expect_error($q$select public.set_supplier_area('22000000-0000-0000-0000-000000000004', 'luzon', '{}', null, true)$q$, 'a supplier cannot change another supplier''s area');
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.set_supplier_area('22000000-0000-0000-0000-000000000001', 'luzon', array['NCR', 'IV-A'], null, false);
select public.t_expect_error($q$select public.set_supplier_area('22000000-0000-0000-0000-000000000003', 'luzon', '{}', null, true)$q$, 'the team leaves a registered supplier''s own area alone');
reset role;
select public.t_expect((select regions_served = '{NIR,VII}' from public.suppliers where id = '22000000-0000-0000-0000-000000000003')
  and (select regions_served = '{IV-A,NCR}' from public.suppliers where id = '22000000-0000-0000-0000-000000000001'),
  'the supplier sets its own area; the ARMINO4 team sets a typed-in list''s area');
