-- 3 Dec 2026, doc 07 "Quote pricing build-up": cost → overhead → margin → VAT, client price categories,
-- four payment milestones and the maintenance plan. Re-runnable; ends with an all-true check.
--
-- companies.pricing_defaults: the company's own rates, camelCase as the engine reads them
--   (parsePricingTerms): { extraBosPct, laborPerKwpPhp, peePlansPhp, lguPermitCfeiPhp, meralcoNmPhp,
--   haulingPhp, mobilizationPhp: {T1,T2,T3,T4}, firstYearMaintenancePhp, firstYearMaintenanceFree,
--   warrantyReservePct, contingencyPct, overheadPct, marginPct, vatPct, depositPhp, preInstallPct,
--   energizedNmPct, maintenanceAnnualPct, minMarginPct?, pricePerKwpMinPhp?, pricePerKwpMaxPhp?,
--   guarantee?: {enabled, days, refundPctPerDay}, updatedOn }. Empty = doc 07 placeholders.
--   Owners edit it (companies_update policy), like quote_rates.
--
-- quotes (written only by create-quote, staff-only RLS since migration 44), for the quoted option:
--   client_breakdown  { sellingPricePhp, vatPhp, categories: [{key,label,amountPhp}], included: [{label,value}] }
--   milestones        [{ no, key: signing|pre_install|energized|net_metering, label, due, basis, amountPhp }]
--   maintenance_plan  { firstYearFree, annualPct, annualFeePhp, text, guarantee: {...} | null }
-- Null on quotes made with the older markup pricing.

alter table public.companies add column if not exists pricing_defaults jsonb not null default '{}'::jsonb;
do $$ begin
  alter table public.companies add constraint companies_pricing_defaults_object check (jsonb_typeof(pricing_defaults) = 'object');
exception when duplicate_object then null; end $$;

alter table public.quotes add column if not exists client_breakdown jsonb;
alter table public.quotes add column if not exists milestones jsonb;
alter table public.quotes add column if not exists maintenance_plan jsonb;
do $$ begin
  alter table public.quotes add constraint quotes_milestones_array check (milestones is null or jsonb_typeof(milestones) = 'array');
exception when duplicate_object then null; end $$;

select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'companies' and column_name = 'pricing_defaults') as companies_pricing_defaults,
  (select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'quotes'
     and column_name in ('client_breakdown', 'milestones', 'maintenance_plan')) as quotes_pricing_columns;
