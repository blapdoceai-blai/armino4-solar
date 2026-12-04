-- Team datasheets (migration 51): re-runnable; the ARMINO4 team adds a panel, inverter or battery with
-- its datasheet (shared, approved, specs read next) and uploads a datasheet for any product into
-- supplier-files/armino4/; suppliers and installers can do neither.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000051_team_datasheets.sql
\ir ../migrations/20261204000051_team_datasheets.sql
\ir ../migrations/20261204000053_product_supplier.sql
\ir ../migrations/20261204000053_product_supplier.sql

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
select public.t_expect(true, 'migration 51 applies twice without errors');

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
create temp table deye as select id from public.catalog_items where company_id is null and type = 'inverter' order by engine_key limit 1;
grant select on deye to authenticated;

set role authenticated;

-- ---------------------------------------------------------------- the team
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
insert into storage.objects (bucket_id, name) values ('supplier-files', 'armino4/1-ja-640.pdf'), ('supplier-files', 'armino4/2-deye.pdf');
select public.t_expect((select count(*) from storage.objects where name like 'armino4/%') = 2, 'the team uploads into and reads its armino4/ folder');
select public.t_expect_error($q$select public.team_add_product('panel', 'JA Solar', 'JAM66D45-640/LB', null)$q$, 'a product needs its datasheet');
select public.t_expect_error($q$select public.team_add_product('panel', 'JA Solar', 'JAM66D45-640/LB', '5b000000-0000-0000-0000-000000000001/x.pdf')$q$, 'the datasheet must be in the team folder');
select public.t_expect_error($q$select public.team_add_product('mounting', 'SOEASY', 'Rail', 'armino4/1-ja-640.pdf')$q$, 'only panels, inverters and batteries');
create temp table t as select public.team_add_product('panel', ' JA Solar ', 'JAM66D45-640/LB', 'armino4/1-ja-640.pdf') as id;
select public.t_expect_error($q$select public.team_add_product('panel', 'ja solar', 'jam66d45-640/lb', 'armino4/1-ja-640.pdf')$q$, 'the same product cannot be added twice');
select public.t_expect((select type from public.datasheet_read_target((select id from t))) = 'panel', 'the team may read the new datasheet');
select public.t_expect(exists (select 1 from public.datasheet_review_queue() q where q.id = (select id from t)), 'the new product is on the team''s review list');
reset role;
select public.t_expect((select company_id is null and status = 'approved' and specs = '{}'::jsonb and specs_review = 'none' and brand = 'JA Solar'
                          and submitted_by_supplier is null and datasheet_path = 'armino4/1-ja-640.pdf'
                        from public.catalog_items where id = (select id from t)), 'shared, approved, no specs until the datasheet is read');
set role authenticated;
select public.record_datasheet_read((select id from t), 'armino4/1-ja-640.pdf', 'done', 'claude-opus-5-5', '{}', '{"watts":640}', '[]',
  '{"watts":640,"vocV":49.3,"vmpV":41.1,"iscA":16.3,"impA":15.58,"lengthMm":2382,"widthMm":1134,"tempCoeffVocPct":-0.25}', null, 1, 1) is not null as ok \gset
select public.t_expect(:'ok', 'a read of the team''s datasheet saves specs');
reset role;
select public.t_expect((select specs_review = 'unverified' and (specs ->> 'specsUnverified')::boolean from public.catalog_items where id = (select id from t)), 'still unverified until checked');
set role authenticated;

-- A datasheet for a product that has none (the Deye inverters typed in by hand).
select public.replace_product_datasheet((select id from deye), 'armino4/2-deye.pdf');
reset role;
select public.t_expect((select datasheet_path = 'armino4/2-deye.pdf' from public.catalog_items where id = (select id from deye)), 'the team uploads a datasheet for any product');
set role authenticated;
select public.t_expect_error($q$select public.replace_product_datasheet((select id from deye), '5b000000-0000-0000-0000-000000000001/x.pdf')$q$, 'the team uses its own folder');

