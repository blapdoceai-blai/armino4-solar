-- Price list unlock (migration 77): applies twice; on the free trial the shared supplier prices, purchasing
-- lists and quotes stay closed until the list is opened for a client; opening counts 1 quote once, re-opening
-- and issuing the quote to that client are free; other clients stay closed; a plan sees everything; the
-- company's own typed-in prices are always visible; crew can neither open nor read.
\set ON_ERROR_STOP 1
\ir ../migrations/20261208000077_price_list_unlock.sql

create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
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
grant execute on function public.t_expect(boolean, text), public.t_expect_error(text, text) to authenticated;
select public.t_expect(true, 'migration 77 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Trial Installer');
insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000004');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew');
update public.company_billing set plan = 'trial', trial_used = 0, quote_credits = 0, trial_until = now() + interval '30 days'
 where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client 1'),
  ('c0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client 2');
insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Good', '{}'),
  ('d0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'Good', '{}');
insert into public.boms (id, company_id, design_id) values
  ('b1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001'),
  ('b1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000002');
insert into public.bom_lines (company_id, bom_id, description, section, qty, unit_price) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000001', 'Panel', 'panels', 24, 7000),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000002', 'Panel', 'panels', 12, 7000);
insert into public.quotes (id, company_id, design_id, status, total_php) values
  ('f0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000002', 'draft', 400000);
insert into public.catalog_items (id, company_id, type, brand, model, tier1) values
  ('11111111-0000-0000-0000-000000000000', null, 'panel', 'Test', 'unlock panel', true),
  ('11111111-0000-0000-0000-000000000001', null, 'battery', 'Test', 'unlock battery', true);
-- A shared (ARMINO4) supplier list and one price the company typed in itself.
insert into public.suppliers (id, company_id, name) values
  ('55555555-0000-0000-0000-000000000000', null, 'Shared Supplier'),
  ('55555555-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Own Supplier');
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file) values
  (null, '11111111-0000-0000-0000-000000000000', '55555555-0000-0000-0000-000000000000', 7000, '2026-12-01', 'shared.pdf'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001', 111000, '2026-12-01', 'own.pdf');

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.latest_prices) = 1
  and (select company_id from public.latest_prices) = 'aaaaaaaa-0000-0000-0000-000000000000',
  'trial: only the company''s own typed-in price is readable, not the shared supplier list');
select public.t_expect((select count(*) from public.bom_lines) = 0 and (select count(*) from public.boms) = 0 and (select count(*) from public.quotes) = 0,
  'trial: no purchasing list or quote (DRAFT included) readable before opening');
select public.t_expect_error($q$select * from public.client_prices('c0000000-0000-0000-0000-000000000001')$q$, 'client prices before opening');
select public.t_expect((public.price_list_status('c0000000-0000-0000-0000-000000000001')->>'open')::boolean = false
  and public.price_list_status('c0000000-0000-0000-0000-000000000001')->>'would_count_as' = 'trial'
  and (select trial_used from public.company_billing where company_id = 'aaaaaaaa-0000-0000-0000-000000000000') = 0,
  'status says opening uses a free trial quote, and checking counts nothing');

select public.t_expect((public.open_price_list('c0000000-0000-0000-0000-000000000001')->>'counted_as') = 'trial', 'opening client 1 counts as a trial quote');
select public.t_expect((public.open_price_list('c0000000-0000-0000-0000-000000000001')->>'counted_as') = 'reissue', 'opening client 1 again is free');
reset role;
select set_config('request.jwt.claim.sub', '', false);
select public.t_expect((select trial_used from public.company_billing where company_id = 'aaaaaaaa-0000-0000-0000-000000000000') = 1,
  '1 quote counted for two opens');
select public.t_expect(public.claim_quote('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', gen_random_uuid(), false)->>'counted_as' = 'reissue'
  and (select trial_used from public.company_billing where company_id = 'aaaaaaaa-0000-0000-0000-000000000000') = 1,
  'issuing the final quote to client 1 afterwards is a free re-issue');
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);

select public.t_expect((select count(*) from public.client_prices('c0000000-0000-0000-0000-000000000001')
   where catalog_item_id in ('11111111-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001')) = 2, 'client 1: shared and own prices come through client_prices');
select public.t_expect((select count(*) from public.bom_lines) = 1 and (select qty from public.bom_lines) = 24, 'client 1 purchasing list readable; client 2 still closed');
select public.t_expect((select count(*) from public.quotes) = 0, 'client 2 draft quote still closed');
select public.t_expect((select count(*) from public.latest_prices) = 1, 'opening one client does not open the shared price list');
select public.t_expect_error($q$select * from public.client_prices('c0000000-0000-0000-0000-000000000002')$q$, 'client 2 prices');

-- Crew: can neither check, open nor read.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect_error($q$select public.open_price_list('c0000000-0000-0000-0000-000000000002')$q$, 'crew opening a list');
select public.t_expect_error($q$select * from public.client_prices('c0000000-0000-0000-0000-000000000001')$q$, 'crew reading client prices');
select public.t_expect((select count(*) from public.bom_lines) = 0, 'crew still read no purchasing list');
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- No quotes left: opening is refused with the paywall reason and nothing opens.
update public.company_billing set trial_used = 3 where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((public.open_price_list('c0000000-0000-0000-0000-000000000002')->>'open')::boolean = false
  and public.open_price_list('c0000000-0000-0000-0000-000000000002')->>'reason' like 'Your free quotes are used up%',
  'no quotes left: opening refused with the plan message');
select public.t_expect((select count(*) from public.quotes) = 0, 'refused open leaves client 2 closed');
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- Team plan (no cap): everything readable, opening counts nothing. Solo: see solo_counts_per_client_test.
update public.company_billing set plan = 'team', plan_until = now() + interval '30 days' where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect(exists (select 1 from public.latest_prices where supplier_name = 'Shared Supplier') and (select count(*) from public.bom_lines) = 2 and (select count(*) from public.quotes) = 1,
  'plan: shared prices, every purchasing list and quote readable');
select public.t_expect(public.open_price_list('c0000000-0000-0000-0000-000000000002')->>'counted_as' = 'plan', 'plan: opening says plan');
reset role;
select set_config('request.jwt.claim.sub', '', false);
select public.t_expect((select count(*) from public.quote_usage where client_id = 'c0000000-0000-0000-0000-000000000002') = 0, 'plan: opening writes no usage row');

-- Plan ended, 120 days later: client 1's saved list stays readable, live prices need a new open.
update public.company_billing set plan_until = now() - interval '1 day' where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
update public.quote_usage set created_at = now() - interval '120 days' where client_id = 'c0000000-0000-0000-0000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.bom_lines) = 1, 'old opened client: saved purchasing list still readable');
select public.t_expect_error($q$select * from public.client_prices('c0000000-0000-0000-0000-000000000001')$q$, 'old opened client: live prices after the re-issue window');
reset role;
select set_config('request.jwt.claim.sub', '', false);
