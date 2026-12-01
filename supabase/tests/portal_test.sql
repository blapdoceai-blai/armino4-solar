-- Client portal (migration 30): re-runnable; owner/engineer/sales make the link, crew only read it;
-- other companies, portal-role users and anon see nothing; one link per client; the token must be
-- long and random-looking; tickets and photos record where they came from.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000030_client_portal.sql
\ir ../migrations/20261202000030_client_portal.sql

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
select public.t_expect(true, 'migration 30 applies twice without errors');
select public.t_expect((select count(*) = 4 from pg_policies where tablename = 'client_portals'), 'four policies, none duplicated');
select public.t_expect((select count(*) = 1 from pg_constraint where conname = 'service_tickets_source_check'), 'one source check on tickets');

insert into public.companies (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000004'), ('a0000000-0000-0000-0000-000000000009'), ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'client'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');
insert into public.clients (id, company_id, name, portal_user_id) values
  ('c0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client A', 'a0000000-0000-0000-0000-000000000009'),
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'Client B', null);

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
insert into public.client_portals (client_id, token, summary, monitoring_app, monitoring_url)
  values ('c0000000-0000-0000-0000-00000000000a', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde', '{"systemText":"24 panels"}', 'SOLARMAN Smart', 'https://home.solarmanpv.com');
select public.t_expect((select company_id = 'aaaaaaaa-0000-0000-0000-000000000000' from public.client_portals), 'owner A makes the link; company comes from the profile');
select public.t_expect_error($q$insert into public.client_portals (client_id, token) values ('c0000000-0000-0000-0000-00000000000a', 'ZZCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde')$q$, 'one link per client');
select public.t_expect_error($q$insert into public.client_portals (client_id, token) values ('c0000000-0000-0000-0000-00000000000b', 'YYCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde')$q$, 'cannot make a link for another company''s client');
select public.t_expect_error($q$update public.client_portals set token = 'short'$q$, 'a short token is refused');
select public.t_expect_error($q$update public.client_portals set monitoring_url = 'javascript:alert(1)'$q$, 'monitoring link must be https');
select public.t_expect_error($q$update public.client_portals set summary = '[1]'$q$, 'summary must be an object');
update public.client_portals set token = 'NewTokenGhIjKlMnOpQrStUvWxYz0123456789_-abcde', enabled = false;
select public.t_expect((select not enabled from public.client_portals), 'owner replaces the token and pauses the link');

-- Crew see the link but cannot change or delete it.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect((select count(*) = 1 from public.client_portals), 'crew see the link');
update public.client_portals set enabled = true;
delete from public.client_portals;
select public.t_expect((select count(*) = 1 and bool_and(not enabled) from public.client_portals), 'crew cannot change or delete the link');
select public.t_expect_error($q$insert into public.service_tickets (client_id, title, source) values ('c0000000-0000-0000-0000-00000000000a', 'X', 'email')$q$, 'ticket source is staff or portal');
insert into public.service_tickets (client_id, title) values ('c0000000-0000-0000-0000-00000000000a', 'Staff ticket');
select public.t_expect((select source = 'staff' from public.service_tickets), 'a staff ticket is marked staff');

-- Portal-role users, other companies and anon see no links.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect((select count(*) = 0 from public.client_portals), 'portal-role user sees no links');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 0 from public.client_portals), 'owner B sees none of A''s links');
reset role;
set role anon;
select public.t_expect_error($q$select * from public.client_portals$q$, 'anon cannot read links');
reset role;

-- The Edge Function (service role) records a client ticket and photo.
set role service_role;
insert into public.service_tickets (id, company_id, client_id, title, source, reported_by, reporter_contact, created_by, updated_by)
  values ('d0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000a', 'No power since typhoon', 'portal', 'Client A', '0917 000 0000', null, null);
insert into public.service_photos (company_id, client_id, ticket_id, path, name, from_client, uploaded_by)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-000000000002',
          'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/service/d0000000-0000-0000-0000-000000000002/a.jpg', 'a.jpg', true, null);
update public.client_portals set view_count = view_count + 1, last_viewed_at = now();
select public.t_expect((select count(*) = 1 from public.service_tickets where source = 'portal'), 'service role records a portal ticket');
reset role;

-- Deleting the client removes the link.
delete from public.clients where id = 'c0000000-0000-0000-0000-00000000000a';
select public.t_expect((select count(*) = 0 from public.client_portals), 'link goes with the client');
