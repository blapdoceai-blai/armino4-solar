-- 2 Dec 2026: company setup so other installers can use the app as paying customers.
-- Each company keeps its own name, brand, logo, contact and TIN (printed on quotes, proposals,
-- drawings and the client portal), its own standard prices (companies.quote_rates, migration 7),
-- and its own team: the owner invites colleagues by email with a role, changes roles and removes
-- people. A company always keeps at least one owner.
--
-- Roles stay as in migration 1: owner (everything, incl. company settings and team),
-- engineer (designs + overrides), sales (clients, designs, quotes), crew (installation and
-- after-sales work). 'client' is the portal role and is never given through an invite.
--
-- companies.max_users: how many team members the plan allows (null = no limit). Billing sets it;
-- app users cannot change it. Invites still open count towards it.
--
-- Re-runnable: every statement checks before it creates. Ends with a verification select.

-- ---------------------------------------------------------------- 1. company profile
alter table public.companies add column if not exists tin text;
alter table public.companies add column if not exists max_users integer;
comment on column public.companies.brand_name is 'Name shown to clients (quotes, proposals, drawings, portal); blank = companies.name';
comment on column public.companies.logo_path is 'company-logos/<company_id>/logo-<time>.png|jpg (public bucket)';
comment on column public.companies.tin is 'BIR TIN printed on quotes';
comment on column public.companies.max_users is 'Team members the plan allows (null = no limit). Set by billing, not by app users.';

alter table public.companies drop constraint if exists companies_max_users_check;
alter table public.companies add constraint companies_max_users_check check (max_users is null or max_users >= 1);
alter table public.companies drop constraint if exists companies_logo_path_check;
alter table public.companies add constraint companies_logo_path_check
  check (logo_path is null or (logo_path like id::text || '/%' and logo_path !~ '\.\.')) not valid;
alter table public.companies drop constraint if exists companies_text_lengths;
alter table public.companies add constraint companies_text_lengths check (
  length(name) between 2 and 120 and coalesce(length(brand_name), 0) <= 120 and coalesce(length(address), 0) <= 300
  and coalesce(length(contact), 0) <= 200 and coalesce(length(tin), 0) <= 30) not valid; -- new edits only

-- App users cannot change their own seat limit (the SQL editor and service role can).
create or replace function public.companies_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and new.max_users is distinct from old.max_users then
    raise exception 'The number of users comes with your plan and cannot be changed here';
  end if;
  return new;
end $$;
drop trigger if exists companies_guard on public.companies;
create trigger companies_guard before update on public.companies for each row execute function public.companies_guard();

-- ---------------------------------------------------------------- 2. logo bucket
-- Public read: the logo prints on client-facing pages opened without signing in. PNG or JPEG, 1 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-logos', 'company-logos', true, 1048576, array['image/png', 'image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "owners upload company logo" on storage.objects;
drop policy if exists "owners update company logo" on storage.objects;
drop policy if exists "owners delete company logo" on storage.objects;
drop policy if exists "staff read company logo" on storage.objects;
create policy "owners upload company logo" on storage.objects for insert to authenticated
  with check (bucket_id = 'company-logos' and (storage.foldername(name))[1] = public.current_company_id()::text and public.current_role_is('owner'));
create policy "owners update company logo" on storage.objects for update to authenticated
  using (bucket_id = 'company-logos' and (storage.foldername(name))[1] = public.current_company_id()::text and public.current_role_is('owner'));
create policy "owners delete company logo" on storage.objects for delete to authenticated
  using (bucket_id = 'company-logos' and (storage.foldername(name))[1] = public.current_company_id()::text and public.current_role_is('owner'));
create policy "staff read company logo" on storage.objects for select to authenticated
  using (bucket_id = 'company-logos' and (storage.foldername(name))[1] = public.current_company_id()::text and public.is_staff());

-- ---------------------------------------------------------------- 3. invites
create table if not exists public.company_invites (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies (id) on delete cascade,
  email        text not null,
  role         public.user_role not null,
  invited_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '14 days',
  accepted_at  timestamptz,
  accepted_by  uuid references auth.users (id) on delete set null,
  revoked_at   timestamptz
);
alter table public.company_invites drop constraint if exists company_invites_email_check;
alter table public.company_invites add constraint company_invites_email_check
  check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254);
alter table public.company_invites drop constraint if exists company_invites_role_check;
alter table public.company_invites add constraint company_invites_role_check check (role in ('owner', 'engineer', 'sales', 'crew'));
create unique index if not exists company_invites_open_uq on public.company_invites (company_id, email) where accepted_at is null and revoked_at is null;
create index if not exists company_invites_email_idx on public.company_invites (email);

