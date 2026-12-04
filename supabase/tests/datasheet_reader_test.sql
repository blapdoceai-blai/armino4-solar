-- Datasheet reader (migration 50): re-runnable; existing catalog specs count as checked; panels,
-- inverters and batteries need a datasheet; only the ARMINO4 team and the supplier that added a product
-- may read its datasheet or check its specs; an automatic read saves UNVERIFIED specs with catalog brand
-- flags; a missing value keeps the product out of designs; checking needs clean values; installers see
-- the specs only once the product is approved; reads are capped at 10 a day.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000050_datasheet_reader.sql
\ir ../migrations/20261204000050_datasheet_reader.sql
\ir ../migrations/20261204000055_supplier_check_waits.sql
\ir ../migrations/20261204000055_supplier_check_waits.sql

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
select public.t_expect(true, 'migration 50 applies twice without errors');

select public.t_expect((select specs_review from public.catalog_items where engine_key = 'tcl-615' and company_id is null) = 'checked', 'hand-entered catalog specs count as checked');
select public.t_expect(not exists (select 1 from public.catalog_items where specs <> '{}'::jsonb and specs_review = 'none'), 'every product with specs has a review state');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A Corp');
update public.companies set max_users = null;
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.ph', now()),
  ('5a000000-0000-0000-0000-000000000001', 'sales@supplier-x.ph', now()),
  ('5a000000-0000-0000-0000-000000000002', 'sales@supplier-y.ph', now()),
  ('ad000000-0000-0000-0000-000000000001', 'team@armino4.ph', now());
insert into public.profiles (user_id, company_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'Owner A'),
  ('ad000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'engineer', 'App team');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');
insert into public.suppliers (id, company_id, name, listed) values
  ('5b000000-0000-0000-0000-000000000001', null, 'X Solar Trading', true),
  ('5b000000-0000-0000-0000-000000000002', null, 'Y Supply', true);
insert into public.supplier_members (user_id, supplier_id) values
  ('5a000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001'),
  ('5a000000-0000-0000-0000-000000000002', '5b000000-0000-0000-0000-000000000002');

set role authenticated;

-- ---------------------------------------------------------------- supplier X adds products
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.submit_supplier_product('panel', 'JA Solar', 'JAM66D45-635/LB')$q$, 'a panel needs its datasheet');
select public.submit_supplier_product('mounting', 'SOEASY', 'Rail 4.2 m') is not null as ok \gset
select public.t_expect(:'ok', 'accessories still go in without a datasheet');
create temp table p as select public.submit_supplier_product('panel', 'JA Solar', 'JAM66D45-635/LB', '5b000000-0000-0000-0000-000000000001/ja-635.pdf') as id;
create temp table b as select public.submit_supplier_product('battery', 'Acme Cells', 'AC-16', '5b000000-0000-0000-0000-000000000001/ac16.pdf') as id;
grant select on p, b to authenticated;

select public.t_expect((select count(*) from public.datasheet_review_queue()) = 2, 'the supplier sees its two products to review');
select public.t_expect((select type from public.datasheet_read_target((select id from p))) = 'panel', 'the supplier may read its own datasheet');
select public.t_expect_error($q$select public.record_datasheet_read((select id from p), 'other/file.pdf', 'done', 'm', null, null, null, null, null, 1, 1)$q$, 'a read must be of the stored datasheet');

-- A good read: unverified specs with the catalog's identity, never the datasheet's brand flags.
select public.record_datasheet_read((select id from p), '5b000000-0000-0000-0000-000000000001/ja-635.pdf', 'done', 'claude-opus-5-5',
  '{"column_used":"635 W"}', '{"watts":635}', '[]',
  '{"id":"hacked","brand":"Other","model":"x","tier1":true,"watts":635,"vocV":49.1,"vmpV":40.9,"iscA":16.22,"impA":15.53,"lengthMm":2382,"widthMm":1134,"tempCoeffVocPct":-0.25}',
  null, 12000, 900) is not null as ok \gset
select public.t_expect(:'ok', 'a good read returns the saved specs');
reset role; -- the catalog row itself, as the database owner
select public.t_expect((select specs_review = 'unverified' and (specs ->> 'specsUnverified')::boolean and specs ->> 'model' = 'JA Solar JAM66D45-635/LB (specs unverified)'
                          and specs ->> 'brand' = 'JA Solar' and specs ->> 'id' = engine_key and engine_key like 'ja-solar-jam66d45-635-lb-%'
                          and (specs ->> 'vocV')::numeric = 49.1 and specs_source like 'Read automatically%not checked yet'
                        from public.catalog_items where id = (select id from p)), 'read specs are saved unverified under the catalog id, brand and model');
select public.t_expect((select (specs ->> 'tier1')::boolean from public.catalog_items where id = (select id from p)), 'Tier 1 comes from the catalog (JA Solar is a checked Tier 1 brand)');
set role authenticated;

-- A read with a value missing keeps the reading but no specs.
select public.record_datasheet_read((select id from b), '5b000000-0000-0000-0000-000000000001/ac16.pdf', 'done', 'claude-opus-5-5', '{}', '{"nominalV":51.2}',
  '[{"field":"ah","level":"missing","message":"x"}]', null, null, 1, 1) is null as ok \gset
