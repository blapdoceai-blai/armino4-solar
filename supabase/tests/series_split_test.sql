-- Series datasheet split (migration 54): re-runnable; a product added under a series name
-- ("SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3") becomes one product per model on the sheet. Models already in the
-- list are reused (checked values kept), the series entry leaves the list, and only the team or the
-- supplier that added it may split it.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000054_series_split.sql
\ir ../migrations/20261204000054_series_split.sql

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
select public.t_expect(true, 'migration 54 applies twice without errors');

select public.t_expect(public.catalog_model_key('Deye', 'Deye SUN-12K-SG06LP1-EU-CM3 12 kW (specs unverified)') = 'sun12ksg06lp1eucm3'
                       and public.catalog_model_key('Deye', 'SUN-12K-SG06 LP1-EU-CM3') = 'sun12ksg06lp1eucm3', 'model keys match the catalog name and the sheet code');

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
-- The 12K from the hand-typed list, not checked yet (the 10K stays checked as seeded).
update public.catalog_items set specs_review = 'unverified' where company_id is null and model = 'Deye SUN-12K-SG06LP1-EU-CM3 12 kW';
create temp table before as select count(*) as n from public.catalog_items where company_id is null;
grant select on before to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
insert into storage.objects (bucket_id, name) values ('supplier-files', 'armino4/deye-sg06.pdf');
create temp table s as select public.team_add_product('inverter', 'Deye', 'SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3', 'armino4/deye-sg06.pdf', null) as id;

-- ---------------------------------------------------------------- someone else cannot split it
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select * from public.split_series_product((select id from s), array['SUN-7K-SG06LP1-EU-CM3', 'SUN-8K-SG06LP1-EU-CM3'])$q$,
  'a supplier cannot split the team''s product');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select * from public.split_series_product((select id from s), array['SUN-7K-SG06LP1-EU-CM3', 'SUN-8K-SG06LP1-EU-CM3'])$q$,
  'an installer cannot split it');

-- ---------------------------------------------------------------- the team
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select * from public.split_series_product((select id from s), array['SUN-7K-SG06LP1-EU-CM3'])$q$, 'one model is not a series');
select public.t_expect_error($q$select * from public.split_series_product((select id from s), array['SUN-7K-SG06LP1-EU-CM3', 'SUN-7K-SG06 LP1-EU-CM3'])$q$,
  'the same model twice is still one model');
create temp table r as select * from public.split_series_product((select id from s),
  array['SUN-7K-SG06LP1-EU-CM3', 'SUN-7.6K-SG06LP1-EU-CM3', ' SUN-8K-SG06  LP1-EU-CM3 ', 'SUN-10K-SG06LP1-EU-CM3', 'SUN-12K-SG06LP1-EU-CM3', 'SUN-12K-SG06LP1-EU-CM3']);
select public.t_expect((select count(*) from r) = 5, 'five models, the repeat dropped');
select public.t_expect((select count(*) from r where action = 'created') = 3, 'three new products (7K, 7.6K, 8K)');
select public.t_expect((select action from r where model = 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW') = 'kept', 'the checked 10K is reused, its values kept');
select public.t_expect((select action from r where model = 'Deye SUN-12K-SG06LP1-EU-CM3 12 kW') = 'read', 'the unchecked 12K is reused and read again');
select public.t_expect((select model from r where action = 'created' order by model limit 1 offset 2) = 'SUN-8K-SG06 LP1-EU-CM3', 'spacing tidied');
select public.t_expect((select count(*) from public.datasheet_review_queue() q where q.id in (select id from r where action = 'created')) = 3,
  'the new products are on the review list');
select public.t_expect(not exists (select 1 from public.datasheet_review_queue() q where q.id = (select id from s)), 'the series entry left the list');
select public.t_expect((select type from public.datasheet_read_target((select id from r where model = 'SUN-7K-SG06LP1-EU-CM3'))) = 'inverter',
  'each new product can be read');
select public.t_expect_error($q$select * from public.split_series_product((select id from s), array['SUN-7K-SG06LP1-EU-CM3', 'SUN-8K-SG06LP1-EU-CM3'])$q$, 'a series is split once');
reset role;

select public.t_expect((select bool_and(company_id is null and status = 'approved' and specs = '{}'::jsonb and specs_review = 'none'
                                        and datasheet_path = 'armino4/deye-sg06.pdf' and brand = 'Deye')
                        from public.catalog_items where id in (select id from r where action = 'created')), 'new products: shared, approved, same datasheet, no specs yet');
select public.t_expect((select datasheet_path = 'armino4/deye-sg06.pdf' and specs_review = 'checked' and (specs ->> 'acKw')::numeric = 10
                        from public.catalog_items where model = 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW'), 'the 10K gets the datasheet, its checked specs untouched');
select public.t_expect((select status = 'rejected' and review_note like 'Split into one product per model%' from public.catalog_items where id = (select id from s)),
  'the series entry is kept out of the list with a note');
select public.t_expect((select count(*) from public.catalog_items where company_id is null) = (select n from before) + 4, 'only the series entry and the 3 new models were added');

-- ---------------------------------------------------------------- a supplier's own series stays waiting for the team
insert into storage.objects (bucket_id, name) values ('supplier-files', '5b000000-0000-0000-0000-000000000001/sofar.pdf');
set role authenticated;
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
create temp table sp as select public.submit_supplier_product('inverter', 'SOFAR', 'HYD 6-10K-EP series', '5b000000-0000-0000-0000-000000000001/sofar.pdf') as id;
create temp table rs as select * from public.split_series_product((select id from sp), array['HYD 6K-EP', 'HYD 8K-EP', 'Deye SUN-10K-SG06LP1-EU-CM3']);
reset role;
select public.t_expect((select count(*) from rs where action = 'created') = 3, 'the supplier''s models are added (other brands never match)');
select public.t_expect((select bool_and(status = 'pending' and submitted_by_supplier = '5b000000-0000-0000-0000-000000000001')
                        from public.catalog_items where id in (select id from rs)), 'they wait for the team, still the supplier''s own');

drop function public.t_expect_error(text, text);
drop function public.t_expect(boolean, text);
