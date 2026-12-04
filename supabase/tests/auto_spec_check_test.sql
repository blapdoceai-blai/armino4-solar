-- Automatic spec check (migration 59): re-runnable; only the read-datasheet function (service key) or the ARMINO4 team
-- can mark specs checked automatically, only when nothing needs a person; a supplier's product is approved with it.
-- One datasheet with an inverter and its battery adds each model as its own kind.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000059_auto_spec_check.sql
\ir ../migrations/20261204000059_auto_spec_check.sql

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
select public.t_expect(true, 'migration 59 applies twice without errors');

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


-- A supplier's panel, read a minute ago with clean values; another read long ago; one whose read needs a person.
create temp table p as select specs from public.catalog_items where company_id is null and type = 'panel' and specs_review = 'checked' and specs <> '{}'::jsonb limit 1;
grant select on p to authenticated, service_role;
insert into public.catalog_items (id, company_id, type, brand, model, specs, datasheet_path, status, specs_review, specs_problems, submitted_by_supplier) values
  ('c1000000-0000-0000-0000-000000000001', null, 'panel', 'Acme Solar', 'ACM-610', (select specs from p), '5b000000-0000-0000-0000-000000000001/a.pdf', 'pending', 'unverified', '[]', '5b000000-0000-0000-0000-000000000001'),
  ('c1000000-0000-0000-0000-000000000002', null, 'panel', 'Acme Solar', 'ACM-615', (select specs from p), '5b000000-0000-0000-0000-000000000001/b.pdf', 'pending', 'unverified', '[]', '5b000000-0000-0000-0000-000000000001'),
  ('c1000000-0000-0000-0000-000000000003', null, 'panel', 'Acme Solar', 'ACM-620', (select specs from p), '5b000000-0000-0000-0000-000000000001/c.pdf', 'pending', 'unverified',
   '[{"field":"watts","level":"check","hold":true,"message":"Vmp x Imp does not match"}]', '5b000000-0000-0000-0000-000000000001'),
  ('c1000000-0000-0000-0000-000000000004', null, 'panel', 'Acme Solar', 'ACM-625', (select specs from p), 'armino4/d.pdf', 'approved', 'unverified', '[]', null);
insert into public.datasheet_reads (catalog_item_id, datasheet_path, status, created_at) values
  ('c1000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001/a.pdf', 'done', now() - interval '1 minute'),
  ('c1000000-0000-0000-0000-000000000002', '5b000000-0000-0000-0000-000000000001/b.pdf', 'done', now() - interval '2 hours'),
  ('c1000000-0000-0000-0000-000000000003', '5b000000-0000-0000-0000-000000000001/c.pdf', 'done', now() - interval '1 minute');

-- ---------------------------------------------------------------- the read-datasheet function (service key)
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select set_config('request.jwt.claim.sub', '', false);
select public.auto_check_datasheet_specs('c1000000-0000-0000-0000-000000000001');
select public.t_expect_error($q$select public.auto_check_datasheet_specs('c1000000-0000-0000-0000-000000000002')$q$, 'only right after a read');
select public.t_expect_error($q$select public.auto_check_datasheet_specs('c1000000-0000-0000-0000-000000000003')$q$, 'not when a value needs a person');
reset role;
select set_config('request.jwt.claims', '', false);
select public.t_expect((select specs_review = 'checked' and specs_checked_as = 'auto' and status = 'approved' and specs_checked_by is null
                          and specs_source like '%checked automatically%' and not (specs ? 'specsUnverified') and model = 'ACM-610'
                          and specs ->> 'model' not like '%unverified%' and review_note like 'Approved automatically%'
                        from public.catalog_items where id = 'c1000000-0000-0000-0000-000000000001'), 'checked automatically, approved, ready for designs');
select public.t_expect((select specs_review = 'unverified' and status = 'pending' from public.catalog_items where id = 'c1000000-0000-0000-0000-000000000003'),
  'the held one waits for the team');

-- ---------------------------------------------------------------- people
set role authenticated;
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.auto_check_datasheet_specs('c1000000-0000-0000-0000-000000000002', null, (select specs from public.catalog_items where id = 'c1000000-0000-0000-0000-000000000002'), '[]')$q$,
  'a supplier cannot mark its own product checked');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.auto_check_datasheet_specs('c1000000-0000-0000-0000-000000000004', null, '{}', '[]')$q$, 'an installer cannot either');
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.auto_check_datasheet_specs('c1000000-0000-0000-0000-000000000004', null, (select specs from p), '[{"field":"vmpV","level":"error","message":"x"}]')$q$,
  'the team''s run refuses values with an error');
select public.auto_check_datasheet_specs('c1000000-0000-0000-0000-000000000004', '{"watts":610}', (select specs from p), '[{"field":"notes","level":"check","message":"ok"}]');
reset role;
select public.t_expect((select specs_review = 'checked' and specs_checked_as = 'auto' and specs_checked_by = 'ad000000-0000-0000-0000-000000000001' and specs_reading = '{"watts":610}'
                        from public.catalog_items where id = 'c1000000-0000-0000-0000-000000000004'), 'the team runs the check on a product read earlier');

-- ---------------------------------------------------------------- an inverter and its battery on one sheet
insert into storage.objects (bucket_id, name, metadata) values ('supplier-files', 'armino4/kit.pdf', '{"eTag":"\"k1\"","size":10}');
set role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
create temp table k as select * from public.datasheet_intake_save('armino4/kit.pdf', null, 'added', 'inverter', 'Kitco',
  array['KIT-INV-6K', 'KIT-BAT-5', 'KIT-CABLE'], null, null, 1, 1, array['inverter', 'battery', 'other']);
reset role;
select public.t_expect((select count(*) from k) = 2, 'the cable is left out');
select public.t_expect((select type from public.catalog_items where id = (select id from k where model = 'KIT-INV-6K')) = 'inverter'
                   and (select type from public.catalog_items where id = (select id from k where model = 'KIT-BAT-5')) = 'battery', 'each model has its own kind');

drop function public.t_expect_error(text, text);
drop function public.t_expect(boolean, text);
