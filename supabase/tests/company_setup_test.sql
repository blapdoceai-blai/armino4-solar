-- Company setup (migration 32): re-runnable; owners edit the company and logo, invite by email with a
-- role, change roles and remove people; a company always keeps an owner; the seat limit holds and
-- app users cannot raise it; invites only work for the invited, confirmed email of an account with
-- no company; other companies see nothing.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000032_company_setup.sql
\ir ../migrations/20261202000032_company_setup.sql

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
select public.t_expect(true, 'migration 32 applies twice without errors');
select public.t_expect((select count(*) = 4 from pg_policies where schemaname = 'storage' and policyname like '%company logo'), 'four logo policies, none duplicated');

insert into public.companies (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
-- Since migration 33 a new company starts with the trial's user limit; this test sets its own limits.
update public.companies set max_users = null;
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.ph', now()),
  ('a0000000-0000-0000-0000-000000000002', 'sales@a.ph', now()),
  ('a0000000-0000-0000-0000-000000000009', 'portal@client.ph', now()),
  ('b0000000-0000-0000-0000-000000000001', 'owner@b.ph', now()),
  ('d0000000-0000-0000-0000-000000000001', 'new.engineer@gmail.com', now()),
  ('d0000000-0000-0000-0000-000000000002', 'unconfirmed@gmail.com', null),
  ('d0000000-0000-0000-0000-000000000003', 'crew@gmail.com', now());
insert into public.profiles (user_id, company_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'Owner A'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales', 'Sales A'),
  ('a0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'client', 'Portal client'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner', 'Owner B');

set role authenticated;

-- ---------------------------------------------------------------- owner A: company profile and logo
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
update public.companies set brand_name = 'A Solar', address = 'Quezon City', contact = '0917 000 0000', tin = '123-456-789-000',
  logo_path = 'aaaaaaaa-0000-0000-0000-000000000000/logo-1.png' where id = 'aaaaaaaa-0000-0000-0000-000000000000';
select public.t_expect((select tin = '123-456-789-000' and brand_name = 'A Solar' from public.companies), 'owner edits name, brand, TIN and logo');
select public.t_expect_error($q$update public.companies set logo_path = 'bbbbbbbb-0000-0000-0000-000000000000/logo.png'$q$, 'logo must sit in the company''s own folder');
select public.t_expect_error($q$update public.companies set max_users = 99$q$, 'owner cannot raise the seat limit');
insert into storage.objects (bucket_id, name) values ('company-logos', 'aaaaaaaa-0000-0000-0000-000000000000/logo-1.png');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('company-logos', 'bbbbbbbb-0000-0000-0000-000000000000/logo.png')$q$, 'owner cannot upload into another company''s logo folder');
select public.t_expect_error($q$insert into public.profiles (user_id, company_id, role) values ('d0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner')$q$, 'owners no longer write profiles directly');

-- Team list: staff only, emails included, portal client left out.
select public.t_expect((select count(*) = 2 and bool_and(email is not null) from public.company_members()), 'team list shows owner and sales with emails, not the portal client');

-- Invites
select public.invite_member('  New.Engineer@Gmail.com ', 'engineer');
select public.t_expect((select count(*) = 1 and bool_and(email = 'new.engineer@gmail.com') from public.company_invites), 'invite stored in lower case');
select public.invite_member('new.engineer@gmail.com', 'sales');
select public.t_expect((select count(*) = 1 and bool_and(role = 'sales') from public.company_invites), 'inviting the same email again changes the role, no duplicate');
select public.t_expect_error($q$select public.invite_member('sales@a.ph', 'crew')$q$, 'cannot invite someone already on the team');
select public.t_expect_error($q$select public.invite_member('not-an-email', 'crew')$q$, 'email must look like an email');
select public.t_expect_error($q$select public.invite_member('x@y.ph', 'client')$q$, 'cannot invite as client');
select public.invite_member('unconfirmed@gmail.com', 'crew');
select public.invite_member('crew@gmail.com', 'crew');

-- Seat limit (set by billing / SQL editor): 2 members + 3 open invites = 5.
reset role;
select set_config('request.jwt.claim.sub', '', false); -- SQL editor: no signed-in user
update public.companies set max_users = 5 where id = 'aaaaaaaa-0000-0000-0000-000000000000';
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.invite_member('sixth@gmail.com', 'crew')$q$, 'seat limit counts open invites');

