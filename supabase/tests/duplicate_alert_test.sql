-- Duplicate alert (migration 56): re-runnable; the same model code is refused (brand, spacing, case, the
-- "(specs unverified)" tag and a trailing size ignored) and points to the existing product; the same datasheet
-- file (storage eTag + size) is reported as a warning only; installers can't ask.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000056_duplicate_alert.sql
\ir ../migrations/20261204000056_duplicate_alert.sql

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
select public.t_expect(true, 'migration 56 applies twice without errors');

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
-- ---------------------------------------------------------------- a supplier
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 and bool_and(match = 'model' and name = 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW')
                        from public.find_duplicate_products('DEYE', 'sun-10k-sg06 lp1-eu-cm3', null)), 'the same model code is found, spacing and case ignored');
select public.t_expect((select count(*) from public.find_duplicate_products('Deye', 'SUN-10K-SG06LP1-EU-CM3 10 kW (specs unverified)', null)) = 1,
  'the catalog''s own name form is found too');
select public.t_expect((select count(*) from public.find_duplicate_products('Deye', 'SUN-7.6K-SG06LP1-EU-CM3', null)) = 0, 'a new model is not a duplicate');
select public.t_expect((select count(*) from public.find_duplicate_products('Sungrow', 'SUN-10K-SG06LP1-EU-CM3', null)) = 0, 'another brand is not a duplicate');
select public.t_expect((select count(*) = 1 and bool_and(match = 'file')
                        from public.find_duplicate_products('Deye', 'SUN-7.6K-SG06LP1-EU-CM3', '5b000000-0000-0000-0000-000000000001/same.pdf')),
  'the same datasheet file is found');
select public.t_expect((select count(*) from public.find_duplicate_products('Deye', 'SUN-7.6K-SG06LP1-EU-CM3', '5b000000-0000-0000-0000-000000000001/other.pdf')) = 0,
  'a different file is not a duplicate');
select public.t_expect((select count(*) from public.find_duplicate_products('Deye', 'SUN-7.6K-SG06LP1-EU-CM3', 'armino4/same-again.pdf')) = 0,
  'a supplier cannot compare files outside its folder');
select public.t_expect_error($q$select public.submit_supplier_product('inverter', 'Deye', 'SUN-10K-SG06 LP1-EU-CM3', '5b000000-0000-0000-0000-000000000001/same.pdf')$q$,
  'a supplier cannot add the same model again');
create temp table n as select public.submit_supplier_product('inverter', 'Deye', 'SUN-7.6K-SG06LP1-EU-CM3', '5b000000-0000-0000-0000-000000000001/same.pdf') as id;
select public.t_expect((select count(*) from n) = 1, 'a new model with the same series file can still be added');

-- ---------------------------------------------------------------- the team
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 and bool_and(match = 'model' and status = 'pending')
                        from public.find_duplicate_products('Deye', 'SUN-7.6K-SG06LP1-EU-CM3', null)), 'the team sees a supplier''s pending product as a duplicate');
select public.t_expect((select count(*) from public.find_duplicate_products('Deye', 'SUN-8K-SG06LP1-EU-CM3', 'armino4/same-again.pdf') where match = 'file') = 2,
  'the team sees every product using the same file');
select public.t_expect_error($q$select public.team_add_product('inverter', 'Deye', 'Deye SUN-10K-SG06LP1-EU-CM3', 'armino4/same-again.pdf', null)$q$,
  'the team cannot add the same model again');

-- ---------------------------------------------------------------- installers
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select * from public.find_duplicate_products('Deye', 'SUN-10K-SG06LP1-EU-CM3', null)$q$, 'installers cannot ask');
reset role;

drop function public.t_expect_error(text, text);
drop function public.t_expect(boolean, text);