-- ---------------------------------------------------------------- everyone else
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.team_add_product('panel', 'Acme', 'A-1', 'armino4/1-ja-640.pdf')$q$, 'a supplier cannot add as the team');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('supplier-files', 'armino4/evil.pdf')$q$, 'a supplier cannot upload into the team folder');
select public.t_expect((select count(*) from storage.objects where name like 'armino4/%') = 0, 'a supplier cannot see team files');
select public.t_expect_error($q$select public.replace_product_datasheet((select id from deye), 'armino4/2-deye.pdf')$q$, 'a supplier cannot change another product''s datasheet');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.team_add_product('panel', 'Acme', 'A-1', 'armino4/1-ja-640.pdf')$q$, 'an installer cannot add as the team');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('supplier-files', 'armino4/evil.pdf')$q$, 'an installer cannot upload into the team folder');
select public.t_expect((select count(*) from storage.objects where name like 'armino4/%') = 0, 'an installer cannot see team files');
select public.t_expect((select (specs ->> 'specsUnverified')::boolean from public.catalog_items where id = (select id from t)), 'installers get the team''s product, flagged unverified');

-- ---------------------------------------------------------------- migration 52: no doubled tags
reset role;
\ir ../migrations/20261204000052_clean_product_names.sql
\ir ../migrations/20261204000052_clean_product_names.sql
update public.catalog_items set brand = 'Deye', model = 'Deye SUN-8K-SG02LP1-EU-AM2 8 kW (specs unverified)' where id = (select id from deye);
set role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.t_expect((select model from public.datasheet_read_target((select id from deye))) = 'Deye SUN-8K-SG02LP1-EU-AM2 8 kW', 'the reader looks for the model without the old tag');
select public.save_datasheet_specs((select id from deye), '{}',
  '{"phase":"single","acKw":8,"mpptCount":2,"inputsPerMppt":1,"mpptRangeV":[125,425],"maxDcV":500,"maxInputCurrentPerMpptA":26,"maxIscPerMpptA":34,"maxPvKwp":10.4}', '[]', false) ->> 'model' as m \gset
select public.t_expect(:'m' = 'Deye SUN-8K-SG02LP1-EU-AM2 8 kW (specs unverified)', 'unchecked specs carry the tag once');
select public.save_datasheet_specs((select id from deye), '{}',
  '{"phase":"single","acKw":8,"mpptCount":2,"inputsPerMppt":1,"mpptRangeV":[125,425],"maxDcV":500,"maxInputCurrentPerMpptA":26,"maxIscPerMpptA":34,"maxPvKwp":10.4}', '[]', true) ->> 'model' as m \gset
select public.t_expect(:'m' = 'Deye SUN-8K-SG02LP1-EU-AM2 8 kW', 'checked specs drop the tag');

-- ---------------------------------------------------------------- migration 53: the product's supplier
set role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
insert into storage.objects (bucket_id, name) values ('supplier-files', 'armino4/3-tcl.pdf');
create temp table t2 as select public.team_add_product('panel', 'TCL', 'TCL-615', 'armino4/3-tcl.pdf', '5b000000-0000-0000-0000-000000000001') as id;
select public.t_expect((select supplier_name from public.datasheet_review_queue() q where q.id = (select id from t2)) = 'X Solar Trading', 'the team picks the supplier when adding');
select public.t_expect_error($q$select public.team_add_product('panel', 'TCL', 'TCL-620', 'armino4/3-tcl.pdf', 'aaaaaaaa-0000-0000-0000-000000000000')$q$, 'an unknown supplier is refused');
select public.team_set_product_supplier((select id from t), '5b000000-0000-0000-0000-000000000001');
select public.t_expect((select supplier_name from public.datasheet_review_queue() q where q.id = (select id from t)) = 'X Solar Trading', 'the team sets the supplier later');
select public.team_set_product_supplier((select id from t), null);
select public.t_expect((select supplier_name from public.datasheet_review_queue() q where q.id = (select id from t)) is null, 'and can clear it');
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.team_set_product_supplier((select id from t), '5b000000-0000-0000-0000-000000000001')$q$, 'a supplier cannot set it');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.team_set_product_supplier((select id from t), null)$q$, 'an installer cannot set it');
