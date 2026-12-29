-- Migration 96: the come-back email waits 2 days after sign-up. Safe to run more than once.

-- Claims up to p_limit people, newest sign-up first, and returns who to write to. Left out: the ARMINO4
-- team, test companies, people who came back an hour or more after signing up, sign-ups from the last
-- 2 days (too soon to say they left), impossible addresses, opt-outs and anyone already claimed.
create or replace function public.claim_comeback_emails(p_campaign text, p_since timestamptz, p_limit integer)
returns table (send_id uuid, email text)
language sql security definer set search_path = public as $$
  with due as (
    select u.id, u.email::text as addr
    from auth.users u
    left join profiles p on p.user_id = u.id
    left join companies c on c.id = p.company_id
    where u.created_at >= p_since
      and u.created_at < now() - interval '2 days'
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
