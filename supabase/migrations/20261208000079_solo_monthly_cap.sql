-- 8 Dec 2026 (Billy): Solo gets a fair-use cap of 30 quotes a month; extra quotes ₱150 each.
--
--   billing_config.solo_quotes_per_month   30. Counted per calendar month, Manila time (the 1st, 12:00 AM),
--                                          for monthly and yearly Solo alike. Change it with one UPDATE.
--   billing_products.for_plan              a product sold only while that plan is running.
--   'quote_extra_solo'                     1 extra quote, ₱150, Solo only.
--
-- claim_quote (as migration 67, plus the cap): re-issue (same client within 90 days, free, never counted)
-- -> Solo under its 30 this month, or Team / Enterprise (no cap) -> free trial -> prepaid quote (an extra
-- ₱150 quote or any pack) -> refused. A Solo company at 30 gets the cap message with the reset date.
-- Unchanged: trial (3 quotes, 30 days), pay per quote (₱250, ₱1,990 for 10), Team.
--
-- RE-RUNNABLE. Ends with a verification select (all true).

-- ---------------------------------------------------------------- 1. settings and the ₱150 extra quote
alter table public.billing_config add column if not exists solo_quotes_per_month integer not null default 30 check (solo_quotes_per_month >= 1);
comment on column public.billing_config.solo_quotes_per_month is 'Solo fair-use cap: quotes per calendar month (Manila). Past it, a quote uses a prepaid quote.';

alter table public.billing_products add column if not exists for_plan text check (for_plan in ('solo', 'team', 'enterprise'));
comment on column public.billing_products.for_plan is 'Sold only while the company has this plan running (e.g. the ₱150 Solo extra quote).';

insert into public.billing_products (code, name, kind, plan, quotes, months, price_php, active, sort_order, note, for_plan) values
  ('quote_extra_solo', '1 extra quote (Solo)', 'quotes', null, 1, null, 150, true, 35, 'For Solo after the 30 quotes of the month', 'solo')
on conflict (code) do nothing;

update public.billing_products set note = '1 user, 30 quotes a month; extra quotes ₱150 each', updated_at = now()
 where code = 'solo_month' and note is distinct from '1 user, 30 quotes a month; extra quotes ₱150 each';
update public.billing_products set note = '1 user, 30 quotes a month; extra quotes ₱150 each; 12 months for the price of 10', updated_at = now()
 where code = 'solo_year' and note is distinct from '1 user, 30 quotes a month; extra quotes ₱150 each; 12 months for the price of 10';

-- ---------------------------------------------------------------- 2. helpers
-- Start of this calendar month in Manila, and of the next (when the cap resets).
create or replace function public.manila_month_start(p_next boolean default false) returns timestamptz
language sql stable as $$
  select (date_trunc('month', now() at time zone 'Asia/Manila') + case when p_next then interval '1 month' else interval '0' end)
         at time zone 'Asia/Manila'
$$;
grant execute on function public.manila_month_start(boolean) to authenticated, service_role;

-- Plan quotes this company used this month.
create or replace function public.plan_quotes_this_month(p_company uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from quote_usage u
   where u.company_id = p_company and u.counted_as = 'plan' and u.created_at >= public.manila_month_start()
$$;
revoke all on function public.plan_quotes_this_month(uuid) from public, anon;
grant execute on function public.plan_quotes_this_month(uuid) to authenticated, service_role;

-- A product with for_plan is paid for only while that plan runs (both PayMongo and GCash / bank).
create or replace function public.billing_payments_for_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_for text := (select for_plan from billing_products where code = new.product_code);
begin
  if v_for is not null and not exists (
      select 1 from company_billing b where b.company_id = new.company_id and b.plan = v_for
        and (b.plan_until > now() or (b.plan = 'enterprise' and b.plan_until is null))) then
    raise exception 'The extra quote at ₱150 is for companies on the % plan. Choose a plan or a quote pack instead.', initcap(v_for);
  end if;
  return new;
end $$;
drop trigger if exists billing_payments_for_plan on public.billing_payments;
create trigger billing_payments_for_plan before insert on public.billing_payments
  for each row execute function public.billing_payments_for_plan();
revoke all on function public.billing_payments_for_plan() from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. quote allowance with the Solo cap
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

-- ---------------------------------------------------------------- 4. verification (all true)
select
  (select solo_quotes_per_month from public.billing_config) = 30 as solo_cap_30,
  exists (select 1 from public.billing_products where code = 'quote_extra_solo' and price_php = 150 and for_plan = 'solo' and active) as extra_quote_150,
  (select count(*) from public.billing_products where plan = 'solo' and note like '%30 quotes a month%') = 2 as solo_texts_updated,
  exists (select 1 from pg_trigger where tgname = 'billing_payments_for_plan') as extra_quote_solo_only,
  public.manila_month_start() <= now() and public.manila_month_start(true) > now() as month_window_ok;
