-- Installation tracker (migration 28): re-runnable, staff (crew included) record work inside their
-- own company, photos sit under <company>/<client>/, only editors delete a job, portal clients and
-- other companies see nothing.
\set ON_ERROR_STOP 1

-- Pasting the migration a second time must finish cleanly (Billy hit "already exists" on 27).
\ir ../migrations/20261201000028_installation.sql
\ir ../migrations/20261201000028_installation.sql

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
select public.t_expect(true, 'migration 28 applies twice without errors');

insert into public.companies (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000004'), ('a0000000-0000-0000-0000-000000000005'), ('a0000000-0000-0000-0000-000000000009'), ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'client'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');
insert into public.clients (id, company_id, name, portal_user_id) values
  ('c0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client A', 'a0000000-0000-0000-0000-000000000009'),
  ('c0000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client A2', null),
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'Client B', null);
insert into public.install_jobs (company_id, client_id, status) values
  ('bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'in_progress');

set role authenticated;
-- Owner schedules the job.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
insert into public.install_jobs (client_id, option_label, start_on, end_on, crew_lead, crew)
  values ('c0000000-0000-0000-0000-00000000000a', 'Better', '2026-12-07', '2026-12-09', 'Jun', '{Jun,Ramil}');
select public.t_expect((select company_id = 'aaaaaaaa-0000-0000-0000-000000000000' from public.install_jobs), 'owner A schedules a job; company comes from the profile');
select public.t_expect((select count(*) = 1 from public.install_jobs), 'owner A sees only company A''s job');
select public.t_expect_error($q$insert into public.install_jobs (client_id) values ('c0000000-0000-0000-0000-00000000000a')$q$, 'one job per client');
select public.t_expect_error($q$update public.install_jobs set end_on = '2026-12-01'$q$, 'end date cannot be before the start');
select public.t_expect_error($q$insert into public.install_jobs (client_id) values ('c0000000-0000-0000-0000-00000000000b')$q$, 'cannot add a job to another company''s client');
select public.t_expect_error($q$insert into public.install_readings (client_id, string_key, voc_v) values ('c0000000-0000-0000-0000-00000000000a', 'bad key', 400)$q$, 'string keys follow M<mppt>-<input><letter>');
select public.t_expect_error($q$insert into public.install_readings (client_id, string_key, voc_v) values ('c0000000-0000-0000-0000-00000000000a', 'M1-1a', 5000)$q$, 'an impossible Voc is refused');

-- Crew record the work, readings and photos.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
update public.install_jobs set status = 'in_progress', earth_ohm = 3.4, earth_tested_on = '2026-12-08';
select public.t_expect((select status = 'in_progress' and earth_ohm = 3.4 from public.install_jobs), 'crew update the job and earth reading');
insert into public.install_stages (client_id, code, status, checked) values ('c0000000-0000-0000-0000-00000000000a', 'materials', 'done', '{bom:panel-tcl-615}');
select public.t_expect_error($q$insert into public.install_stages (client_id, code) values ('c0000000-0000-0000-0000-00000000000a', 'materials')$q$, 'one row per client and stage');
insert into public.install_readings (client_id, string_key, voc_v, isc_a, module_temp_c, irradiance_wm2, riso_pos_mohm, riso_neg_mohm, polarity_ok)
  values ('c0000000-0000-0000-0000-00000000000a', 'M1-1a', 512.3, 14.1, 48, 820, 40, 38, true);
insert into public.install_photos (client_id, stage_code, path, name)
  values ('c0000000-0000-0000-0000-00000000000a', 'mounting', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/mounting/p1.jpg', 'p1.jpg');
insert into storage.objects (bucket_id, name, owner) values ('install-photos', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/mounting/p1.jpg', 'a0000000-0000-0000-0000-000000000004');
select public.t_expect_error($q$insert into public.install_photos (client_id, stage_code, path, name)
  values ('c0000000-0000-0000-0000-00000000000a', 'mounting', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-0000000000a2/x.jpg', 'x.jpg')$q$,
  'a photo row cannot point into another client''s folder');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('install-photos', 'bbbbbbbb-0000-0000-0000-000000000000/c/x.jpg')$q$,
  'crew cannot upload into another company''s photo folder');
delete from public.install_jobs;
select public.t_expect((select count(*) = 1 from public.install_jobs), 'crew cannot delete a job');

-- Another crew member cannot delete someone else's photo; the uploader can.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000005', false);
delete from public.install_photos;
delete from storage.objects where bucket_id = 'install-photos';
select public.t_expect((select count(*) = 1 from public.install_photos), 'other crew cannot delete the photo row');
select public.t_expect((select count(*) = 1 from storage.objects where bucket_id = 'install-photos'), 'other crew cannot delete the photo file');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
delete from storage.objects where bucket_id = 'install-photos';
delete from public.install_photos;
select public.t_expect((select count(*) = 0 from public.install_photos), 'the uploader can delete their photo');

-- Portal clients and company B see nothing.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect((select count(*) = 0 from public.install_jobs), 'portal client sees no installation job');
select public.t_expect((select count(*) = 0 from public.install_readings), 'portal client sees no readings');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 from public.install_jobs where client_id = 'c0000000-0000-0000-0000-00000000000b'), 'owner B sees only B''s job');
select public.t_expect((select count(*) = 0 from public.install_readings), 'owner B sees none of A''s readings');

-- Owner A can delete the job.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
delete from public.install_jobs where client_id = 'c0000000-0000-0000-0000-00000000000a';
select public.t_expect((select count(*) = 0 from public.install_jobs), 'owner deletes the job');
reset role;