-- Sales cannot manage the team.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect((select count(*) = 3 from public.company_invites), 'sales sees the open invites');
select public.t_expect_error($q$select public.invite_member('x@y.ph', 'crew')$q$, 'sales cannot invite');
select public.t_expect_error($q$select public.remove_member('a0000000-0000-0000-0000-000000000001')$q$, 'sales cannot remove people');
update public.companies set brand_name = 'Hijack';
select public.t_expect((select brand_name = 'A Solar' from public.companies), 'sales update changes nothing');
select public.update_my_profile('  Sales Person ', 'PRC 123');
select public.t_expect((select full_name = 'Sales Person' from public.profiles where user_id = auth.uid()), 'anyone edits their own name and licence');

-- Owner B sees nothing of A.
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 0 from public.company_invites), 'other company sees none of A''s invites');
select public.t_expect((select count(*) = 1 from public.company_members()), 'other company sees only its own team');
select public.t_expect_error($q$select public.revoke_invite((select id from public.company_invites limit 1))$q$, 'other company cannot cancel A''s invite');

-- Invited engineer accepts.
select set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 and bool_and(company_name = 'A Solar' and role = 'sales') from public.my_invites()), 'invited user sees the invite with the brand name');
select public.t_expect((select count(*) = 0 from public.company_invites), 'invited user cannot read the invites table before joining');
select public.accept_invite((select id from public.my_invites()), 'Engr. New');
select public.t_expect((select company_id = 'aaaaaaaa-0000-0000-0000-000000000000' and role = 'sales' and full_name = 'Engr. New' from public.profiles where user_id = auth.uid()), 'accepting joins the company with the invited role');
select public.t_expect((select count(*) = 0 from public.my_invites()), 'used invite no longer listed');

-- Unconfirmed email cannot accept; someone else cannot take the invite.
select set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-000000000002', false);
select public.t_expect((select count(*) = 0 from public.my_invites()), 'unconfirmed email sees no invites');
reset role;
create temp table t_ids as select id, email from public.company_invites;
grant select on t_ids to authenticated;
set role authenticated;
select public.t_expect_error($q$select public.accept_invite((select id from t_ids where email = 'unconfirmed@gmail.com'))$q$, 'unconfirmed email cannot accept');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.accept_invite((select id from t_ids where email = 'crew@gmail.com'))$q$, 'another email cannot use the invite');

-- Owner A: cancel, roles, last owner, remove.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.revoke_invite((select id from t_ids where email = 'unconfirmed@gmail.com'));
select public.t_expect((select count(*) = 1 from public.company_invites where revoked_at is not null), 'owner cancels an invite');
select public.t_expect_error($q$select public.set_member_role('a0000000-0000-0000-0000-000000000001', 'engineer')$q$, 'last owner cannot step down');
select public.t_expect_error($q$select public.remove_member('a0000000-0000-0000-0000-000000000001')$q$, 'last owner cannot be removed');
select public.t_expect_error($q$select public.set_member_role('a0000000-0000-0000-0000-000000000009', 'owner')$q$, 'portal client cannot be promoted through the team');
select public.t_expect_error($q$select public.set_member_role('b0000000-0000-0000-0000-000000000001', 'crew')$q$, 'cannot change someone in another company');
select public.set_member_role('d0000000-0000-0000-0000-000000000001', 'owner');
select public.set_member_role('a0000000-0000-0000-0000-000000000001', 'engineer');
select public.t_expect((select role = 'engineer' from public.profiles where user_id = 'a0000000-0000-0000-0000-000000000001'), 'with a second owner the first can step down');

select set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-000000000001', false);
select public.remove_member('a0000000-0000-0000-0000-000000000002');
select public.t_expect((select count(*) = 0 from public.profiles where user_id = 'a0000000-0000-0000-0000-000000000002'), 'owner removes a member');
select public.t_expect((select count(*) = 1 from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'company stays');

-- Removed member has no company and could start one or accept a new invite.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect((select count(*) = 0 from public.clients), 'removed member sees no clients');
select public.t_expect((select public.current_company_id() is null), 'removed member has no company');

-- Someone already in a company cannot accept another company's invite.
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.invite_member('crew@gmail.com', 'crew');
reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into public.profiles (user_id, company_id, role) values ('d0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew');
set role authenticated;
select set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-000000000003', false);
select public.t_expect_error($q$select public.accept_invite((select id from public.my_invites() limit 1))$q$, 'someone already in a company cannot join another');

reset role;
select public.t_expect(true, 'company setup tests done');
