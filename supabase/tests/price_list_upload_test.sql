-- Price list upload (migration 60): re-runnable; lines match listed products by brand and model code (or the model
-- code alone when only one product has it); a supplier sends only its own files, at most 20 a day.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000060_price_list_upload.sql
\ir ../migrations/20261204000060_price_list_upload.sql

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
select public.t_expect(true, 'migration 60 applies twice without errors');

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

insert into public.suppliers (id, company_id, name, listed) values ('5b000000-0000-0000-0000-000000000002', null, 'Y Solar', true);
insert into public.catalog_items (id, company_id, type, brand, model, specs, status, submitted_by_supplier) values
  ('c2000000-0000-0000-0000-000000000001', null, 'cable', 'Leader', 'PV wire 4 mm2', '{}', 'pending', '5b000000-0000-0000-0000-000000000001'),
  ('c2000000-0000-0000-0000-000000000002', null, 'cable', 'Other', 'PV wire 6 mm2', '{}', 'pending', '5b000000-0000-0000-0000-000000000002');

set role authenticated;
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
create temp table m as select * from public.match_price_list('[
  {"brand":"Deye","model":"SUN-10K-SG06LP1-EU-CM3"},
  {"brand":"","model":"SUN-10K-SG06 LP1-EU-CM3"},
  {"brand":"Unknown","model":"XYZ-100"},
  {"brand":"LEADER","model":"PV wire 4mm2"},
  {"brand":"Other","model":"PV wire 6 mm2"},
  {"brand":"","model":""}]');
select public.t_expect((select name from m where idx = 1) = 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW', 'brand and model code match');
select public.t_expect((select id from m where idx = 2) = (select id from m where idx = 1), 'the model code alone matches when only one product has it');
select public.t_expect(not exists (select 1 from m where idx = 3), 'an unlisted model has no match');
select public.t_expect((select id from m where idx = 4) = 'c2000000-0000-0000-0000-000000000001', 'its own waiting product matches');
select public.t_expect(not exists (select 1 from m where idx in (5, 6)), 'not another supplier''s waiting product, not an empty line');
select public.t_expect(public.record_price_list_read('5b000000-0000-0000-0000-000000000001/prices.csv', 'done', 6, null, 10, 20) is not null, 'a read is recorded');
select public.t_expect((select count(*) from public.price_list_reads) = 1, 'the supplier sees its reads');
select public.t_expect_error($q$select public.price_list_read_check('5b000000-0000-0000-0000-000000000002/prices.pdf')$q$, 'not another supplier''s file');
reset role;
insert into public.price_list_reads (supplier_id, file_path, status, created_by) select '5b000000-0000-0000-0000-000000000001', 'x', 'done', null from generate_series(1, 19);
set role authenticated;
select public.t_expect_error($q$select public.price_list_read_check('5b000000-0000-0000-0000-000000000001/again.pdf')$q$, 'at most 20 a day');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.price_list_read_check('aaaaaaaa-0000-0000-0000-000000000000/prices.pdf')$q$, 'installers do not upload price lists');
select public.t_expect_error($q$select * from public.match_price_list('[]')$q$, 'nor match them');
select public.t_expect((select count(*) from public.price_list_reads) = 0, 'and see no reads');
reset role;

drop function public.t_expect_error(text, text);
drop function public.t_expect(boolean, text);
