-- Datasheet intake (migration 58): re-runnable; only the file is sent; the reader's models become one product each,
-- existing ones are linked (checked values kept), a supplier's wait for the team, unclear sheets are held, and
-- nobody can send a file from someone else's folder.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000058_datasheet_intake.sql
\ir ../migrations/20261204000058_datasheet_intake.sql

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
select public.t_expect(true, 'migration 58 applies twice without errors');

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
-- ---------------------------------------------------------------- the team, with a supplier box
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
create temp table r as select * from public.datasheet_intake_save('armino4/same-again.pdf', '5b000000-0000-0000-0000-000000000001', 'added', 'inverter', ' Deye ',
  array['SUN-7K-SG06LP1-EU-CM3', 'SUN-10K-SG06 LP1-EU-CM3', 'SUN-7K-SG06LP1-EU-CM3'], null, null, 100, 50);
select public.t_expect((select count(*) from r) = 2, 'two models, the repeat dropped');
select public.t_expect((select action from r where model = 'SUN-7K-SG06LP1-EU-CM3') = 'created', 'a new model is added');
select public.t_expect((select action from r where model = 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW') = 'kept', 'the checked 10K is linked, not added again');
select public.t_expect((select count(*) from public.datasheet_review_queue() q where q.id in (select id from r where action = 'created')) = 1, 'the new one is on the review list');
select public.t_expect((select type from public.datasheet_read_target((select id from r where action = 'created'))) = 'inverter', 'and can be read');
create temp table h as select * from public.datasheet_intake_save('armino4/same-again.pdf', null, 'held', 'other', '', '{}', 'This is not a panel, inverter or battery datasheet.', null, 10, 5);
select public.t_expect((select count(*) from h) = 0, 'a held sheet adds nothing');
select public.t_expect((select count(*) from public.held_datasheet_intakes() where reason like 'This is not a panel%') = 1, 'the team sees it on hold');
select public.dismiss_datasheet_intake((select id from public.held_datasheet_intakes() limit 1));
select public.t_expect((select count(*) from public.held_datasheet_intakes()) = 0, 'and can clear it');
select public.t_expect_error($q$select * from public.datasheet_intake_save('5b000000-0000-0000-0000-000000000001/same.pdf', null, 'added', 'panel', 'JA Solar', array['JAM-1'], null, null, 1, 1)$q$,
  'the team sends files from its own folder');
reset role;
select public.t_expect((select status = 'approved' and source_supplier = '5b000000-0000-0000-0000-000000000001' and submitted_by_supplier is null and brand = 'Deye'
                          and datasheet_path = 'armino4/same-again.pdf' and specs = '{}'::jsonb
                        from public.catalog_items where id = (select id from r where action = 'created')), 'team products: approved, supplier set, no specs yet');
select public.t_expect((select datasheet_path = 'armino4/deye-sg06.pdf' and specs_review = 'checked' from public.catalog_items where model = 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW'),
  'the 10K keeps its own datasheet and checked values');
select public.t_expect((select status = 'added' and jsonb_array_length(result) = 2 from public.datasheet_intakes where id = (select intake_id from r limit 1)), 'the intake is recorded');

-- ---------------------------------------------------------------- a supplier
set role authenticated;
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
create temp table rs as select * from public.datasheet_intake_save('5b000000-0000-0000-0000-000000000001/other.pdf', null, 'added', 'panel', 'Acme Solar',
  array['ACM-600', 'ACM-610'], null, 'PH distributor', 1, 1);
create temp table rk as select * from public.datasheet_intake_save('5b000000-0000-0000-0000-000000000001/same.pdf', null, 'added', 'inverter', 'Deye',
  array['SUN-7K-SG06LP1-EU-CM3'], null, null, 1, 1);
select public.t_expect((select action from rk) = 'other', 'a team product is left alone: the supplier adds its price');
select public.t_expect_error($q$select * from public.datasheet_intake_save('armino4/same-again.pdf', null, 'added', 'panel', 'Acme', array['ACM-1'], null, null, 1, 1)$q$,
  'a supplier cannot send the team''s file');
select public.t_expect((select count(*) from public.datasheet_intakes) = 2, 'a supplier sees only its own intakes');
reset role;
select public.t_expect((select bool_and(status = 'pending' and submitted_by_supplier = '5b000000-0000-0000-0000-000000000001' and review_note = 'PH distributor')
                        from public.catalog_items where id in (select id from rs)), 'a supplier''s products wait for the team, with its note');

-- ---------------------------------------------------------------- installers
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select * from public.datasheet_intake_save('aaaaaaaa-0000-0000-0000-000000000000/x.pdf', null, 'added', 'panel', 'Acme', array['ACM-1'], null, null, 1, 1)$q$,
  'installers cannot add products');
select public.t_expect((select count(*) from public.datasheet_intakes) = 0, 'installers see no intakes');
reset role;

drop function public.t_expect_error(text, text);
drop function public.t_expect(boolean, text);