alter table public.company_invites enable row level security;
drop policy if exists company_invites_select on public.company_invites;
create policy company_invites_select on public.company_invites for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
-- No write policies: invites change only through the functions below.
revoke all on public.company_invites from anon;
grant select on public.company_invites to authenticated;
grant select on public.company_invites to service_role;

-- ---------------------------------------------------------------- 4. team rules
-- Profiles change only through start_company / accept_invite / the team functions below, which keep
-- one owner per company and the seat limit. (Before: owners could write any profile row directly.)
drop policy if exists profiles_owner_write on public.profiles;

create or replace function public.company_seats_used(p_company uuid) returns integer
language sql stable security definer set search_path = public as $$
  select (select count(*) from profiles where company_id = p_company and role <> 'client')::integer
       + (select count(*) from company_invites where company_id = p_company and accepted_at is null and revoked_at is null and expires_at > now())::integer
$$;
revoke all on function public.company_seats_used(uuid) from public, anon, authenticated;

create or replace function public.require_owner() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid := public.current_company_id();
begin
  if auth.uid() is null or v is null then raise exception 'Sign in first'; end if;
  if not public.current_role_is('owner') then raise exception 'Only the owner can manage the team'; end if;
  return v;
end $$;
revoke all on function public.require_owner() from public, anon, authenticated;

/** Signed-in user's confirmed email, lower case (null when not confirmed). */
create or replace function public.my_confirmed_email() returns text
language sql stable security definer set search_path = public as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null
$$;
revoke all on function public.my_confirmed_email() from public, anon, authenticated;

