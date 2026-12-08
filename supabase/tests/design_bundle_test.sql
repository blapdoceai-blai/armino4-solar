-- Server-side design saving (migration 3) and the shared catalog seed (migration 4). Run via tests/run.sh.
\set ON_ERROR_STOP 1
\set bundle `cat :fixtures/rev_b_bundle.json`

create or replace function public.t_expect_error(q text, label text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then raise notice 'ok   (blocked) %: %', label, sqlerrm; return; end;
  raise exception 'FAIL %: expected an error but the statement succeeded', label;
end $$;
create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
grant execute on function public.t_expect_error(text, text), public.t_expect(boolean, text) to authenticated;

-- seed
select public.t_expect((select count(*) from public.catalog_items where company_id is null and engine_key in
  ('tcl-615', 'goodwe-gw12k-es-c10', 'tianneng-16kwh')) = 3, 'seed has the reference equipment');
select public.t_expect((select price_php from public.latest_prices p join public.catalog_items c on c.id = p.catalog_item_id
  where c.engine_key = 'tcl-615') = 6500, 'seed price for TCL 615 W is ₱6,500');

-- fixtures (as postgres)
insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'), ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
-- Migration 77: prices, purchasing lists and quotes need an open list or a plan; these companies have a plan.
update public.company_billing set plan = 'enterprise', plan_until = null;
insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000002'), ('a0000000-0000-0000-0000-000000000003'), ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales'),
  ('a0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'engineer'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');
