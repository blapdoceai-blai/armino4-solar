-- Net-metering pack (migration 37): applies twice; staff of a company keep one form row per client,
-- only their own; crew read only; portal clients see nothing; the pack files as a permit document.
\set ON_ERROR_STOP 1
\i :fixtures/../../migrations/20261202000037_net_metering_pack.sql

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
insert into public.net_metering_forms (company_id, client_id, can) values
  ('bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', '2222222222');

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
insert into public.net_metering_forms (client_id, can, service_id, form)
  values ('c0000000-0000-0000-0000-00000000000a', '1234567890', '987654', '{"applicantType":"owner","recMeter":true}');
select public.t_expect((select company_id = 'aaaaaaaa-0000-0000-0000-000000000000' from public.net_metering_forms), 'owner A saves a form; company comes from the profile');
select public.t_expect((select count(*) = 1 from public.net_metering_forms), 'owner A sees only company A''s forms');
select public.t_expect_error($q$insert into public.net_metering_forms (client_id) values ('c0000000-0000-0000-0000-00000000000a')$q$, 'one form per client');
select public.t_expect_error($q$insert into public.net_metering_forms (client_id) values ('c0000000-0000-0000-0000-00000000000b')$q$, 'cannot add a form to another company''s client');
select public.t_expect_error($q$update public.net_metering_forms set form = '[]' where can = '1234567890'$q$, 'form must be a JSON object');
update public.net_metering_forms set form = form || '{"repName":"Ana"}' where can = '1234567890';
select public.t_expect((select form->>'repName' = 'Ana' from public.net_metering_forms), 'owner A updates the form');

insert into public.permit_documents (client_id, step_code, req_code, kind, name, bucket, path)
  values ('c0000000-0000-0000-0000-00000000000a', 'meralco_net_metering', 'application_form', 'net_metering_pack', 'pack.html', 'permit-docs',
          'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/pack.html');
select public.t_expect((select count(*) = 1 from public.permit_documents where kind = 'net_metering_pack'), 'the pack files as a permit document');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect((select count(*) = 1 from public.net_metering_forms), 'crew see the form');
update public.net_metering_forms set can = '0000000000';
select public.t_expect((select can = '1234567890' from public.net_metering_forms), 'crew cannot edit the form');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect((select count(*) = 0 from public.net_metering_forms), 'portal client sees no forms');

select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 and min(can) = '2222222222' from public.net_metering_forms), 'owner B sees only B''s form');
reset role;