-- Team list with emails (auth.users is not readable from the browser). Staff of the company only.
create or replace function public.company_members()
returns table (user_id uuid, full_name text, prc_license text, role public.user_role, email text, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.user_id, p.full_name, p.prc_license, p.role, u.email, p.created_at
  from profiles p left join auth.users u on u.id = p.user_id
  where p.company_id = public.current_company_id() and p.role <> 'client' and public.is_staff()
  order by (p.role = 'owner') desc, p.created_at
$$;

create or replace function public.invite_member(p_email text, p_role public.user_role)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_company uuid := public.require_owner();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_max integer;
  v_id uuid;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address'; end if;
  if p_role is null or p_role not in ('owner', 'engineer', 'sales', 'crew') then raise exception 'Choose owner, engineer, sales or crew'; end if;
  if exists (select 1 from profiles p join auth.users u on u.id = p.user_id where p.company_id = v_company and lower(u.email) = v_email) then
    raise exception '% is already on your team', v_email;
  end if;
  select id into v_id from company_invites
    where company_id = v_company and email = v_email and accepted_at is null and revoked_at is null and expires_at > now();
  if v_id is not null then
    -- Same person again: change the role and give it another 14 days.
    update company_invites set role = p_role, invited_by = auth.uid(), created_at = now(), expires_at = now() + interval '14 days' where id = v_id;
    return v_id;
  end if;
  -- An expired invite for the same email is closed so the open-invite index stays unique.
  update company_invites set revoked_at = now()
    where company_id = v_company and email = v_email and accepted_at is null and revoked_at is null;
  select max_users into v_max from companies where id = v_company;
  if v_max is not null and public.company_seats_used(v_company) >= v_max then
    raise exception 'Your plan allows % user%. Remove someone or cancel an invite first, or change plan.', v_max, case when v_max = 1 then '' else 's' end;
  end if;
  insert into company_invites (company_id, email, role, invited_by) values (v_company, v_email, p_role, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.revoke_invite(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_company uuid := public.require_owner();
begin
  update company_invites set revoked_at = now()
    where id = p_id and company_id = v_company and accepted_at is null and revoked_at is null;
  if not found then raise exception 'Invite not found'; end if;
end $$;

-- Invites waiting for the signed-in user (matched on their confirmed email).
create or replace function public.my_invites()
returns table (id uuid, company_name text, role public.user_role, invited_by_name text, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, coalesce(nullif(btrim(c.brand_name), ''), c.name), i.role, ip.full_name, i.expires_at
  from company_invites i
  join companies c on c.id = i.company_id
  left join profiles ip on ip.user_id = i.invited_by
  where i.email = public.my_confirmed_email() and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  order by i.created_at desc
$$;

create or replace function public.accept_invite(p_id uuid, p_full_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_inv company_invites%rowtype;
  v_email text := public.my_confirmed_email();
  v_max integer;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v_email is null then raise exception 'Confirm your email address first (check your inbox), then sign in again'; end if;
  if exists (select 1 from profiles where user_id = auth.uid()) then
    raise exception 'This account already belongs to a company. Sign up with another email to join this team.';
  end if;
  select * into v_inv from company_invites where id = p_id for update;
  if not found or v_inv.email <> v_email then raise exception 'Invite not found for %', v_email; end if;
  if v_inv.revoked_at is not null then raise exception 'This invite was cancelled. Ask the owner for a new one.'; end if;
  if v_inv.accepted_at is not null then raise exception 'This invite was already used'; end if;
  if v_inv.expires_at <= now() then raise exception 'This invite expired. Ask the owner for a new one.'; end if;
  -- The open invite already holds a seat, so only people already on the team count here.
  select max_users into v_max from companies where id = v_inv.company_id;
  if v_max is not null and (select count(*) from profiles where company_id = v_inv.company_id and role <> 'client') >= v_max then
    raise exception 'This team is full on its current plan. Ask the owner.';
  end if;
  insert into profiles (user_id, company_id, role, full_name) values (auth.uid(), v_inv.company_id, v_inv.role, nullif(btrim(p_full_name), ''));
  update company_invites set accepted_at = now(), accepted_by = auth.uid() where id = v_inv.id;
  return v_inv.company_id;
end $$;

create or replace function public.set_member_role(p_user uuid, p_role public.user_role) returns void
language plpgsql security definer set search_path = public as $$
declare v_company uuid := public.require_owner(); v_old public.user_role;
begin
  if p_role is null or p_role not in ('owner', 'engineer', 'sales', 'crew') then raise exception 'Choose owner, engineer, sales or crew'; end if;
  select role into v_old from profiles where user_id = p_user and company_id = v_company and role <> 'client' for update;
  if not found then raise exception 'Not on your team'; end if;
  if v_old = 'owner' and p_role <> 'owner'
     and not exists (select 1 from profiles where company_id = v_company and role = 'owner' and user_id <> p_user) then
    raise exception 'Make someone else owner first: a company needs at least one owner';
  end if;
  update profiles set role = p_role where user_id = p_user;
end $$;

create or replace function public.remove_member(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_company uuid := public.require_owner(); v_old public.user_role;
begin
  select role into v_old from profiles where user_id = p_user and company_id = v_company and role <> 'client' for update;
  if not found then raise exception 'Not on your team'; end if;
  if v_old = 'owner' and not exists (select 1 from profiles where company_id = v_company and role = 'owner' and user_id <> p_user) then
    raise exception 'Make someone else owner first: a company needs at least one owner';
  end if;
  -- Their saved work stays with the company; they lose access at once.
  delete from profiles where user_id = p_user;
end $$;

-- Anyone on the team: their own name and PRC licence (printed on overrides and drawings).
create or replace function public.update_my_profile(p_full_name text, p_prc_license text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  update profiles set full_name = nullif(left(btrim(coalesce(p_full_name, '')), 120), ''),
                      prc_license = nullif(left(btrim(coalesce(p_prc_license, '')), 40), '')
    where user_id = auth.uid();
  if not found then raise exception 'No company profile for this user'; end if;
end $$;

revoke all on function public.company_members(), public.invite_member(text, public.user_role), public.revoke_invite(uuid),
  public.my_invites(), public.accept_invite(uuid, text), public.set_member_role(uuid, public.user_role),
  public.remove_member(uuid), public.update_my_profile(text, text) from public, anon;
grant execute on function public.company_members(), public.invite_member(text, public.user_role), public.revoke_invite(uuid),
  public.my_invites(), public.accept_invite(uuid, text), public.set_member_role(uuid, public.user_role),
  public.remove_member(uuid), public.update_my_profile(text, text) to authenticated;

-- Edge functions read the logo path and TIN with the admin client (hosted service_role has no default grants).
grant select on public.companies to service_role;

-- ---------------------------------------------------------------- verification
select
  (select count(*) = 1 from information_schema.columns where table_schema = 'public' and table_name = 'companies' and column_name = 'tin') as tin_column,
  (select count(*) = 1 from information_schema.columns where table_schema = 'public' and table_name = 'companies' and column_name = 'max_users') as max_users_column,
  (select public from storage.buckets where id = 'company-logos') as logo_bucket_public,
  (select count(*) = 4 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like '%company logo') as logo_policies,
  (select relrowsecurity from pg_class where oid = 'public.company_invites'::regclass) as invites_rls,
  (select count(*) = 0 from pg_policies where tablename = 'profiles' and policyname = 'profiles_owner_write') as profiles_locked,
  (select count(*) = 8 from pg_proc where pronamespace = 'public'::regnamespace and proname in
     ('company_members', 'invite_member', 'revoke_invite', 'my_invites', 'accept_invite', 'set_member_role', 'remove_member', 'update_my_profile')) as team_functions,
  (select count(*) = 1 from pg_trigger where tgname = 'companies_guard') as seat_guard;
