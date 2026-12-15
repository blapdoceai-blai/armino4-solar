-- Typed datasheet values (migration 91): re-runnable; the ARMINO4 team and suppliers add a panel, inverter or
-- battery by typing its datasheet values (file optional); values are saved in the same step, unverified unless the
-- team marks them checked; the usual rules hold (duplicates, folders, kinds, red values); installers cannot.
\set ON_ERROR_STOP 1

\ir ../migrations/20261215000091_typed_datasheet_values.sql
\ir ../migrations/20261215000091_typed_datasheet_values.sql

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
select public.t_expect(true, 'migration 91 applies twice without errors');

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

\set inv '{"phase":"single","acKw":8,"mpptCount":2,"inputsPerMppt":1,"mpptRangeV":[125,425],"maxDcV":500,"maxInputCurrentPerMpptA":26,"maxIscPerMpptA":34,"maxPvKwp":10.4}'
\set red '[{"field":"maxDcV","level":"error","message":"MPPT max is above the max DC voltage"}]'

set role authenticated;

-- ---------------------------------------------------------------- the team, no file
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
create temp table t as select public.add_product_typed_specs('inverter', ' Acme ', 'ACM-8K-LV', '{}', :'inv', '[]',
  null, '5b000000-0000-0000-0000-000000000001', 'typed from the maker''s PDF', true, false) as id;
reset role;
select public.t_expect((select company_id is null and status = 'approved' and specs_review = 'unverified' and datasheet_path is null and brand = 'Acme'
                          and source_supplier = '5b000000-0000-0000-0000-000000000001' and (specs ->> 'specsUnverified')::boolean
                          and specs_source like 'Typed in by the ARMINO4 team%no datasheet file yet' and engine_key is not null
                        from public.catalog_items where id = (select id from t)), 'team: shared, approved, values saved unverified, no file yet');
set role authenticated;
select public.t_expect(exists (select 1 from public.datasheet_review_queue() q where q.id = (select id from t)), 'it is on the team''s review list');
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'acme', 'acm-8k-lv', '{}', '{"acKw":8}', '[]', null, null, null, true, false)$q$, 'the same model code cannot be added twice');
select public.t_expect_error($q$select public.add_product_typed_specs('mounting', 'SOEASY', 'Rail-1', '{}', '{}', '[]', null, null, null, true, false)$q$, 'only panels, inverters and batteries');
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'Acme', 'ACM-10K-LV', '{}', '{"acKw":"ten"}', '[]', null, null, null, true, false)$q$, 'values in the wrong shape are refused');
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'Acme', 'ACM-10K-LV', '{}', '{"phase":"single","acKw":10,"mpptCount":2,"inputsPerMppt":1,"mpptRangeV":[125,425],"maxDcV":500,"maxInputCurrentPerMpptA":26,"maxIscPerMpptA":34,"maxPvKwp":13}', '[{"field":"maxDcV","level":"error","message":"x"}]', null, null, null, true, true)$q$, 'values marked red cannot be marked checked');
select public.t_expect((select count(*) from public.catalog_items where brand = 'Acme' and model = 'ACM-10K-LV') = 0, 'a refused save adds nothing');
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'Acme', 'ACM-10K-LV', '{}', '{"acKw":10}', '[]', '5b000000-0000-0000-0000-000000000001/x.pdf', null, null, true, false)$q$, 'the team''s file must be in the team folder');
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'Acme', 'ACM-10K-LV', '{}', '{"acKw":10}', '[]', null, 'aaaaaaaa-0000-0000-0000-000000000000', null, true, false)$q$, 'an unknown supplier is refused');

-- the team, with the file, marked checked
insert into storage.objects (bucket_id, name) values ('supplier-files', 'armino4/acme-6k.pdf');
create temp table t2 as select public.add_product_typed_specs('inverter', 'Acme', 'ACM-6K-LV', '{}',
  '{"phase":"single","acKw":6,"mpptCount":2,"inputsPerMppt":1,"mpptRangeV":[125,425],"maxDcV":500,"maxInputCurrentPerMpptA":26,"maxIscPerMpptA":34,"maxPvKwp":7.8}', '[]',
  'armino4/acme-6k.pdf', null, null, true, true) as id;
reset role;
select public.t_expect((select specs_review = 'checked' and datasheet_path = 'armino4/acme-6k.pdf' and specs_checked_as = 'armino4' and specs_source not like '%no datasheet file yet%'
                        from public.catalog_items where id = (select id from t2)), 'team: with the file and marked checked, ready for designs');
set role authenticated;
-- the file follows later
insert into storage.objects (bucket_id, name) values ('supplier-files', 'armino4/acme-8k.pdf');
select public.replace_product_datasheet((select id from t), 'armino4/acme-8k.pdf');
reset role;
select public.t_expect((select datasheet_path = 'armino4/acme-8k.pdf' from public.catalog_items where id = (select id from t)), 'the datasheet file can follow');
set role authenticated;

-- ---------------------------------------------------------------- a supplier
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
create temp table t3 as select public.add_product_typed_specs('inverter', 'Bolt', 'BLT-8K', '{}', :'inv', '[]', null, null, 'PH warranty via us', false, true) as id;
reset role;
select public.t_expect((select status = 'pending' and specs_review = 'unverified' and submitted_by_supplier = '5b000000-0000-0000-0000-000000000001'
                          and specs_source like 'Typed in by X Solar Trading%no datasheet file yet' and review_note = 'PH warranty via us'
                        from public.catalog_items where id = (select id from t3)), 'supplier: waits for the team, unverified even when asked checked');
set role authenticated;
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'Bolt', 'BLT-10K', '{}', '{"acKw":10}', '[]', 'armino4/acme-6k.pdf', null, null, false, false)$q$, 'a supplier''s file must be in its own folder');
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'Bolt', 'BLT-10K', '{}', '{"acKw":10}', '[]', null, null, null, true, false)$q$, 'a supplier cannot add as the team');
insert into storage.objects (bucket_id, name) values ('supplier-files', '5b000000-0000-0000-0000-000000000001/blt-6k.pdf');
create temp table t4 as select public.add_product_typed_specs('inverter', 'Bolt', 'BLT-6K', '{}',
  '{"phase":"single","acKw":6,"mpptCount":2,"inputsPerMppt":1,"mpptRangeV":[125,425],"maxDcV":500,"maxInputCurrentPerMpptA":26,"maxIscPerMpptA":34,"maxPvKwp":7.8}', '[]',
  '5b000000-0000-0000-0000-000000000001/blt-6k.pdf', null, null, false, false) as id;
reset role;
select public.t_expect((select datasheet_path = '5b000000-0000-0000-0000-000000000001/blt-6k.pdf' and status = 'pending' from public.catalog_items where id = (select id from t4)), 'supplier: the file goes with it when given');
set role authenticated;

-- ---------------------------------------------------------------- installers
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'Zed', 'Z-8K', '{}', '{"acKw":8}', '[]', null, null, null, false, false)$q$, 'an installer is not a supplier');
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'Zed', 'Z-8K', '{}', '{"acKw":8}', '[]', null, null, null, true, false)$q$, 'an installer cannot add as the team');
select set_config('request.jwt.claim.sub', '', false);
select public.t_expect_error($q$select public.add_product_typed_specs('inverter', 'Zed', 'Z-8K', '{}', '{"acKw":8}', '[]', null, null, null, true, false)$q$, 'signed out is refused');
reset role;
