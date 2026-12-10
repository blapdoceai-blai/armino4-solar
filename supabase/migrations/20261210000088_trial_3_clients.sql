-- 10 Dec 2026 (Billy): the free trial is 3 clients, and 1 DRAFT quote PDF a day.
-- "3 quotes equal to 3 clients. 1 draft quote per day only. Not unlimited."
-- Paid plans (Solo, Team, Enterprise) and lapsed paid plans are unchanged: only companies on the free trial.
--
--   3 clients   A free-trial company can add as many clients as it has free quotes (billing_config.trial_quotes, 3)
--               in the current trial, plus one per prepaid ₱250 quote (unused credits, and credits already spent
--               on a client in this trial). The 4th client is refused with an upgrade message (Solo, Team, or
--               buy a quote). Deleting a client does not give the slot back: company_billing.trial_clients_added
--               counts every client added in this trial. A trial restart (migration 81) sets it back to 0.
--               Clients a company already has are kept, even if more than 3. Only inserts made by signed-in
--               app users are counted (not SQL run by the ARMINO4 team in the dashboard).
--   1 draft/day DRAFT quote PDFs (create-quote, p_draft) used to be free and unlimited. On the free trial with no
--               prepaid quotes left they are now 1 per company per Manila day (billing_config.trial_drafts_per_day).
--               Final quotes, re-issues to the same client and prepaid companies are unchanged.
--   my_trial_clients()  the app reads it on the Clients tab: { limit, added, room } or null when not on the trial.
--
-- RE-RUNNABLE. Paste in the Supabase SQL editor after migration 87. Ends with a verification select (all true).

alter table public.billing_config add column if not exists trial_drafts_per_day integer not null default 1
  check (trial_drafts_per_day >= 0);
comment on column public.billing_config.trial_drafts_per_day is
  'DRAFT quote PDFs a free-trial company (no prepaid quotes left) can make per Manila day. Paid plans: unlimited.';

alter table public.company_billing add column if not exists trial_clients_added integer not null default 0
  check (trial_clients_added >= 0);
alter table public.company_billing add column if not exists trial_draft_day date;
alter table public.company_billing add column if not exists trial_drafts_used integer not null default 0
  check (trial_drafts_used >= 0);
comment on column public.company_billing.trial_clients_added is 'Clients added during the current free trial (migration 88); deletes do not lower it.';
comment on column public.company_billing.trial_draft_day is 'Manila date of the last counted trial DRAFT quote (migration 88).';

-- Clients already added in the current trial count (only set once: when the column is still 0).
update public.company_billing b set trial_clients_added = (
    select count(*) from public.clients c
     where c.company_id = b.company_id
       and (b.trial_until is null
            or c.created_at >= b.trial_until - make_interval(days => (select trial_days from public.billing_config where id))))
  where b.plan = 'trial' and b.trial_clients_added = 0;

create or replace function public.manila_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Manila')::date $$;
grant execute on function public.manila_today() to authenticated, service_role;

