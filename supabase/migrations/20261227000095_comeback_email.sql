-- Migration 95: one-time "come back" email to installers who signed up and never returned.
-- email_sends has one row per person per campaign (its id is the unsubscribe token), so nobody is
-- emailed twice. email_opt_outs is who asked for no more of these. Safe to run more than once.

create table if not exists public.email_opt_outs (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.email_sends (
  id          uuid primary key default gen_random_uuid(),
  campaign    text not null,
  user_id     uuid not null references auth.users(id) on delete cascade,
  status      text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  provider_id text,
  last_event  text,
  error       text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  unique (campaign, user_id)
);

alter table public.email_opt_outs enable row level security;
alter table public.email_sends enable row level security;
revoke all on public.email_opt_outs, public.email_sends from anon, authenticated;
grant select, insert, update on public.email_sends to service_role;
grant select, insert on public.email_opt_outs to service_role;

-- Claims up to p_limit people, newest sign-up first, and returns who to write to. Left out: the ARMINO4
-- team, test companies, people who came back an hour or more after signing up, addresses that cannot
-- exist, opt-outs, and anyone already claimed for this campaign.
create or replace function public.claim_comeback_emails(p_campaign text, p_since timestamptz, p_limit integer)
returns table (send_id uuid, email text)
language sql security definer set search_path = public as $$
  with due as (
    select u.id, u.email::text as addr
    from auth.users u
    left join profiles p on p.user_id = u.id
    left join companies c on c.id = p.company_id
    where u.created_at >= p_since
      and u.email_confirmed_at is not null
      and coalesce(c.is_test, false) = false
      and coalesce(greatest(p.last_seen_at, u.last_sign_in_at), u.created_at) < u.created_at + interval '60 minutes'
      and u.email !~* '@example\.(com|org|net)$'
      and not (u.email ~* '@gmail\.com$' and (
        length(replace(split_part(split_part(u.email, '@', 1), '+', 1), '.', '')) not between 6 and 30
        or split_part(u.email, '@', 1) !~* '^[a-z0-9.+]+$'))
      and not exists (select 1 from platform_admins a where a.user_id = u.id)
      and not exists (select 1 from email_opt_outs o where o.user_id = u.id)
      and not exists (select 1 from email_sends s where s.user_id = u.id and s.campaign = p_campaign)
    order by u.created_at desc
    limit greatest(0, least(p_limit, 50))
  ), claimed as (
    insert into email_sends (campaign, user_id)
    select p_campaign, id from due
    on conflict (campaign, user_id) do nothing
    returning id, user_id
  )
  select claimed.id, due.addr from claimed join due on due.id = claimed.user_id
$$;
revoke all on function public.claim_comeback_emails(text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.claim_comeback_emails(text, timestamptz, integer) to service_role;

-- The unsubscribe page: whoever holds the link from their email opts that account out.
create or replace function public.email_unsubscribe(p_token uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  select user_id into v_user from email_sends where id = p_token;
  if v_user is null then return false; end if;
  insert into email_opt_outs (user_id) values (v_user) on conflict (user_id) do nothing;
  return true;
end $$;
revoke all on function public.email_unsubscribe(uuid) from public;
grant execute on function public.email_unsubscribe(uuid) to anon, authenticated, service_role;

-- Check: one row, every column true.
select to_regclass('public.email_sends') is not null as sends_table,
       to_regclass('public.email_opt_outs') is not null as opt_outs_table,
       not has_function_privilege('anon', 'public.claim_comeback_emails(text,timestamptz,integer)', 'execute') as claim_is_private,
       has_function_privilege('anon', 'public.email_unsubscribe(uuid)', 'execute') as unsubscribe_is_public;
