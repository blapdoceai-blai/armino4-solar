-- 8 Dec 2026 (Billy): each installer can set its own rough price-range rates (migration 77's range shown before
-- a client's purchasing list is opened). billing_config.rough_* stay the default for every company; a company's
-- owner can replace them in Company settings, and "Reset to default" clears them (null).
--
-- companies.rough_rates: null = use the default, else
--   {"per_kwp_low": 50000, "per_kwp_high": 70000, "per_battery_kwh_low": 9000, "per_battery_kwh_high": 14000}
-- Pesos, installed. Only the owner can change it: the existing companies_update policy (owner only) covers it.
-- The range is always labelled an estimate and never uses supplier prices, so it reveals nothing paid.
--
-- RE-RUNNABLE. Ends with a verification select (all true).

alter table public.companies add column if not exists rough_rates jsonb;
comment on column public.companies.rough_rates is
  'Own rough price-range rates (pesos): per_kwp_low/high, per_battery_kwh_low/high. Null = billing_config.rough_* defaults.';

create or replace function public.rough_rates_valid(r jsonb) returns boolean
language sql immutable as $$
  select case
    when r is null then true
    when jsonb_typeof(r) <> 'object' then false
    when not coalesce((select bool_and(coalesce(jsonb_typeof(r -> k) = 'number', false))
                         from unnest(array['per_kwp_low', 'per_kwp_high', 'per_battery_kwh_low', 'per_battery_kwh_high']) k), false) then false
    else (r ->> 'per_kwp_low')::numeric >= 0 and (r ->> 'per_battery_kwh_low')::numeric >= 0
     and (r ->> 'per_kwp_high')::numeric between 1 and 10000000 and (r ->> 'per_battery_kwh_high')::numeric <= 10000000
     and (r ->> 'per_kwp_low')::numeric <= (r ->> 'per_kwp_high')::numeric
     and (r ->> 'per_battery_kwh_low')::numeric <= (r ->> 'per_battery_kwh_high')::numeric
  end
$$;

alter table public.companies drop constraint if exists companies_rough_rates_check;
alter table public.companies add constraint companies_rough_rates_check check (public.rough_rates_valid(rough_rates));

-- Check: all true.
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'companies' and column_name = 'rough_rates') as rough_rates_column,
  public.rough_rates_valid('{"per_kwp_low": 50000, "per_kwp_high": 70000, "per_battery_kwh_low": 9000, "per_battery_kwh_high": 14000}') as good_rates_accepted,
  not public.rough_rates_valid('{"per_kwp_low": 80000, "per_kwp_high": 70000, "per_battery_kwh_low": 9000, "per_battery_kwh_high": 14000}') as low_above_high_refused,
  exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'companies_update' and qual like '%owner%') as owner_only_edit;
