-- Wrong datasheet / product added by mistake (migration 57): re-runnable; a series that was split is a duplicate
-- naming its models; the team removes a product added by mistake; nobody else can.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000057_wrong_datasheet.sql
\ir ../migrations/20261204000057_wrong_datasheet.sql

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
select public.t_expect(true, 'migration 57 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A Corp');
update public.companies set max_users = null;
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.ph', now()),
  ('5a000000-0000-0000-0000-000000000001', 'sales@supplier-x.ph', now()),
  ('ad000000-0000-0000-0000-000000000001', 'team@armino4.ph', now());
insert into public.profiles (user_id, company_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'Owner A'),
  ('ad000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'App team');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');
insert into public.suppliers (id, company_id, name, listed) values ('5b000000-0000-0000-0000-000000000001', null, 'X Solar Trading', true);
insert into public.supplier_members (user_id, supplier_id) values ('5a000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001');

-- The Deye 10K (seeded) already has the series datasheet; a supplier uploads the same PDF and a different one.
update public.catalog_items set datasheet_path = 'armino4/deye-sg06.pdf' where company_id is null and model = 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW';
insert into storage.objects (bucket_id, name, metadata) values
  ('supplier-files', 'armino4/deye-sg06.pdf', '{"eTag":"\"c953b6\"","size":294244}'),
  ('supplier-files', '5b000000-0000-0000-0000-000000000001/same.pdf', '{"eTag":"\"c953b6\"","size":294244}'),
  ('supplier-files', '5b000000-0000-0000-0000-000000000001/other.pdf', '{"eTag":"\"aaaa11\"","size":1000}'),
  ('supplier-files', 'armino4/same-again.pdf', '{"eTag":"\"c953b6\"","size":294244}');

set role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
create temp table s as select public.team_add_product('inverter', 'Deye', 'SUN-7/7.6/8K-SG06LP1-EU-CM3', 'armino4/deye-sg06.pdf', null) as id;
select count(*) from public.split_series_product((select id from s), array['SUN-7K-SG06LP1-EU-CM3', 'SUN-7.6K-SG06LP1-EU-CM3', 'SUN-8K-SG06LP1-EU-CM3']);
select public.t_expect((select match = 'series' and name like 'Deye SUN-7/7.6/8K-SG06LP1-EU-CM3, already added as one product per model (SUN-7K-SG06LP1-EU-CM3, %'
                        from public.find_duplicate_products('Deye', 'SUN-7/7.6/8K-SG06LP1-EU-CM3')), 'a split series is a duplicate, naming its models');
select public.t_expect_error($q$select public.team_add_product('inverter', 'Deye', 'sun-7/7.6/8k-sg06lp1-eu-cm3', 'armino4/same-again.pdf', null)$q$,
  'the split series cannot be added again');

-- A product added by mistake (a battery sheet on an inverter).
create temp table junk as select public.team_add_product('inverter', 'Deye', 'SUN-99K-TEST', 'armino4/same-again.pdf', null) as id;
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.team_remove_product((select id from junk))$q$, 'a supplier cannot remove products');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.team_remove_product((select id from junk))$q$, 'an installer cannot remove products');
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.team_remove_product((select id from junk));
select public.t_expect(not exists (select 1 from public.datasheet_review_queue() q where q.id = (select id from junk)), 'a removed product leaves the review list');
select public.t_expect((select count(*) from public.find_duplicate_products('Deye', 'SUN-99K-TEST')) = 0, 'a removed product is no duplicate');
select public.t_expect_error($q$select public.team_remove_product((select id from junk))$q$, 'a product is removed once');
select public.t_expect((select count(*) from public.team_add_product('inverter', 'Deye', 'SUN-99K-TEST', 'armino4/same-again.pdf', null)) = 1, 'it can be added again properly');
reset role;
select public.t_expect((select status = 'rejected' and review_note like 'Removed by the ARMINO4 team on %' from public.catalog_items where id = (select id from junk)),
  'kept with a note');
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect(not exists (select 1 from public.catalog_items where id = (select id from junk)), 'installers no longer see it');
reset role;

drop function public.t_expect_error(text, text);
drop function public.t_expect(boolean, text);
