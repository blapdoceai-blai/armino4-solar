-- 10 Dec 2026 (Billy): "if the supplier price is old enough we will hide or better remove that supplier".
-- Billy chose HIDE (not delete) at the Company tab limit (default 60 days). Nothing is deleted:
--
--   old_price_days(company)   the company's limit: Company tab > Quote defaults (companies.quote_rates
--                             ->'old_price_days', 7-365), else 60. Same rule as the web app (old-prices.ts).
--   price_is_fresh(date, co)  price date no older than that limit, counted in Manila days. No company
--                             (suppliers, the server's own jobs) = always fresh.
--   latest_prices             an installer no longer sees a price older than its limit. The pickers,
--                             save-design (reads this view with the installer's sign-in) and client_prices()
--                             all read this view, so new designs and quotes skip old prices. The rows stay in
--                             supplier_prices: a fresh price list upload brings the supplier straight back.
--                             Saved quotes, purchasing lists and price history are not touched.
--   retired_catalog_keys()    also returns shared panels, inverters and batteries whose every price is past
--                             the caller's limit, so the pickers hide them (like migration 84 hides unpriced
--                             ones) until a newer price arrives.
-- Suppliers' own price lists (my_supplier_prices, team_supplier_prices) and the Equipment monitor read
-- supplier_prices directly and still show every price. Re-runnable. Needs migration 84 first.

create or replace function public.old_price_days(p_company uuid) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select least(365, greatest(7, round((c.quote_rates->>'old_price_days')::numeric)))::integer
       from companies c
      where c.id = p_company
        and jsonb_typeof(c.quote_rates->'old_price_days') = 'number'
        and (c.quote_rates->>'old_price_days')::numeric > 0),
    60)
$$;
comment on function public.old_price_days(uuid) is
  'Days after which a supplier price is hidden from this company (Company tab limit, default 60; migration 87).';

create or replace function public.price_is_fresh(p_price_date date, p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_company is null
      or p_price_date is null
      or p_price_date >= (now() at time zone 'Asia/Manila')::date - public.old_price_days(p_company)
$$;
-- The signed-in caller's company (the view's form; works for the server too, which has no company).
create or replace function public.price_is_fresh(p_price_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select public.price_is_fresh(p_price_date, public.current_company_id())
$$;
revoke all on function public.old_price_days(uuid), public.price_is_fresh(date, uuid), public.price_is_fresh(date) from public, anon;
grant execute on function public.old_price_days(uuid), public.price_is_fresh(date, uuid), public.price_is_fresh(date) to authenticated, service_role;

-- Same columns as migration 62; only the last line is new.
create or replace view public.latest_prices with (security_invoker = true) as
select x.* from (
  select distinct on (sp.catalog_item_id, sp.supplier_id, sp.for_company_id)
         sp.id, sp.company_id, sp.catalog_item_id, sp.supplier_id, sp.price_php, sp.price_date, sp.valid_until,
         sp.source_file, sp.captured_at, sp.description, sp.min_qty, sp.for_company_id, sp.posted_by,
         sp.entered_price, sp.vat_included, sp.stock,
         s.name as supplier_name, s.island_group as supplier_island, s.regions_served as supplier_regions,
         s.delivers_nationwide as supplier_nationwide
    from public.supplier_prices sp
    join public.suppliers s on s.id = sp.supplier_id
   order by sp.catalog_item_id, sp.supplier_id, sp.for_company_id, sp.captured_at desc
) x
where x.stock is distinct from 'out_of_stock'
  and public.price_is_fresh(x.price_date);
grant select on public.latest_prices to authenticated;
grant select on public.latest_prices to service_role;

-- Hidden in the pickers: retired (83), no price (84), and now every price too old for this company.
create or replace function public.retired_catalog_keys() returns setof text
language sql stable security definer set search_path = public as $$
  with me as (select public.current_company_id() as co)
  select c.engine_key from catalog_items c, me
   where c.company_id is null and c.engine_key is not null and public.is_staff()
     and (c.status = 'retired' or c.hidden_no_price
          or (c.type in ('panel', 'inverter', 'battery')
              and exists (select 1 from supplier_prices p where p.catalog_item_id = c.id)
              and not exists (
                select 1 from (
                  select distinct on (p.supplier_id, p.for_company_id) p.supplier_id, p.price_date, p.stock, p.company_id, p.for_company_id
                    from supplier_prices p
                   where p.catalog_item_id = c.id
                   order by p.supplier_id, p.for_company_id, p.captured_at desc
                ) n
                where n.stock is distinct from 'out_of_stock'
                  and (n.company_id is null or n.company_id = me.co)
                  and (n.for_company_id is null or n.for_company_id = me.co)
                  and public.supplier_visible(n.supplier_id)
                  and public.price_is_fresh(n.price_date, me.co))))
$$;
revoke all on function public.retired_catalog_keys() from public, anon;
grant execute on function public.retired_catalog_keys() to authenticated;

-- What this hides today at the default 60 days (shared lists): supplier, prices past 60 days, newest date.
select s.name as supplier,
       count(*) filter (where x.price_date < (now() at time zone 'Asia/Manila')::date - 60) as hidden_at_60_days,
       count(*) as prices, max(x.price_date) as newest_price_date
  from (select distinct on (sp.catalog_item_id, sp.supplier_id) sp.* from supplier_prices sp
         where sp.for_company_id is null and sp.company_id is null
         order by sp.catalog_item_id, sp.supplier_id, sp.captured_at desc) x
  join suppliers s on s.id = x.supplier_id
 where x.stock is distinct from 'out_of_stock'
 group by s.name
 order by newest_price_date;
