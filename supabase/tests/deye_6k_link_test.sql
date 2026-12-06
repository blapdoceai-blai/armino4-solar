-- Migration 68: the checked SUN-6K-SG06LP1-EU-BM2 joins the built-in (priced) Deye 6 kW; the duplicate is retired.
-- A stand-in for the Dec 6 datasheet read: a separate, checked product with the sheet's values.
insert into public.catalog_items (company_id, type, brand, model, engine_key, specs, specs_source, datasheet_path, status, specs_review, specs_checked_as, specs_checked_at)
select null, 'inverter', 'Deye', 'SUN-6K-SG06LP1-EU-BM2', 'deye-sun-6k-sg06lp1-eu-bm2-x1',
  (specs - 'specsUnverified') || '{"id":"deye-sun-6k-sg06lp1-eu-bm2-x1","model":"Deye SUN-6K-SG06LP1-EU-BM2","maxInputCurrentPerMpptA":16,"maxPvKwp":7.8}'::jsonb,
  'Read automatically from the datasheet (sun-3-6k.pdf); checked automatically', 'armino4/sun-3-6k.pdf', 'approved', 'checked', 'auto', now()
from public.catalog_items where engine_key = 'deye-sun-6k-sg06lp1' and company_id is null;
insert into public.compatibility (company_id, inverter_id, battery_id, verified_by, verified_on)
select null, d.id, b.id, 'Deye PH', current_date
from public.catalog_items d, public.catalog_items b
where d.engine_key = 'deye-sun-6k-sg06lp1-eu-bm2-x1' and b.type = 'battery' and b.company_id is null limit 1;

\i :fixtures/../../migrations/20261206000068_deye_6k_link.sql
\i :fixtures/../../migrations/20261206000068_deye_6k_link.sql

do $$
declare c public.catalog_items; d public.catalog_items;
begin
  select * into c from public.catalog_items where engine_key = 'deye-sun-6k-sg06lp1' and company_id is null;
  select * into d from public.catalog_items where model = 'SUN-6K-SG06LP1-EU-BM2';
  if c.specs_review <> 'checked' or c.specs ? 'specsUnverified' then raise exception 'FAIL built-in 6 kW checked'; end if;
  raise notice 'ok   built-in Deye 6 kW takes the checked values';
  if c.model <> 'Deye SUN-6K-SG06LP1-EU-BM2 6 kW' or c.specs->>'model' <> c.model or c.specs->>'id' <> 'deye-sun-6k-sg06lp1' then raise exception 'FAIL name/id %', c.specs; end if;
  if (c.specs->>'maxInputCurrentPerMpptA')::numeric <> 16 or c.datasheet_path <> 'armino4/sun-3-6k.pdf' then raise exception 'FAIL values/datasheet'; end if;
  raise notice 'ok   same engine id, datasheet values and file';
  if not exists (select 1 from public.supplier_prices p where p.catalog_item_id = c.id and p.price_php = 45000) then raise exception 'FAIL One Solar price kept'; end if;
  raise notice 'ok   One Solar ₱45,000 still on it';
  if d.status <> 'rejected' or d.engine_key is not null then raise exception 'FAIL duplicate retired'; end if;
  if not exists (select 1 from public.compatibility where inverter_id = c.id) or exists (select 1 from public.compatibility where inverter_id = d.id) then raise exception 'FAIL pairing moved'; end if;
  raise notice 'ok   duplicate retired, battery pairing moved';
end $$;
