-- 6 Dec 2026: the free trial ends after 30 days (even with free quotes left) and is for 1 user.
--
--   billing_config.trial_days   how long the trial lasts (30). Change it with one UPDATE; it applies
--                               to companies that sign up after the change.
--   billing_config.trial_users  1 (was 3): a team must choose Team to invite colleagues.
--   company_billing.trial_until when this company's free quotes stop counting. Set on signup
--                               (now + trial_days). Companies already on the app get the full 30 days
--                               from the day this migration runs, so nobody is cut off at once.
--
-- After the trial ends: designs, safety checks and DRAFT PDFs stay free, re-issues to a client already
-- quoted stay free, prepaid quotes still work. Only the unused free trial quotes stop.
-- Trial companies with more than 1 user keep everyone (lowering the limit never removes anyone);
-- they just cannot invite more until they choose Team.
-- Paid and Enterprise companies are not touched.
--
-- Re-runnable: running it again does not move anyone's trial end date.

alter table public.billing_config add column if not exists trial_days integer not null default 30 check (trial_days >= 1);
alter table public.company_billing add column if not exists trial_until timestamptz;
comment on column public.company_billing.trial_until is 'Free trial quotes count until this time (signup + billing_config.trial_days).';

-- New companies: the trial ends trial_days after signup.
create or replace function public.company_billing_trial_until() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.trial_until is null then
    new.trial_until := now() + make_interval(days => (select trial_days from billing_config where id));
  end if;
  return new;
end $$;
drop trigger if exists company_billing_trial_until on public.company_billing;
create trigger company_billing_trial_until before insert on public.company_billing
  for each row execute function public.company_billing_trial_until();
revoke all on function public.company_billing_trial_until() from public, anon, authenticated;

-- Companies already here: 30 days from today (only those without a date, so a re-run changes nothing).
update public.company_billing
  set trial_until = now() + make_interval(days => (select trial_days from public.billing_config where id)), updated_at = now()
  where trial_until is null;

-- 1 user on the trial. sync_max_users (migration 33) only fires on a plan change, so trial companies are set here.
update public.billing_config set trial_users = 1, updated_at = now() where trial_users <> 1;
alter table public.billing_config alter column trial_users set default 1;
update public.companies c set max_users = public.plan_max_users(b.plan, b.extra_users)
  from public.company_billing b
  where b.company_id = c.id and b.plan = 'trial' and c.max_users is distinct from public.plan_max_users(b.plan, b.extra_users);

-- Quote allowance: as migration 31, but trial quotes only count until trial_until.
create or replace function public.claim_quote(p_company uuid, p_client uuid, p_quote uuid, p_draft boolean, p_dry_run boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b        company_billing;
  cfg      billing_config;
  v_as     text;
  v_reason text;
  v_trial_open boolean;
begin
  select * into cfg from billing_config where id;
  insert into company_billing (company_id) values (p_company) on conflict do nothing;
  select * into b from company_billing where company_id = p_company for update;
  v_trial_open := b.trial_until is null or b.trial_until > now();

  if p_draft then
    v_as := 'draft';
  elsif p_client is not null and exists (
      select 1 from quote_usage u where u.company_id = p_company and u.client_id = p_client
        and u.created_at > now() - make_interval(days => cfg.reissue_free_days)) then
    v_as := 'reissue';
  elsif b.plan <> 'trial' and (b.plan_until is null and b.plan = 'enterprise' or b.plan_until > now()) then
    v_as := 'plan';
  elsif v_trial_open and b.trial_used < cfg.trial_quotes then
    v_as := 'trial';
  elsif b.quote_credits > 0 then
    v_as := 'credit';
  else
    v_reason := case
      when b.plan <> 'trial' then 'Your plan has ended. Renew it, or buy quotes, under Plan & billing.'
      when not v_trial_open then format('Your free trial ended on %s. Choose a plan or buy quotes under Plan & billing.',
                                        to_char(b.trial_until at time zone 'Asia/Manila', 'FMMonth FMDD, YYYY'))
      else 'Your free quotes are used up. Choose a plan or buy quotes under Plan & billing.' end;
  end if;

  if v_as is not null and not p_dry_run and v_as in ('trial', 'credit', 'plan') then
    insert into quote_usage (company_id, client_id, quote_id, counted_as) values (p_company, p_client, p_quote, v_as);
    update company_billing set
      trial_used    = trial_used + (v_as = 'trial')::int,
      quote_credits = quote_credits - (v_as = 'credit')::int,
      updated_at    = now()
    where company_id = p_company
    returning * into b;
  end if;

  return jsonb_build_object(
    'allowed', v_as is not null,
    'counted_as', v_as,
    'reason', v_reason,
    'trial_left', case when v_trial_open then greatest(cfg.trial_quotes - b.trial_used, 0) else 0 end,
    'trial_until', b.trial_until,
    'credits', b.quote_credits,
    'plan', b.plan,
    'plan_until', b.plan_until);
end $$;
revoke all on function public.claim_quote(uuid, uuid, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.claim_quote(uuid, uuid, uuid, boolean, boolean) to service_role;

-- Check: all true.
select
  (select trial_days from public.billing_config) = 30 as trial_is_30_days,
  (select trial_users from public.billing_config) = 1 as trial_is_1_user,
  (select count(*) from public.company_billing where trial_until is null) = 0 as every_company_has_trial_end,
  (select count(*) from public.companies c join public.company_billing b on b.company_id = c.id
     where b.plan = 'trial' and c.max_users is distinct from 1) = 0 as trial_companies_1_user,
  (select count(*) from public.companies c join public.company_billing b on b.company_id = c.id
     where b.plan = 'enterprise' and c.max_users is not null) = 0 as enterprise_unlimited;
