-- Team price list upload (migration 61): the ARMINO4 team reads and saves a typed-in supplier's price list; installers,
-- suppliers and registered suppliers' lists are out of reach.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000061_team_price_list_upload.sql
\ir ../migrations/20261204000061_team_price_list_upload.sql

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
select public.t_expect(true, 'migration 61 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A Corp');
-- Migration 77: prices, purchasing lists and quotes need an open list or a plan; these companies have a plan.
update public.company_billing set plan = 'enterprise', plan_until = null;
update public.companies set max_users = null;
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.ph', now()),
  ('5a000000-0000-0000-0000-000000000001', 'sales@supplier-x.ph', now()),
  ('ad000000-0000-0000-0000-000000000001', 'team@armino4.ph', now());
insert into public.profiles (user_id, company_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'Owner A'),
  ('ad000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'App team');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');
-- T = typed in (no account); X = registered supplier.
insert into public.suppliers (id, company_id, name, listed) values ('5b000000-0000-0000-0000-000000000009', null, 'T Solar', true);
insert into public.suppliers (id, company_id, name, listed, registered_at) values ('5b000000-0000-0000-0000-000000000001', null, 'X Solar Trading', true, now());
insert into public.supplier_members (user_id, supplier_id) values ('5a000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001');
create temp table p as select id from public.catalog_items where company_id is null and status = 'approved' and brand = 'Deye' and model like 'Deye SUN-10K-SG06LP1%' limit 1;
grant select on p to authenticated;
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, captured_at)
select null, p.id, '5b000000-0000-0000-0000-000000000009', 60000, '2026-09-01', 'T Solar price list 2026-09-01', now() - interval '1 day' from p;

set role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.t_expect(public.price_list_read_check('armino4/5b000000-0000-0000-0000-000000000009/price-lists/1-list.pdf') = '5b000000-0000-0000-0000-000000000009', 'the team reads a typed-in supplier''s list');
select public.t_expect_error($q$select public.price_list_read_check('armino4/5b000000-0000-0000-0000-000000000001/price-lists/1-list.pdf')$q$, 'not a registered supplier''s list');
select public.t_expect_error($q$select public.price_list_read_check('5b000000-0000-0000-0000-000000000009/price-lists/1-list.pdf')$q$, 'only from the team folder');
select public.t_expect_error($q$select public.price_list_read_check('armino4/not-a-uuid/list.pdf')$q$, 'a supplier id in the path');
select public.t_expect(public.record_price_list_read('armino4/5b000000-0000-0000-0000-000000000009/price-lists/1-list.pdf', 'done', 3, null, 10, 20) is not null, 'the read is recorded under that supplier');
select public.t_expect((select count(*) from public.supplier_catalog()) > 0, 'the team sees the product list');
select public.t_expect((select coalesce(entered_price, price_php) from public.team_supplier_prices('5b000000-0000-0000-0000-000000000009')) = 60000, 'old price shown');
select public.team_save_supplier_price('5b000000-0000-0000-0000-000000000009', (select id from p), 50000, false, null, 'in_stock', '2026-12-01', null, null);
select public.t_expect((select price_php from public.latest_prices where supplier_id = '5b000000-0000-0000-0000-000000000009') = 56000, 'new price wins, VAT added');
select public.t_expect((select source_file from public.latest_prices where supplier_id = '5b000000-0000-0000-0000-000000000009') like 'T Solar price list 2026-12-01 (uploaded by the ARMINO4 team%', 'source says who uploaded');
select public.t_expect((select count(*) from public.supplier_prices where supplier_id = '5b000000-0000-0000-0000-000000000009') = 2, 'old price kept as history');
select public.t_expect_error($q$select public.team_save_supplier_price('5b000000-0000-0000-0000-000000000001', (select id from p), 50000, true)$q$, 'never a registered supplier''s prices');
select public.t_expect_error($q$select public.team_save_supplier_price('5b000000-0000-0000-0000-000000000009', (select id from p), 0, true)$q$, 'price above zero');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.price_list_read_check('armino4/5b000000-0000-0000-0000-000000000009/price-lists/2.pdf')$q$, 'an installer owner cannot read shared lists');
select public.t_expect_error($q$select public.team_save_supplier_price('5b000000-0000-0000-0000-000000000009', (select id from p), 1, true)$q$, 'nor save shared prices');
select public.t_expect_error($q$select * from public.team_supplier_prices('5b000000-0000-0000-0000-000000000009')$q$, 'nor list them here');
select public.t_expect((select count(*) from public.supplier_catalog()) = 0, 'no supplier product list for installers');

select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect(public.price_list_read_check('5b000000-0000-0000-0000-000000000001/price-lists/1.pdf') = '5b000000-0000-0000-0000-000000000001', 'a supplier still reads its own list');
select public.t_expect_error($q$select public.price_list_read_check('armino4/5b000000-0000-0000-0000-000000000009/price-lists/2.pdf')$q$, 'but not a typed-in list');
select public.t_expect_error($q$select public.team_save_supplier_price('5b000000-0000-0000-0000-000000000009', (select id from p), 1, true)$q$, 'nor save its prices');
reset role;

drop function public.t_expect_error(text, text);
drop function public.t_expect(boolean, text);
