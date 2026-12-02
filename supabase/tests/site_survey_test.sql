-- Site survey (migration 45): re-runnable, staff (crew included) fill in surveys inside their own
-- company, photos sit under <company>/<client>/, only editors delete a survey, portal clients and
-- other companies see nothing.
\set ON_ERROR_STOP 1

-- Pasting the migration a second time must finish cleanly.
\ir ../migrations/20261202000045_site_survey.sql
\ir ../migrations/20261202000045_site_survey.sql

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
select public.t_expect(true, 'migration 45 applies twice without errors');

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
insert into public.site_surveys (company_id, client_id, main_breaker_a) values
  ('bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 60);

set role authenticated;
-- Crew fill in the survey on site.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
insert into public.site_surveys (client_id, surveyed_on, surveyed_by, surfaces, supply_phase, main_breaker_a, service_drop, pv_run_m, ac_run_m, existing_earth, soil)
  values ('c0000000-0000-0000-0000-00000000000a', '2026-12-03', 'Jun',
          '[{"id":"s1","name":"Main roof","type":"roof","lengthMm":9770,"widthMm":6700,"direction":"S","tiltDeg":15}]',
          'single', 60, 'overhead', 18, 12, 'none', 'clay');
select public.t_expect((select company_id = 'aaaaaaaa-0000-0000-0000-000000000000' and jsonb_array_length(surfaces) = 1 from public.site_surveys), 'crew start a survey; company comes from the profile');
select public.t_expect((select count(*) = 1 from public.site_surveys), 'crew A see only company A''s survey');
update public.site_surveys set main_breaker_a = 100, notes = 'Ladder needed, 2 storeys';
select public.t_expect((select main_breaker_a = 100 from public.site_surveys), 'crew update the survey');
select public.t_expect_error($q$insert into public.site_surveys (client_id) values ('c0000000-0000-0000-0000-00000000000a')$q$, 'one survey per client');
select public.t_expect_error($q$insert into public.site_surveys (client_id) values ('c0000000-0000-0000-0000-00000000000b')$q$, 'cannot survey another company''s client');
select public.t_expect_error($q$update public.site_surveys set surfaces = '{"a":1}'$q$, 'surfaces must be a list');
select public.t_expect_error($q$update public.site_surveys set soil = 'lava'$q$, 'unknown soil type refused');
select public.t_expect_error($q$update public.site_surveys set main_breaker_a = 0$q$, 'a 0 A main breaker is refused');
select public.t_expect_error($q$update public.site_surveys set status = 'approved'$q$, 'status is in progress or done');

insert into public.site_survey_photos (client_id, section, surface_key, path, name)
  values ('c0000000-0000-0000-0000-00000000000a', 'roof', 's1', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/roof/p1.jpg', 'p1.jpg');
insert into storage.objects (bucket_id, name, owner) values ('survey-photos', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/roof/p1.jpg', 'a0000000-0000-0000-0000-000000000004');
select public.t_expect_error($q$insert into public.site_survey_photos (client_id, section, path, name)
  values ('c0000000-0000-0000-0000-00000000000a', 'roof', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-0000000000a2/x.jpg', 'x.jpg')$q$,
  'a photo row cannot point into another client''s folder');
select public.t_expect_error($q$insert into public.site_survey_photos (client_id, section, path, name)
  values ('c0000000-0000-0000-0000-00000000000a', 'Main Panel!', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/x.jpg', 'x.jpg')$q$,
  'section codes are lower-case words');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('survey-photos', 'bbbbbbbb-0000-0000-0000-000000000000/c/x.jpg')$q$,
  'crew cannot upload into another company''s photo folder');
delete from public.site_surveys;
select public.t_expect((select count(*) = 1 from public.site_surveys), 'crew cannot delete a survey');

-- Another crew member cannot delete someone else's photo; the uploader can.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000005', false);
delete from public.site_survey_photos;
delete from storage.objects where bucket_id = 'survey-photos';
select public.t_expect((select count(*) = 1 from public.site_survey_photos), 'other crew cannot delete the photo row');
select public.t_expect((select count(*) = 1 from storage.objects where bucket_id = 'survey-photos'), 'other crew cannot delete the photo file');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
delete from storage.objects where bucket_id = 'survey-photos';
delete from public.site_survey_photos;
select public.t_expect((select count(*) = 0 from public.site_survey_photos), 'the uploader can delete their photo');

-- Portal clients and company B see nothing.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect((select count(*) = 0 from public.site_surveys), 'portal client sees no survey');
select public.t_expect_error($q$insert into public.site_surveys (client_id) values ('c0000000-0000-0000-0000-0000000000a2')$q$, 'portal client cannot start a survey');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 from public.site_surveys where client_id = 'c0000000-0000-0000-0000-00000000000b'), 'owner B sees only B''s survey');
select public.t_expect((select count(*) = 0 from public.site_surveys where client_id = 'c0000000-0000-0000-0000-00000000000a'), 'owner B sees none of A''s surveys');

-- Owner A can delete the survey.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
delete from public.site_surveys where client_id = 'c0000000-0000-0000-0000-00000000000a';
select public.t_expect((select count(*) = 0 from public.site_surveys), 'owner deletes the survey');
reset role;
