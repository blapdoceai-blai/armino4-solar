-- 30 Nov 2026: a price can hold only from a minimum quantity (e.g. 1SOLARMAN's pallet prices).
-- save-design uses such a price only when the job's panel count reaches it (Billy, 2026-11-30).
-- Needs migrations 9 and 10 first.
alter table public.supplier_prices add column if not exists min_qty integer check (min_qty is null or min_qty > 0);

drop view if exists public.latest_prices;
create view public.latest_prices with (security_invoker = true) as
  select distinct on (sp.catalog_item_id, sp.supplier_id)
         sp.*, s.name as supplier_name
  from public.supplier_prices sp join public.suppliers s on s.id = sp.supplier_id
  order by sp.catalog_item_id, sp.supplier_id, sp.captured_at desc;
grant select on public.latest_prices to authenticated;

update public.supplier_prices sp set min_qty = v.min_qty
  from (values ('dah-640', 37), ('astronergy-n7-625', 36), ('astronergy-n7-630', 36)) as v(engine_key, min_qty),
       public.catalog_items c, public.suppliers s
  where c.engine_key = v.engine_key and c.company_id is null and sp.catalog_item_id = c.id
    and s.id = sp.supplier_id and s.company_id is null and s.name = '1SOLARMAN'
    and sp.company_id is null and sp.min_qty is null;
