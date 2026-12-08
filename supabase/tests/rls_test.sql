-- RLS and integrity tests for the Phase 1 schema. Run via tests/run.sh.
\set ON_ERROR_STOP 1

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
grant execute on function public.t_expect_error(text, text), public.t_expect(boolean, text) to authenticated;

-- ---------------------------------------------------------------- fixtures (as postgres, bypassing RLS)
-- Start from an empty catalog so the counts below don't depend on the seed migration.
delete from public.supplier_prices; delete from public.catalog_items; delete from public.suppliers;
insert into public.companies (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
-- Migration 77: prices, purchasing lists and quotes need an open list or a plan; these companies have a plan.
update public.company_billing set plan = 'enterprise', plan_until = null;
insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000001'), -- owner A
  ('a0000000-0000-0000-0000-000000000002'), -- sales A
  ('a0000000-0000-0000-0000-000000000003'), -- engineer A
  ('a0000000-0000-0000-0000-000000000004'), -- crew A
  ('a0000000-0000-0000-0000-000000000005'), -- client portal user (A's client)
  ('b0000000-0000-0000-0000-000000000001'); -- owner B
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales'),
  ('a0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'engineer'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000000', 'client'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');

insert into public.clients (id, company_id, name, portal_user_id) values
  ('c0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'Reference residence', 'a0000000-0000-0000-0000-000000000005'),
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'B client', null);
insert into public.bills (company_id, client_id, period, amount_php, rate) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000a', '2026-10-01', 26000, 15.55);
insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000a', 'Good', '{"ratePhpPerKwh":15.55}'),
  ('d0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'Good', '{"ratePhpPerKwh":15.55}');
insert into public.design_checks (id, company_id, design_id, check_code, status, message) values
  ('e0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000000a', 'BATTERY_COMPAT', 'fail', 'Tianneng not confirmed');
insert into public.quotes (id, company_id, design_id, status) values
  ('f0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000000a', 'draft');
insert into public.catalog_items (id, company_id, type, brand, model, engine_key, tier1) values
  ('11111111-0000-0000-0000-000000000000', null, 'panel', 'TCL', '615 W', 'tcl-615', true),
  ('22222222-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-000000000000', 'panel', 'B-only', 'private', null, false),
  ('33333333-0000-0000-0000-000000000000', null, 'inverter', 'GoodWe', 'ES Uniq 12 kW', 'goodwe-gw12k-es-c10', true),
  ('44444444-0000-0000-0000-000000000000', null, 'battery', 'Tianneng', '16 kWh', 'tianneng-16kwh', false);
insert into public.suppliers (id, company_id, name) values ('55555555-0000-0000-0000-000000000000', null, 'Prime Tech Philippines');

-- every public table has RLS on
select public.t_expect(not exists (
  select 1 from pg_tables where schemaname = 'public' and not rowsecurity), 'RLS enabled on every public table');

-- ---------------------------------------------------------------- sales A
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect((select count(*) from public.clients) = 1, 'sales A sees only company A clients');
select public.t_expect((select count(*) from public.designs) = 1, 'sales A sees only company A designs');
select public.t_expect((select count(*) from public.catalog_items) = 3, 'sales A sees shared catalog, not B''s private item');
insert into public.clients (name) values ('New lead');
select public.t_expect((select company_id from public.clients where name = 'New lead') = 'aaaaaaaa-0000-0000-0000-000000000000', 'new client defaults to own company');
select public.t_expect_error($$insert into public.clients (company_id, name) values ('bbbbbbbb-0000-0000-0000-000000000000', 'x')$$, 'insert client into another company');
select public.t_expect_error($$insert into public.bills (client_id, period, kwh) values ('c0000000-0000-0000-0000-00000000000b', '2026-10-01', 100)$$, 'bill on another company''s client');
select public.t_expect_error($$insert into public.bills (client_id, period) values ('c0000000-0000-0000-0000-00000000000a', '2026-09-01')$$, 'bill without kWh or amount');
update public.catalog_items set tier1 = false where id = '11111111-0000-0000-0000-000000000000';
select public.t_expect((select tier1 from public.catalog_items where id = '11111111-0000-0000-0000-000000000000'), 'sales cannot edit shared catalog row');
select public.t_expect_error($$insert into public.supplier_prices (catalog_item_id, supplier_id, price_php, price_date) values ('11111111-0000-0000-0000-000000000000', '55555555-0000-0000-0000-000000000000', 6500, '2026-11-28')$$, 'price without source');
insert into public.supplier_prices (catalog_item_id, supplier_id, price_php, price_date, valid_until, source_file)
  values ('11111111-0000-0000-0000-000000000000', '55555555-0000-0000-0000-000000000000', 6500, '2026-11-28', '2026-12-27', 'Prime Tech SRP 2026-11-28.pdf');
select public.t_expect((select price_php from public.latest_prices where catalog_item_id = '11111111-0000-0000-0000-000000000000') = 6500, 'company price row visible through latest_prices');
select public.t_expect_error($$update public.design_checks set overridden_by = auth.uid(), override_reason = 'Client accepts the risk in writing' where check_code = 'BATTERY_COMPAT'$$, 'sales overriding a safety check');
select public.t_expect_error($$update public.design_checks set status = 'pass' where check_code = 'BATTERY_COMPAT'$$, 'sales turning a red check green');
select public.t_expect_error($$delete from public.design_checks where check_code = 'BATTERY_COMPAT'$$, 'sales deleting a red check');
select public.t_expect((select count(*) from public.design_checks where check_code = 'BATTERY_COMPAT') = 1, 'red check still there');
select public.t_expect_error($$update public.quotes set status = 'sent' where id = 'f0000000-0000-0000-0000-00000000000a'$$, 'sending a quote with a red check');
select public.t_expect_error($$insert into public.compatibility (inverter_id, battery_id, verified_by, verified_on) values ('33333333-0000-0000-0000-000000000000', '44444444-0000-0000-0000-000000000000', 'me', '2026-11-29')$$, 'sales signing off compatibility');
insert into storage.objects (bucket_id, name) values ('bill-images', 'aaaaaaaa-0000-0000-0000-000000000000/bill-oct.jpg');
select public.t_expect_error($$insert into storage.objects (bucket_id, name) values ('bill-images', 'bbbbbbbb-0000-0000-0000-000000000000/x.jpg')$$, 'upload into another company''s folder');
reset role;

-- ---------------------------------------------------------------- crew A
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect((select count(*) from public.clients) = 2, 'crew A can read company clients');
select public.t_expect_error($$insert into public.clients (name) values ('crew lead')$$, 'crew creating a client');
reset role;

-- ---------------------------------------------------------------- engineer A
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
select public.t_expect_error($$update public.design_checks set overridden_by = auth.uid(), override_reason = 'ok' where check_code = 'BATTERY_COMPAT'$$, 'override with too-short reason');
update public.design_checks set overridden_by = auth.uid(), override_reason = 'GoodWe PH email 2026-11-30 confirms Tianneng 16 kWh x2' where check_code = 'BATTERY_COMPAT';
select public.t_expect((select overridden_at is not null from public.design_checks where check_code = 'BATTERY_COMPAT'), 'engineer override recorded with timestamp');
update public.quotes set status = 'sent' where id = 'f0000000-0000-0000-0000-00000000000a';
select public.t_expect((select status from public.quotes where id = 'f0000000-0000-0000-0000-00000000000a') = 'sent', 'quote can be sent after engineer override');
insert into public.compatibility (inverter_id, battery_id, max_parallel, verified_by, verified_on) values
  ('33333333-0000-0000-0000-000000000000', '44444444-0000-0000-0000-000000000000', 2, 'GoodWe PH', '2026-11-30');
select public.t_expect((select count(*) from public.compatibility) = 1, 'engineer records compatibility');
reset role;

-- ---------------------------------------------------------------- client portal user
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000005', false);
select public.t_expect((select count(*) from public.clients) = 1, 'client sees only their own client row');
select public.t_expect((select count(*) from public.designs) = 1, 'client sees their designs');
select public.t_expect((select count(*) from public.quotes) = 0, 'client does not read quote rows (supplier costs in the snapshot; migration 44)');
select public.t_expect((select count(*) from public.bills) = 0, 'client does not see installer bill records');
select public.t_expect((select count(*) from public.catalog_items) = 0, 'client does not see catalog or prices');
select public.t_expect((select count(*) from public.profiles) = 1, 'client sees only own profile');
select public.t_expect_error($$insert into public.clients (name) values ('x')$$, 'client writing');
reset role;

-- ---------------------------------------------------------------- owner B
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.clients) = 1, 'owner B sees only company B');
select public.t_expect((select count(*) from public.supplier_prices) = 0, 'owner B does not see A''s prices');
select public.t_expect((select count(*) from public.catalog_items) = 4, 'owner B sees shared catalog + own private item');
select public.t_expect((select count(*) from storage.objects) = 0, 'owner B cannot see A''s bill photos');
update public.clients set name = 'hijack' where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
reset role;
select public.t_expect(not exists (select 1 from public.clients where name = 'hijack'), 'owner B cannot update A''s clients');

-- ---------------------------------------------------------------- standard quote rates (migration 7)
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
update public.companies set quote_rates = '{"labor_per_kwp_php": 1}' where id = 'aaaaaaaa-0000-0000-0000-000000000000';
select public.t_expect((select quote_rates = '{}' from public.companies), 'sales cannot change standard rates');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
update public.companies set quote_rates = '{"labor_per_kwp_php": 5000, "labor_fixed_php": 10000, "permits_php": 15000}' where id = 'aaaaaaaa-0000-0000-0000-000000000000';
select public.t_expect((select (quote_rates->>'labor_per_kwp_php')::numeric = 5000 from public.companies), 'owner sets standard rates');
select public.t_expect_error($$update public.companies set quote_rates = '[]' where id = 'aaaaaaaa-0000-0000-0000-000000000000'$$, 'rates must be an object');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
update public.companies set quote_rates = '{}' where id = 'aaaaaaaa-0000-0000-0000-000000000000';
reset role;
select public.t_expect((select (quote_rates->>'labor_per_kwp_php')::numeric = 5000 from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'owner B cannot change A''s rates');
