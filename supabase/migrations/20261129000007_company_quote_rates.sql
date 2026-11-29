-- 29 Nov 2026: each company's standard quote prices, prefilled on every quote and editable per quote.
-- { "labor_per_kwp_php": n, "labor_fixed_php": n, "permits_php": n, "updated_on": "YYYY-MM-DD" }
-- Labour for an option = labor_per_kwp_php × kWp + labor_fixed_php, rounded up to ₱100.
-- No PH figures are built in; every company enters its own. Owners edit them (companies_update policy).
alter table public.companies add column quote_rates jsonb not null default '{}'::jsonb;
alter table public.companies add constraint companies_quote_rates_object check (jsonb_typeof(quote_rates) = 'object');
