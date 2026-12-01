-- After-sales (migration 29): re-runnable, staff (crew included) record warranties, visits, tickets
-- and photos inside their own company; photos sit under <company>/<client>/service/ and belong to a
-- ticket of the same client; only editors delete a warranty or ticket; portal clients and other
-- companies see nothing.
\set ON_ERROR_STOP 1

-- Pasting the migration a second time must finish cleanly.
\ir ../migrations/20261202000029_aftersales.sql
\ir ../migrations/20261202000029_aftersales.sql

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
select public.t_expect(true, 'migration 29 applies twice without errors');
select public.t_expect((select count(*) = 20 from pg_policies where tablename in ('aftersales_warranties', 'aftersales_tasks', 'aftersales_visits', 'service_tickets', 'service_photos')),
  'four policies per table, none duplicated');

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
insert into public.service_tickets (company_id, client_id, title) values
  ('bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'B ticket');

set role authenticated;
-- Owner records the warranties and the plan.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
insert into public.aftersales_warranties (client_id, code, label, product, serials, product_years, performance_years)
  values ('c0000000-0000-0000-0000-00000000000a', 'panels', 'Solar panels', '24 × JinKo 615 W', E'SN1\nSN2', 12, 30);
select public.t_expect((select company_id = 'aaaaaaaa-0000-0000-0000-000000000000' from public.aftersales_warranties), 'owner A saves a warranty; company comes from the profile');
select public.t_expect_error($q$insert into public.aftersales_warranties (client_id, code, label) values ('c0000000-0000-0000-0000-00000000000a', 'panels', 'Again')$q$, 'one row per client and warranty');
select public.t_expect_error($q$insert into public.aftersales_warranties (client_id, code, label, product_years) values ('c0000000-0000-0000-0000-00000000000a', 'inverter', 'Inverter', 99)$q$, 'impossible warranty years are refused');
select public.t_expect_error($q$insert into public.aftersales_warranties (client_id, code, label) values ('c0000000-0000-0000-0000-00000000000b', 'panels', 'Panels')$q$, 'cannot add a warranty to another company''s client');
insert into public.aftersales_tasks (client_id, code, every_months) values ('c0000000-0000-0000-0000-00000000000a', 'panel_cleaning', 3);
select public.t_expect_error($q$insert into public.aftersales_tasks (client_id, code, every_months) values ('c0000000-0000-0000-0000-00000000000a', 'electrical_test', 0)$q$, 'a task repeats at least monthly');

-- Crew log visits, open and work a ticket, add photos.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
insert into public.aftersales_visits (client_id, task_code, done_on, done_by) values ('c0000000-0000-0000-0000-00000000000a', 'panel_cleaning', '2027-03-05', 'Jun');
update public.aftersales_warranties set registered_on = '2026-12-20';
select public.t_expect((select registered_on = '2026-12-20' from public.aftersales_warranties), 'crew update a warranty');
insert into public.service_tickets (id, client_id, title, category, priority, reported_on)
  values ('d0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000a', 'Inverter F23', 'inverter_alarm', 'urgent', '2027-03-01');
select public.t_expect((select count(*) = 1 from public.service_tickets), 'crew see only company A''s tickets');
select public.t_expect_error($q$update public.service_tickets set status = 'resolved', resolved_on = '2027-02-01'$q$, 'resolved date cannot be before the report');
update public.service_tickets set status = 'resolved', resolved_on = '2027-03-03', resolution = 'Reset, firmware updated', cost_php = 0;
insert into public.service_photos (client_id, ticket_id, path, name)
  values ('c0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-000000000001',
          'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/service/d0000000-0000-0000-0000-000000000001/p1.jpg', 'p1.jpg');
insert into storage.objects (bucket_id, name, owner) values ('install-photos', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/service/d0000000-0000-0000-0000-000000000001/p1.jpg', 'a0000000-0000-0000-0000-000000000004');
select public.t_expect_error($q$insert into public.service_photos (client_id, ticket_id, path, name)
  values ('c0000000-0000-0000-0000-0000000000a2', 'd0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-0000000000a2/service/x.jpg', 'x.jpg')$q$,
  'a photo cannot hang on another client''s ticket');
select public.t_expect_error($q$insert into public.service_photos (client_id, ticket_id, path, name)
  values ('c0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/mounting/x.jpg', 'x.jpg')$q$,
  'service photos sit under <company>/<client>/service/');
delete from public.service_tickets;
delete from public.aftersales_warranties;
select public.t_expect((select count(*) = 1 from public.service_tickets), 'crew cannot delete a ticket');
select public.t_expect((select count(*) = 1 from public.aftersales_warranties), 'crew cannot delete a warranty');

-- Another crew member cannot delete someone else's visit or photo.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000005', false);
delete from public.aftersales_visits;
delete from public.service_photos;
select public.t_expect((select count(*) = 1 from public.aftersales_visits), 'other crew cannot delete the visit');
select public.t_expect((select count(*) = 1 from public.service_photos), 'other crew cannot delete the photo');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
delete from public.aftersales_visits;
select public.t_expect((select count(*) = 0 from public.aftersales_visits), 'the crew member who logged a visit can remove it');

-- Portal clients and company B see nothing of A.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect((select count(*) = 0 from public.service_tickets), 'portal client sees no tickets');
select public.t_expect((select count(*) = 0 from public.aftersales_warranties), 'portal client sees no warranties');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 from public.service_tickets where client_id = 'c0000000-0000-0000-0000-00000000000b'), 'owner B sees only B''s ticket');
select public.t_expect((select count(*) = 0 from public.service_photos), 'owner B sees none of A''s photos');

-- Owner A deletes the ticket; its photo rows go with it.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
delete from public.service_tickets where client_id = 'c0000000-0000-0000-0000-00000000000a';
select public.t_expect((select count(*) = 0 from public.service_tickets), 'owner deletes the ticket');
select public.t_expect((select count(*) = 0 from public.service_photos), 'ticket photos are removed with the ticket');
reset role;
