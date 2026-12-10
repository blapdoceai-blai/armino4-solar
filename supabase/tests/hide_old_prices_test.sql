-- Hide old prices (migration 87): an installer's designs and pickers skip supplier prices older than the
-- company's limit (Company tab, default 60 days); nothing is deleted and a fresh price brings the supplier back.
\set ON_ERROR_STOP 1
\ir ../migrations/20261210000087_hide_old_prices.sql

create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
grant execute on function public.t_expect(boolean, text) to authenticated;

insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001'), ('b0000000-0000-0000-0000-000000000001');
insert into public.companies (id, name, quote_rates) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Default Co', '{}'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Patient Co', '{"old_price_days": 120}');
update public.company_billing set plan = 'enterprise', plan_until = null;
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');

insert into public.catalog_items (id, company_id, type, brand, model, engine_key, status) values
  ('11000000-0000-0000-0000-000000000001', null, 'panel', 'Zeta', 'ZP-625 (old list only)', 'zeta-625', 'approved'),
  ('11000000-0000-0000-0000-000000000002', null, 'panel', 'Zeta', 'ZP-630 (old + fresh)', 'zeta-630', 'approved'),
  ('11000000-0000-0000-0000-000000000003', null, 'protection', 'Generic', 'MCB 40 A', 'mcb-40', 'approved');
update public.catalog_items set hidden_no_price = false;
insert into public.suppliers (id, company_id, name, listed) values
  ('5b000000-0000-0000-0000-000000000001', null, 'Old Solar', true),
  ('5b000000-0000-0000-0000-000000000002', null, 'Fresh Solar', true);
-- Old Solar's list is 75 days old; Fresh Solar's 5 days.
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file) values
  (null, '11000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001', 5400, (now() at time zone 'Asia/Manila')::date - 75, 'old.pdf'),
  (null, '11000000-0000-0000-0000-000000000002', '5b000000-0000-0000-0000-000000000001', 5900, (now() at time zone 'Asia/Manila')::date - 75, 'old.pdf'),
  (null, '11000000-0000-0000-0000-000000000002', '5b000000-0000-0000-0000-000000000002', 6500, (now() at time zone 'Asia/Manila')::date - 5, 'fresh.pdf'),
  (null, '11000000-0000-0000-0000-000000000003', '5b000000-0000-0000-0000-000000000001', 540, (now() at time zone 'Asia/Manila')::date - 75, 'old.pdf');

select public.t_expect(public.old_price_days('aaaaaaaa-0000-0000-0000-000000000000') = 60, 'no limit set = 60 days');
select public.t_expect(public.old_price_days('bbbbbbbb-0000-0000-0000-000000000000') = 120, 'Company tab limit is used');

set role authenticated;
set request.jwt.claim.sub = 'a0000000-0000-0000-0000-000000000001';
select public.t_expect(not exists (select 1 from public.latest_prices where supplier_name = 'Old Solar'), '60-day company: Old Solar prices hidden');
select public.t_expect((select count(*) from public.latest_prices where supplier_name = 'Fresh Solar') = 1, '60-day company: Fresh Solar still priced');
select public.t_expect('zeta-625' in (select public.retired_catalog_keys()), 'panel with only old prices is hidden from the pickers');
select public.t_expect('zeta-630' not in (select public.retired_catalog_keys()), 'panel with a fresh price stays');
select public.t_expect('mcb-40' not in (select public.retired_catalog_keys()), 'accessories are never hidden (buy elsewhere)');

set request.jwt.claim.sub = 'b0000000-0000-0000-0000-000000000001';
select public.t_expect((select count(*) from public.latest_prices where supplier_name = 'Old Solar') = 3, '120-day company still sees the 75-day-old list');
select public.t_expect('zeta-625' not in (select public.retired_catalog_keys()), '120-day company keeps the panel');
reset role;
reset request.jwt.claim.sub;

-- Nothing deleted; a fresh upload from Old Solar brings it back.
select public.t_expect((select count(*) from public.supplier_prices where supplier_id = '5b000000-0000-0000-0000-000000000001') = 3, 'no price rows deleted');
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file) values
  (null, '11000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001', 5600, (now() at time zone 'Asia/Manila')::date, 'new.pdf');
set role authenticated;
set request.jwt.claim.sub = 'a0000000-0000-0000-0000-000000000001';
select public.t_expect((select price_php from public.latest_prices where catalog_item_id = '11000000-0000-0000-0000-000000000001') = 5600, 'fresh upload shows the supplier again');
select public.t_expect('zeta-625' not in (select public.retired_catalog_keys()), 'fresh upload shows the panel again');
reset role;
reset request.jwt.claim.sub;

\ir ../migrations/20261210000087_hide_old_prices.sql
do $$ begin raise notice 'ok   migration 87 applies twice'; end $$;