-- Room for new clients on the free trial; null = no limit (any paid plan, running or lapsed).
create or replace function public.trial_client_room(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b   company_billing;
  cfg billing_config;
  v_spent integer;
  v_limit integer;
begin
  select * into cfg from billing_config where id;
  select * into b from company_billing where company_id = p_company;
  if found and b.plan <> 'trial' then return null; end if;
  if not found then
    return jsonb_build_object('limit', cfg.trial_quotes, 'added', 0, 'room', cfg.trial_quotes, 'credits', 0);
  end if;
  -- Prepaid quotes already used during this trial each paid for a client.
  select count(*) into v_spent from quote_usage u
   where u.company_id = p_company and u.counted_as = 'credit'
     and (b.trial_until is null or u.created_at >= b.trial_until - make_interval(days => cfg.trial_days));
  v_limit := cfg.trial_quotes + v_spent + b.quote_credits;
  return jsonb_build_object('limit', v_limit, 'added', b.trial_clients_added,
                            'room', greatest(v_limit - b.trial_clients_added, 0), 'credits', b.quote_credits,
                            'trial_quotes', cfg.trial_quotes);
end $$;
revoke all on function public.trial_client_room(uuid) from public, anon, authenticated;
grant execute on function public.trial_client_room(uuid) to service_role;

create or replace function public.my_trial_clients() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_company uuid := public.current_company_id();
begin
  if v_company is null then return null; end if;
  return public.trial_client_room(v_company);
end $$;
revoke all on function public.my_trial_clients() from public, anon;
grant execute on function public.my_trial_clients() to authenticated;

create or replace function public.trial_client_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_n integer;
begin
  -- SQL run by the ARMINO4 team (no signed-in user) is not limited.
  if auth.uid() is null then return new; end if;
  insert into company_billing (company_id) values (new.company_id) on conflict do nothing;
  perform public.restart_trial_if_due(new.company_id);
  perform 1 from company_billing where company_id = new.company_id for update;  -- two adds at once count twice
  r := public.trial_client_room(new.company_id);
  if r is null then return new; end if;
  if (r->>'room')::int <= 0 then
    v_n := (r->>'trial_quotes')::int;
    raise exception using errcode = 'P0001',
      message = format('Your free trial includes %s clients, and you have added them. To add another client, choose Solo (₱1,990 a month) or Team (₱4,990 a month), or buy a quote (₱250), under Plan & billing.', v_n),
      hint = 'trial_client_limit';
  end if;
  update company_billing set trial_clients_added = trial_clients_added + 1, updated_at = now()
   where company_id = new.company_id;
  return new;
end $$;
revoke all on function public.trial_client_limit() from public, anon, authenticated;

drop trigger if exists clients_trial_limit on public.clients;
create trigger clients_trial_limit before insert on public.clients
  for each row execute function public.trial_client_limit();

-- A new free trial (migration 81) also gives 3 new clients and a fresh draft count.
create or replace function public.restart_trial_if_due(p_company uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  update company_billing b set
      trial_used          = 0,
      trial_clients_added = 0,
      trial_drafts_used   = 0,
      trial_draft_day     = null,
      trial_until = now() + make_interval(days => (select trial_days from billing_config where id)),
      updated_at  = now()
    where b.company_id = p_company and b.plan = 'trial'
      and public.trial_restarts_on(b.trial_until) <= now();
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;
revoke all on function public.restart_trial_if_due(uuid) from public, anon, authenticated;
grant execute on function public.restart_trial_if_due(uuid) to service_role;

-- claim_quote: as migration 81, plus the trial's draft limit.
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
  v_draft_cap  boolean;
  v_drafts_today integer;
begin
  select * into cfg from billing_config where id;
  insert into company_billing (company_id) values (p_company) on conflict do nothing;
  perform public.restart_trial_if_due(p_company);
  select * into b from company_billing where company_id = p_company for update;
  v_trial_open := b.trial_until is null or b.trial_until > now();
  v_plan_on := b.plan <> 'trial' and (b.plan_until is null and b.plan = 'enterprise' or b.plan_until > now());
  v_cap := case when v_plan_on and b.plan = 'solo' then cfg.solo_quotes_per_month end;
  v_month_used := public.plan_quotes_this_month(p_company);
  -- Free trial with no prepaid quotes: DRAFT PDFs are limited per Manila day (migration 88).
  v_draft_cap := b.plan = 'trial' and b.quote_credits <= 0;
  v_drafts_today := case when b.trial_draft_day = public.manila_today() then b.trial_drafts_used else 0 end;

  if p_draft and v_draft_cap and v_drafts_today >= cfg.trial_drafts_per_day then
    v_reason := format('The free trial allows %s draft quote%s a day, and today''s is used. Try again tomorrow, or choose Solo or Team, or buy a quote (₱250), under Plan & billing.',
                       cfg.trial_drafts_per_day, case when cfg.trial_drafts_per_day = 1 then '' else 's' end);
  elsif p_draft then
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

  if v_as = 'draft' and v_draft_cap and not p_dry_run then
    update company_billing set
      trial_draft_day   = public.manila_today(),
      trial_drafts_used = v_drafts_today + 1,
      updated_at        = now()
    where company_id = p_company
    returning * into b;
    v_drafts_today := v_drafts_today + 1;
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
    'month_used', v_month_used,
    'drafts_left_today', case when v_draft_cap then greatest(cfg.trial_drafts_per_day - v_drafts_today, 0) end);
end $$;
revoke all on function public.claim_quote(uuid, uuid, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.claim_quote(uuid, uuid, uuid, boolean, boolean) to service_role;

-- verification (all true)
select
  (select trial_drafts_per_day from public.billing_config) = 1 as one_draft_a_day,
  exists (select 1 from pg_trigger where tgname = 'clients_trial_limit') as client_limit_trigger,
  exists (select 1 from pg_proc where proname = 'my_trial_clients') as my_trial_clients_rpc,
  position('trial_drafts_per_day' in pg_get_functiondef('public.claim_quote(uuid,uuid,uuid,boolean,boolean)'::regprocedure)) > 0 as claim_limits_drafts,
  position('trial_clients_added' in pg_get_functiondef('public.restart_trial_if_due(uuid)'::regprocedure)) > 0 as restart_resets_clients;
