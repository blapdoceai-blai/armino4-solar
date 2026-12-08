-- 8 Dec 2026 (Billy): the free trial restarts 2 months after it ended, so a non-paying installer gets
-- a little time again (3 free quotes, 30 days). Prepaid quotes (₱250 each, ₱1,990 for 10) keep working
-- for trial companies at any time, as before.
--
--   billing_config.trial_restart_days  60. Set it to 0 to switch restarts off.
--   restart_trial_if_due(company)     internal: when the company is still on the free trial (never
--                                     bought a plan) and trial_until + trial_restart_days has passed,
--                                     trial_used goes back to 0 and trial_until to now + trial_days.
--   refresh_my_trial()                the app calls it on sign-in so the new trial shows at once.
--   claim_quote                       as migration 79, plus the restart check first, and the "trial
--                                     ended" message names the restart date.
-- Re-runnable.

alter table public.billing_config add column if not exists trial_restart_days integer not null default 60
  check (trial_restart_days >= 0);
comment on column public.billing_config.trial_restart_days is
  'A new free trial (trial_quotes, trial_days) starts this many days after the last one ended; 0 = never. Trial companies only.';

create or replace function public.trial_restarts_on(p_until timestamptz) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when p_until is null or c.trial_restart_days = 0 then null
              else p_until + make_interval(days => c.trial_restart_days) end
  from billing_config c where c.id
$$;
grant execute on function public.trial_restarts_on(timestamptz) to authenticated, service_role;

create or replace function public.restart_trial_if_due(p_company uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  update company_billing b set
      trial_used  = 0,
      trial_until = now() + make_interval(days => (select trial_days from billing_config where id)),
      updated_at  = now()
    where b.company_id = p_company and b.plan = 'trial'
      and public.trial_restarts_on(b.trial_until) <= now();
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;
revoke all on function public.restart_trial_if_due(uuid) from public, anon, authenticated;
grant execute on function public.restart_trial_if_due(uuid) to service_role;

create or replace function public.refresh_my_trial() returns boolean
language plpgsql security definer set search_path = public as $$
declare v_company uuid := public.current_company_id();
begin
  if v_company is null then return false; end if;
  return public.restart_trial_if_due(v_company);
end $$;
revoke all on function public.refresh_my_trial() from public, anon;
grant execute on function public.refresh_my_trial() to authenticated;

create or replace function public.claim_quote(p_company uuid, p_client uuid, p_quote uuid, p_draft boolean, p_dry_run boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b        company_billing;
  cfg      billing_config;
  v_as     text;
  v_reason text;
  v_trial_open boolean;
  v_plan_on    boolean;
  v_cap        integer;
  v_month_used integer;
begin
  select * into cfg from billing_config where id;
  insert into company_billing (company_id) values (p_company) on conflict do nothing;
  perform public.restart_trial_if_due(p_company);
  select * into b from company_billing where company_id = p_company for update;
  v_trial_open := b.trial_until is null or b.trial_until > now();
  v_plan_on := b.plan <> 'trial' and (b.plan_until is null and b.plan = 'enterprise' or b.plan_until > now());
  v_cap := case when v_plan_on and b.plan = 'solo' then cfg.solo_quotes_per_month end;
  v_month_used := public.plan_quotes_this_month(p_company);

  if p_draft then
    v_as := 'draft';
  elsif p_client is not null and exists (
      select 1 from quote_usage u where u.company_id = p_company and u.client_id = p_client
        and u.created_at > now() - make_interval(days => cfg.reissue_free_days)) then
    v_as := 'reissue';
  elsif v_plan_on and (v_cap is null or v_month_used < v_cap) then
    v_as := 'plan';
  elsif v_trial_open and b.trial_used < cfg.trial_quotes then
    v_as := 'trial';
  elsif b.quote_credits > 0 then
    v_as := 'credit';
  else
    v_reason := case
      when v_cap is not null then format('You have used the %s Solo quotes of this month. Buy extra quotes (₱150 each) under Plan & billing, or wait until %s.',
                                         v_cap, to_char(public.manila_month_start(true) at time zone 'Asia/Manila', 'FMMonth FMDD'))
      when b.plan <> 'trial' then 'Your plan has ended. Renew it, or buy quotes, under Plan & billing.'
      when not v_trial_open and public.trial_restarts_on(b.trial_until) is not null then
        format('Your free trial ended on %s. Buy quotes (₱250 each) or choose a plan under Plan & billing. Your free trial starts again on %s.',
               to_char(b.trial_until at time zone 'Asia/Manila', 'FMMonth FMDD, YYYY'),
               to_char(public.trial_restarts_on(b.trial_until) at time zone 'Asia/Manila', 'FMMonth FMDD, YYYY'))
      when not v_trial_open then format('Your free trial ended on %s. Choose a plan or buy quotes under Plan & billing.',
                                        to_char(b.trial_until at time zone 'Asia/Manila', 'FMMonth FMDD, YYYY'))
      when public.trial_restarts_on(b.trial_until) is not null then
        format('Your free quotes are used up. Buy quotes (₱250 each) or choose a plan under Plan & billing. Your free trial starts again on %s.',
               to_char(public.trial_restarts_on(b.trial_until) at time zone 'Asia/Manila', 'FMMonth FMDD, YYYY'))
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
    v_month_used := v_month_used + (v_as = 'plan')::int;
  end if;

  return jsonb_build_object(
    'allowed', v_as is not null,
    'counted_as', v_as,
    'reason', v_reason,
    'trial_left', case when v_trial_open then greatest(cfg.trial_quotes - b.trial_used, 0) else 0 end,
    'trial_until', b.trial_until,
    'credits', b.quote_credits,
    'plan', b.plan,
    'plan_until', b.plan_until,
    'month_cap', v_cap,
    'month_used', v_month_used);
end $$;
revoke all on function public.claim_quote(uuid, uuid, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.claim_quote(uuid, uuid, uuid, boolean, boolean) to service_role;

-- verification (all true)
select
  (select trial_restart_days from public.billing_config) = 60 as restart_after_60_days,
  exists (select 1 from pg_proc where proname = 'refresh_my_trial') as refresh_rpc,
  position('restart_trial_if_due' in pg_get_functiondef('public.claim_quote(uuid,uuid,uuid,boolean,boolean)'::regprocedure)) > 0 as claim_restarts_trial;
