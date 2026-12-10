-- 10 Dec 2026 (Billy): Equipment tab for the ARMINO4 team (platform_admins only; installers never see it).
--
-- One row per shared panel, inverter and battery, hidden ones included, so Billy can see at a glance:
--   price      the cheapest current shared price (newest row per supplier, out of stock left out, as latest_prices),
--              its supplier and date, and how many suppliers price it. Installers' own typed prices and dealer
--              prices for one installer are only counted, never shown (they belong to that installer).
--   datasheet  PDF stored (datasheet_path), specs typed from a datasheet (specs_source), or none.
--   shown      approved and priced = shown to installers; retired = hidden, no datasheet (migration 83);
--              hidden_no_price = hidden, no price (migration 84); pending = supplier product waiting for review.
--   used       designs still in use (not archived) and quotes that use it, test companies and test clients left
--              out, and when it was last quoted. Counts only: no client or company names.
-- Rejected products (removed, wrong file, split series names) are left out.
-- Re-runnable. Needs migrations 83 and 84 first.

create or replace function public.list_equipment_monitor()
returns table (id uuid, type text, brand text, model text, engine_key text, status text, hidden_no_price boolean,
               review_note text, datasheet_path text, specs_source text, specs_review text, tier1 boolean,
               created_at timestamptz,
               price_php numeric, price_date date, price_supplier text, priced_suppliers integer, other_prices integer,
               designs integer, quotes integer, last_quoted_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_platform_admin() then raise exception 'ARMINO4 team only' using errcode = '42501'; end if;
  return query
    with cur as (
      -- Newest price per product, supplier and dealer company; out of stock means not offered (as latest_prices).
      select * from (
        select distinct on (sp.catalog_item_id, sp.supplier_id, sp.for_company_id, sp.company_id)
               sp.catalog_item_id, sp.company_id, sp.for_company_id, sp.price_php, sp.price_date, sp.stock, s.name as supplier_name
          from supplier_prices sp join suppliers s on s.id = sp.supplier_id
         order by sp.catalog_item_id, sp.supplier_id, sp.for_company_id, sp.company_id, sp.captured_at desc
      ) x where x.stock is distinct from 'out_of_stock'
    ),
    real_designs as (
      select d.id, d.inverter_id, d.battery_id, d.status
        from designs d join clients cl on cl.id = d.client_id join companies co on co.id = d.company_id
       where not coalesce(cl.is_test, false) and not coalesce(co.is_test, false)
    ),
    uses as (
      select rd.id as design_id, rd.status, rd.inverter_id as item_id from real_designs rd where rd.inverter_id is not null
      union select rd.id, rd.status, rd.battery_id from real_designs rd where rd.battery_id is not null
      union select rd.id, rd.status, a.panel_id from real_designs rd join design_arrays a on a.design_id = rd.id where a.panel_id is not null
    )
    select c.id, c.type::text, c.brand, c.model, c.engine_key, c.status, c.hidden_no_price,
           c.review_note, c.datasheet_path, c.specs_source, c.specs_review, c.tier1, c.created_at,
           p.price_php, p.price_date, p.supplier_name,
           (select count(*)::int from cur where cur.catalog_item_id = c.id and cur.company_id is null and cur.for_company_id is null),
           (select count(*)::int from cur where cur.catalog_item_id = c.id and (cur.company_id is not null or cur.for_company_id is not null)),
           (select count(distinct u.design_id)::int from uses u where u.item_id = c.id and u.status <> 'archived'),
           (select count(distinct q.id)::int from uses u join quotes q on q.design_id = u.design_id where u.item_id = c.id),
           (select max(q.created_at) from uses u join quotes q on q.design_id = u.design_id where u.item_id = c.id)
      from catalog_items c
      left join lateral (
        select cur.price_php, cur.price_date, cur.supplier_name from cur
         where cur.catalog_item_id = c.id and cur.company_id is null and cur.for_company_id is null
         order by cur.price_php, cur.price_date desc limit 1
      ) p on true
     where c.company_id is null and c.type in ('panel', 'inverter', 'battery') and c.status <> 'rejected'
     order by c.type, c.brand, c.model;
end $$;
revoke all on function public.list_equipment_monitor() from public, anon;
grant execute on function public.list_equipment_monitor() to authenticated;

-- Check: the function exists (run it signed in as the team in the app; the SQL editor is not a team member).
select exists (select 1 from pg_proc where proname = 'list_equipment_monitor') as monitor_fn;