select public.t_expect(:'ok', 'an incomplete read saves no specs');
reset role;
select public.t_expect((select specs = '{}'::jsonb and specs_review = 'none' and specs_reading ->> 'nominalV' = '51.2' from public.catalog_items where id = (select id from b)),
  'an incomplete read keeps the reading for the review form, and no specs for designs');
set role authenticated;
select public.t_expect_error($q$select public.save_datasheet_specs((select id from b), '{}', '{"nominalV":51.2,"kwh":16}', '[]', false)$q$, 'specs missing a required value are refused');
select public.t_expect_error($q$select public.save_datasheet_specs((select id from b), '{}', '{"nominalV":51.2,"ah":314,"kwh":16.08}', '[{"field":"kwh","level":"error","message":"x"}]', true)$q$, 'values marked in red cannot be marked checked');
select public.save_datasheet_specs((select id from b), '{}', '{"nominalV":51.2,"ah":314,"kwh":16.08,"knownBrand":true}', '[]', true) is not null as ok \gset
reset role;
select public.t_expect((select specs_review = 'unverified' and specs_checked_as = 'supplier' and specs_checked_at is not null
                          and (specs ->> 'specsUnverified')::boolean and not (specs ->> 'knownBrand')::boolean
                          and specs ->> 'model' = 'Acme Cells AC-16 (specs unverified)'
                          and specs_source like 'Checked against the datasheet (ac16.pdf) by X Solar Trading%waiting for the ARMINO4 team to confirm'
                        from public.catalog_items where id = (select id from b)),
  'the supplier''s check is recorded but the specs stay unverified until the team confirms; an unknown brand stays unknown');
set role authenticated;

-- ---------------------------------------------------------------- other people
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000002', false);
select public.t_expect((select count(*) from public.datasheet_review_queue()) = 0, 'another supplier sees nothing to review');
select public.t_expect((select count(*) from public.datasheet_reads) = 0, 'another supplier sees no reads');
select public.t_expect_error($q$select * from public.datasheet_read_target((select id from p))$q$, 'another supplier cannot read the datasheet');
select public.t_expect_error($q$select public.save_datasheet_specs((select id from p), '{}', '{"watts":1,"vocV":1,"vmpV":1,"iscA":1,"impA":1,"lengthMm":1,"widthMm":1}', '[]', true)$q$, 'another supplier cannot change the specs');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select * from public.datasheet_read_target((select id from p))$q$, 'an installer cannot read supplier datasheets with the reader');
select public.t_expect(not exists (select 1 from public.catalog_items where id = (select id from p)), 'installers do not see a pending product or its specs');
select public.t_expect((select count(*) from public.datasheet_reads) = 0, 'installers see no reads');
select public.t_expect_error($q$insert into public.datasheet_reads (catalog_item_id, datasheet_path, status) values ((select id from p), 'x', 'done')$q$, 'nobody writes reads directly');

-- ---------------------------------------------------------------- the ARMINO4 team
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.datasheet_review_queue() q where q.id in ((select id from p), (select id from b))) = 2, 'the team sees supplier products to review');
select public.t_expect((select count(*) from public.datasheet_reads) = 2, 'the team sees the reads');
select public.admin_review_product((select id from p), true, null);

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select (specs ->> 'specsUnverified')::boolean from public.catalog_items where id = (select id from p)), 'once approved, installers get the specs, still flagged unverified');

select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.save_datasheet_specs((select id from p), '{"watts":635}',
  '{"watts":635,"vocV":49.1,"vmpV":40.9,"iscA":16.22,"impA":15.53,"lengthMm":2382,"widthMm":1134,"tempCoeffVocPct":-0.25}', '[]', true) is not null as ok \gset
reset role;
select public.t_expect((select specs_review = 'checked' and specs_checked_as = 'armino4' and not (specs ? 'specsUnverified') and specs ->> 'model' = 'JA Solar JAM66D45-635/LB'
                        from public.catalog_items where id = (select id from p)), 'the team marks the specs checked: the flag and the "(specs unverified)" text go');
set role authenticated;
select public.t_expect((select count(*) from public.datasheet_review_queue() q where q.id = (select id from p) and q.specs_review = 'checked') = 1, 'checked supplier products stay listed, last');
select public.t_expect((select q.specs_review = 'unverified' and q.specs_checked_as = 'supplier' from public.datasheet_review_queue() q where q.id = (select id from b)),
  'the team sees the supplier''s check waiting for it');
select public.save_datasheet_specs((select id from b), '{}', '{"nominalV":51.2,"ah":314,"kwh":16.08}', '[]', true) is not null as ok \gset
reset role;
select public.t_expect((select specs_review = 'checked' and specs_checked_as = 'armino4' and not (specs ? 'specsUnverified') from public.catalog_items where id = (select id from b)),
  'the team confirms the supplier''s check');
set role authenticated;

-- ---------------------------------------------------------------- cost guard
reset role;
insert into public.datasheet_reads (catalog_item_id, datasheet_path, status) select (select id from p), 'x', 'failed' from generate_series(1, 9);
set role authenticated;
select public.t_expect_error($q$select * from public.datasheet_read_target((select id from p))$q$, 'no more than 10 reads a day per product');