insert into public.clients (id, company_id, name) values ('c0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'Reference residence');
insert into public.sites (id, company_id, client_id, name) values ('5e000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000a', 'Home');
insert into public.surfaces (id, company_id, site_id, name, type, max_panels) values
  ('5f000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', '5e000000-0000-0000-0000-000000000001', 'Roof 1', 'roof', 16),
  ('5f000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', '5e000000-0000-0000-0000-000000000001', 'Roof 2', 'roof', 4),
  ('5f000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', '5e000000-0000-0000-0000-000000000001', 'Carport', 'carport', 4);

-- browser (authenticated) cannot write engine output
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
select public.t_expect_error($$insert into public.designs (client_id, option_label, assumptions) values ('c0000000-0000-0000-0000-00000000000a', 'Good', '{}')$$, 'engineer inserting a design from the browser');
select public.t_expect_error($$select public.save_design_bundle('aaaaaaaa-0000-0000-0000-000000000000', auth.uid(), '{}'::jsonb)$$, 'browser calling save_design_bundle');
reset role;

-- server saves the bundle
set role service_role;
select public.save_design_bundle('aaaaaaaa-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000002', :'bundle'::jsonb);
reset role;
select public.t_expect((select count(*) from public.designs) = 4, 'four designs saved (Good, Better, Best, Near-zero)');
select public.t_expect((select sum(count) from public.design_arrays a join public.designs d on d.id = a.design_id where d.option_label = 'Better') = 24, 'Better has 24 panels');
select public.t_expect((select count(*) from public.design_strings s join public.designs d on d.id = s.design_id where d.option_label = 'Better') = 4, 'Better has 4 strings');
select public.t_expect((select max(voc) from public.design_strings) = 401.5, 'cold Voc stored (401.5 V)');
select public.t_expect((select count(*) from public.design_checks where check_code = 'BATTERY_COMPAT' and status = 'fail') = 4, 'BATTERY_COMPAT red on every option');
select public.t_expect((select bool_and(status = 'draft') from public.designs), 'designs with a red check stay draft');
select public.t_expect((select count(*) from public.bom_lines l join public.boms b on b.id = l.bom_id join public.designs d on d.id = b.design_id
  where d.option_label = 'Better' and l.catalog_item_id is not null and l.supplier_id is not null) > 5, 'priced BOM lines linked to catalog and supplier');
select public.t_expect((select count(*) from public.bom_lines where unit_price is null and catalog_item_id is null) > 0, 'buy-elsewhere lines kept unpriced');

-- engineer overrides from the browser; status itself can't be changed
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
select public.t_expect_error($$update public.design_checks set status = 'pass' where check_code = 'BATTERY_COMPAT'$$, 'engineer changing check status directly');
update public.design_checks set overridden_by = auth.uid(), override_reason = 'Prime Tech letter 2026-11-30 confirms compatibility'
  where check_code = 'BATTERY_COMPAT' and design_id = (select id from public.designs where option_label = 'Better');
select public.t_expect((select count(*) from public.design_checks where overridden_by is not null) = 1, 'engineer override recorded');
reset role;

-- re-save: drafts replaced, the matching override carries over
set role service_role;
select public.save_design_bundle('aaaaaaaa-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000002', :'bundle'::jsonb);
reset role;
select public.t_expect((select count(*) from public.designs) = 4, 're-save replaces drafts (still 4 designs)');
select public.t_expect((select count(*) from public.design_checks c join public.designs d on d.id = c.design_id
  where d.option_label = 'Better' and c.check_code = 'BATTERY_COMPAT' and c.overridden_by = 'a0000000-0000-0000-0000-000000000003') = 1, 'override carried over to the new Better design');

-- a design with a quote is archived, not deleted
insert into public.quotes (company_id, design_id) select company_id, id from public.designs where option_label = 'Good';
set role service_role;
select public.save_design_bundle('aaaaaaaa-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000002', :'bundle'::jsonb);
reset role;
select public.t_expect((select count(*) from public.designs where status = 'archived') = 1, 'quoted design archived on re-save');
select public.t_expect((select count(*) from public.quotes) = 1, 'quote kept');

-- cross-company and bad inputs
create table public.t_bundle as select :'bundle'::jsonb as j;
grant select on public.t_bundle to service_role;
set role service_role;
select public.t_expect_error($$select public.save_design_bundle('bbbbbbbb-0000-0000-0000-000000000000', null, (select j from public.t_bundle))$$, 'saving into another company''s client');
select public.t_expect_error($$select public.save_design_bundle('aaaaaaaa-0000-0000-0000-000000000000', null, (select jsonb_set(j, '{designs,0,inverter_key}', '"unknown-inverter"') from public.t_bundle))$$, 'unknown catalog id');
select public.t_expect_error($$select public.save_design_bundle('aaaaaaaa-0000-0000-0000-000000000000', null, (select jsonb_set(j, '{designs,0,arrays,0,surface_id}', '"5f000000-0000-0000-0000-0000000000ff"') from public.t_bundle))$$, 'surface not on the site');
reset role;

-- first sign-in creates a company and an owner profile, once
insert into auth.users (id) values ('c1000000-0000-0000-0000-000000000001');
set role authenticated;
select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000001', false);
select public.start_company('New Solar Co', 'First Owner');
select public.t_expect((select role from public.profiles where user_id = auth.uid()) = 'owner', 'first user becomes owner of the new company');
select public.t_expect_error($$select public.start_company('Second', null)$$, 'starting a second company');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect_error($$select public.start_company('Hijack', null)$$, 'existing member starting a company');
reset role;

-- quotes are written by the create-quote function (migration 6); the browser may only change status
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
select public.t_expect_error($$insert into public.quotes (design_id, total_php) select id, 1 from public.designs where option_label = 'Better'$$, 'browser inserting a quote');
select public.t_expect_error($$update public.quotes set total_php = 1$$, 'browser changing a quote total');
select public.t_expect_error($$update public.quotes set status = 'sent'$$, 'sending a quote whose design has a red check');
update public.quotes set status = 'expired';
select public.t_expect((select status from public.quotes limit 1) = 'expired', 'browser can move a quote status');
reset role;
-- (as postgres; on Supabase the function writes with the service role)
insert into public.quotes (company_id, design_id, quote_no, total_php, status)
  select company_id, id, 'Q-261129-AAAA', 100, 'draft' from public.designs where option_label = 'Better';
select public.t_expect_error($$insert into public.quotes (company_id, design_id, quote_no) select company_id, id, 'Q-261129-AAAA' from public.designs where option_label = 'Better'$$, 'duplicate quote number in a company');
