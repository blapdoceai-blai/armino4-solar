-- Migration 62: supplier regions (Billy 2026-12-04: "what if one of our clients is in Visayas or
-- Mindanao ... how can the system give the supplier near their area").
--
--   * Suppliers record where they deliver: island group (Luzon / Visayas / Mindanao), the regions they
--     serve (none = the whole island group), cities as text, and nationwide delivery.
--   * Installer companies set their region (Company tab); each client can set its job site region.
--     The job region is the client's, else the company's.
--   * latest_prices carries the supplier's area, so save-design and the app price a job only from
--     suppliers serving its region. Another region's price is used only when no local supplier has the
--     item, and the purchasing list says "From Luzon, add shipping".
--   * The cheaper-supplier alert (price_alerts, migration 39) only suggests suppliers serving the job.
--   * The six typed-in supplier lists (all Metro Manila as far as we know) are tagged Luzon / NCR, and
--     the existing installer company is set to NCR when it has no region yet.
--
-- 18 regions per the PSA, including the Negros Island Region (RA 12000, June 2024). Same rule as the
-- engine (packages/solar-engine/src/regions.ts).
-- Needs migrations 34 and 39. RE-RUNNABLE: pasting it twice finishes cleanly. Ends with a check (all true).

-- ---------------------------------------------------------------- 1. regions
create or replace function public.ph_region_island(p_region text) returns text
language sql immutable as $$
  select case
    when p_region in ('NCR', 'CAR', 'I', 'II', 'III', 'IV-A', 'IV-B', 'V') then 'luzon'
    when p_region in ('VI', 'NIR', 'VII', 'VIII') then 'visayas'
    when p_region in ('IX', 'X', 'XI', 'XII', 'XIII', 'BARMM') then 'mindanao'
  end
$$;
grant execute on function public.ph_region_island(text) to authenticated, service_role;

alter table public.companies add column if not exists region text;
alter table public.companies drop constraint if exists companies_region_check;
alter table public.companies add constraint companies_region_check check (region is null or public.ph_region_island(region) is not null);

alter table public.clients add column if not exists region text;
alter table public.clients drop constraint if exists clients_region_check;
alter table public.clients add constraint clients_region_check check (region is null or public.ph_region_island(region) is not null);

-- ---------------------------------------------------------------- 2. supplier delivery areas
alter table public.suppliers add column if not exists island_group text;
alter table public.suppliers add column if not exists regions_served text[] not null default '{}';
alter table public.suppliers add column if not exists cities_served text;
alter table public.suppliers add column if not exists delivers_nationwide boolean not null default false;
alter table public.suppliers drop constraint if exists suppliers_area_check;
alter table public.suppliers add constraint suppliers_area_check check (
  (island_group is null or island_group in ('luzon', 'visayas', 'mindanao'))
  and cardinality(regions_served) <= 18
  and coalesce(length(cities_served), 0) <= 300);

-- A supplier serves a job region when it delivers nationwide, lists the region, or lists none and is on
-- the same island group. No job region: every supplier counts.
create or replace function public.supplier_serves_region(p_supplier uuid, p_region text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_region is null or public.ph_region_island(p_region) is null or exists (
    select 1 from suppliers s
    where s.id = p_supplier
      and (s.delivers_nationwide
           or p_region = any (s.regions_served)
           or (cardinality(s.regions_served) = 0 and s.island_group = public.ph_region_island(p_region))))
$$;
revoke all on function public.supplier_serves_region(uuid, text) from public, anon;
grant execute on function public.supplier_serves_region(uuid, text) to authenticated, service_role;

-- An installer's own typed-in supplier starts in the company's region.
create or replace function public.suppliers_default_area() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_region text;
begin
  if new.company_id is not null and new.island_group is null and not new.delivers_nationwide then
    select region into v_region from companies where id = new.company_id;
    if v_region is not null then
      new.island_group := public.ph_region_island(v_region);
      new.regions_served := array[v_region];
    end if;
  end if;
  return new;
end $$;
revoke all on function public.suppliers_default_area() from public, anon, authenticated;
drop trigger if exists suppliers_default_area on public.suppliers;
create trigger suppliers_default_area before insert on public.suppliers
  for each row execute function public.suppliers_default_area();

-- Who sets an area: the supplier itself, the installer for its own typed-in supplier, or the ARMINO4
-- team for any supplier that does not keep its own list.
create or replace function public.set_supplier_area(p_supplier uuid, p_island text, p_regions text[], p_cities text, p_nationwide boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  s suppliers%rowtype;
  v_regions text[] := coalesce((select array_agg(distinct r order by r) from unnest(coalesce(p_regions, '{}')) r where r is not null), '{}');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into s from suppliers where id = p_supplier;
  if not found then raise exception 'Supplier not found'; end if;
  if not coalesce(s.id = public.my_supplier_id()
          or (s.company_id is not null and s.company_id = public.current_company_id() and public.can_edit())
          or (public.is_platform_admin() and s.registered_at is null), false) then
    raise exception 'You cannot change this supplier''s area';
  end if;
  if p_island is null or p_island not in ('luzon', 'visayas', 'mindanao') then raise exception 'Choose Luzon, Visayas or Mindanao'; end if;
  if exists (select 1 from unnest(v_regions) r where public.ph_region_island(r) is null) then raise exception 'Unknown region'; end if;
  update suppliers set island_group = p_island, regions_served = v_regions,
         cities_served = nullif(btrim(left(coalesce(p_cities, ''), 300)), ''), delivers_nationwide = coalesce(p_nationwide, false)
   where id = p_supplier;
end $$;
revoke all on function public.set_supplier_area(uuid, text, text[], text, boolean) from public, anon;
grant execute on function public.set_supplier_area(uuid, text, text[], text, boolean) to authenticated;

-- ---------------------------------------------------------------- 3. latest prices with the supplier's area
drop view if exists public.latest_prices;
create view public.latest_prices with (security_invoker = true) as
  select * from (
    select distinct on (sp.catalog_item_id, sp.supplier_id, sp.for_company_id)
           sp.*, s.name as supplier_name,
           s.island_group as supplier_island, s.regions_served as supplier_regions, s.delivers_nationwide as supplier_nationwide
    from public.supplier_prices sp join public.suppliers s on s.id = sp.supplier_id
    order by sp.catalog_item_id, sp.supplier_id, sp.for_company_id, sp.captured_at desc
  ) x
  where x.stock is distinct from 'out_of_stock';
grant select on public.latest_prices to authenticated;
grant select on public.latest_prices to service_role;

-- ---------------------------------------------------------------- 4. existing suppliers and company
-- The six typed-in lists Billy canvassed in Metro Manila (Nov-Dec 2026). Only rows with no area yet.
update public.suppliers set island_group = 'luzon', regions_served = array['NCR']
 where company_id is null and registered_at is null and island_group is null and not delivers_nationwide
   and name in ('1SOLARMAN', 'IAN Solar', 'One Solar (Main Quezon City)', 'Prime Tech Philippines',
                'Solar Pricelist (supplier name to confirm)', 'Sungrid Energy Corp');
-- The installer companies made before regions (Billy's, Metro Manila) start in NCR; the owner can change it.
update public.companies set region = 'NCR' where region is null and created_at < timestamptz '2026-12-04 00:00:00+08';

-- ---------------------------------------------------------------- 5. cheaper-supplier alert by region
drop function if exists public.price_alerts(uuid);
create function public.price_alerts(p_client uuid default null)
returns table (
  quote_id          uuid,
  quote_no          text,
  client_id         uuid,
  client_name       text,
  quote_status      text,
  option_label      text,
  issued_on         date,
  valid_until       date,
  quote_total_php   numeric,
  quoted_at         timestamptz,
  description       text,
  qty               numeric,
  supplier_name     text,
  quoted_price_php  numeric,
  quoted_price_date date,
  current_price_php numeric,
  current_price_date date,
  changed_at        timestamptz,
  kind              text,
  impact_php        numeric,
  min_order_qty     integer,
  other_supplier_name text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_company uuid := public.current_company_id();
  v_today   date := (now() at time zone 'Asia/Manila')::date;
  v_company_region text := (select region from companies where id = public.current_company_id());
begin
  if auth.uid() is null or v_company is null then
    raise exception 'Sign in first';
  end if;
  if not public.can_edit() then
    raise exception 'Only owners, engineers and sales see supplier price alerts';
  end if;

  return query
  with sent as (
    -- The latest sent quote per client.
    select distinct on (d.client_id)
           qu.id, qu.quote_no, qu.status::text as status, qu.issued_on, qu.valid_until, qu.total_php, qu.created_at,
           d.client_id, pr.status::text as proposal_status,
           case when pr.status in ('accepted', 'paid') and pr.accepted_design_id is not null then pr.accepted_design_id else qu.design_id end as design_id
    from quotes qu
    join designs d on d.id = qu.design_id
    left join lateral (
      select p.status, p.accepted_design_id from proposals p
      where p.quote_id = qu.id and p.status <> 'withdrawn'
      order by p.created_at desc limit 1
    ) pr on true
    where qu.company_id = v_company
      and (p_client is null or d.client_id = p_client)
      and coalesce(qu.price_snapshot ->> 'draft', 'false') <> 'true'
      and (qu.status in ('sent', 'approved') or pr.status is not null)
    order by d.client_id, qu.created_at desc
  ),
  open_quotes as (
    select s.* from sent s
    where s.status not in ('rejected', 'expired')
      and (
        (s.status = 'approved' or s.proposal_status in ('accepted', 'paid'))
          and s.created_at > now() - interval '180 days'
        or s.valid_until is null or s.valid_until >= v_today
      )
  ),
  lines as (
    select q.*, bl.catalog_item_id, bl.supplier_id, bl.description as line_desc, bl.qty as line_qty,
           bl.unit_price, bl.price_date as line_price_date, bl.section::text as line_section,
           coalesce((select c0.region from clients c0 where c0.id = q.client_id), v_company_region) as job_region
    from open_quotes q
    join boms b on b.design_id = q.design_id and b.company_id = v_company
    join bom_lines bl on bl.bom_id = b.id
    where bl.catalog_item_id is not null and bl.supplier_id is not null and bl.unit_price is not null and bl.qty > 0
  ),
  priced as (
    select l.*, cur.price_php as cur_price, cur.price_date as cur_date, cur.captured_at as cur_at,
           last_any.captured_at as last_at, last_any.n as n_rows,
           last_any.in_stock, last_any.min_order,
           alt.price_php as alt_price, alt.price_date as alt_date, alt.captured_at as alt_at, alt.supplier_name as alt_supplier
    from lines l
    -- The price now: newest row per audience (own / dealer / public), in stock, minimum order met;
    -- the company's own price first, then the cheapest.
    left join lateral (
      select x.price_php, x.price_date, x.captured_at from (
        select distinct on (sp.company_id, sp.for_company_id) sp.*
        from supplier_prices sp
        where sp.catalog_item_id = l.catalog_item_id and sp.supplier_id = l.supplier_id
          and (sp.company_id is null or sp.company_id = v_company)
          and (sp.for_company_id is null or sp.for_company_id = v_company)
        order by sp.company_id, sp.for_company_id, sp.captured_at desc
      ) x
      where x.stock is distinct from 'out_of_stock' and (x.min_qty is null or x.min_qty <= l.line_qty)
      order by (x.company_id is not null) desc, x.price_php asc
      limit 1
    ) cur on true
    -- The newest row per audience of any kind: dates an out-of-stock mark or a new minimum order.
    left join lateral (
      select max(y.captured_at) as captured_at, count(*) as n,
             coalesce(bool_or(y.stock is distinct from 'out_of_stock'), false) as in_stock,
             min(y.min_qty) filter (where y.stock is distinct from 'out_of_stock') as min_order
      from (
        select distinct on (sp.company_id, sp.for_company_id) sp.captured_at, sp.stock, sp.min_qty
        from supplier_prices sp
        where sp.catalog_item_id = l.catalog_item_id and sp.supplier_id = l.supplier_id
          and (sp.company_id is null or sp.company_id = v_company)
          and (sp.for_company_id is null or sp.for_company_id = v_company)
        order by sp.company_id, sp.for_company_id, sp.captured_at desc
      ) y
    ) last_any on true
    -- The cheapest price now from ANOTHER supplier the company can use (in stock, minimum order met).
    -- Mounting is left out: rails, clamps and feet are bought from one supplier as a set.
    left join lateral (
      select x.price_php, x.price_date, x.captured_at, s2.name as supplier_name from (
        select distinct on (sp.supplier_id, sp.company_id, sp.for_company_id) sp.*
        from supplier_prices sp
        where sp.catalog_item_id = l.catalog_item_id and sp.supplier_id <> l.supplier_id
          and (sp.company_id is null or sp.company_id = v_company)
          and (sp.for_company_id is null or sp.for_company_id = v_company)
        order by sp.supplier_id, sp.company_id, sp.for_company_id, sp.captured_at desc
      ) x
      join suppliers s2 on s2.id = x.supplier_id
      where l.line_section <> 'mounting'
        and x.stock is distinct from 'out_of_stock' and (x.min_qty is null or x.min_qty <= l.line_qty)
        and (x.valid_until is null or x.valid_until >= v_today)
        and public.supplier_visible(x.supplier_id)
        -- Migration 62: only suppliers that deliver to the job's region.
        and public.supplier_serves_region(x.supplier_id, l.job_region)
      order by x.price_php asc, x.captured_at desc
      limit 1
    ) alt on true
  ),
  base_alerts as (
    select p.*,
           case
             when p.cur_price is not null and p.cur_price <> p.unit_price and p.cur_at > p.created_at
               then case when p.cur_price > p.unit_price then 'up' else 'down' end
             when p.cur_price is null and p.n_rows = 0 then 'removed'
             when p.cur_price is null and p.last_at > p.created_at and p.in_stock then 'min_order'
             when p.cur_price is null and p.last_at > p.created_at then 'out_of_stock'
           end as alert_kind,
           case when p.cur_price is not null then p.cur_at
                when p.n_rows > 0 then p.last_at end as alert_at
    from priced p
  ),
  flagged as (
    -- The quoted supplier's own change.
    select b.id, b.client_id, b.design_id, b.quote_no, b.status, b.issued_on, b.valid_until, b.total_php, b.created_at,
           b.line_desc, b.line_qty, b.supplier_id, b.unit_price, b.line_price_date,
           case when b.alert_kind in ('up', 'down') then b.cur_price end as new_price,
           case when b.alert_kind in ('up', 'down') then b.cur_date end as new_date,
           b.alert_at, b.alert_kind,
           case when b.alert_kind in ('up', 'down') then round((b.cur_price - b.unit_price) * b.line_qty, 2) end as impact,
           case when b.alert_kind = 'min_order' then b.min_order end as min_order_qty,
           null::text as other_supplier
    from base_alerts b
    where b.alert_kind is not null
    union all
    -- Another supplier now sells it for less than the quoted supplier (its quoted price, or its price
    -- now if lower), and that price was posted after the quote. Impact = saving if bought there.
    select b.id, b.client_id, b.design_id, b.quote_no, b.status, b.issued_on, b.valid_until, b.total_php, b.created_at,
           b.line_desc, b.line_qty, b.supplier_id, b.unit_price, b.line_price_date,
           b.alt_price, b.alt_date, b.alt_at, 'cheaper_elsewhere',
           round((b.alt_price - least(b.unit_price, coalesce(b.cur_price, b.unit_price))) * b.line_qty, 2),
           null::integer, b.alt_supplier
    from base_alerts b
    where b.alt_price is not null and b.alt_at > b.created_at
      and b.alt_price < least(b.unit_price, coalesce(b.cur_price, b.unit_price))
  )
  select f.id, f.quote_no, f.client_id, c.name, f.status, dz.option_label::text, f.issued_on, f.valid_until, f.total_php, f.created_at,
         f.line_desc, f.line_qty, s.name, f.unit_price, f.line_price_date, f.new_price, f.new_date,
         f.alert_at, f.alert_kind, f.impact, f.min_order_qty, f.other_supplier
  from flagged f
  join clients c on c.id = f.client_id
  join designs dz on dz.id = f.design_id
  left join suppliers s on s.id = f.supplier_id
  left join quote_price_alerts_seen seen on seen.quote_id = f.id
  where seen.seen_at is null or (f.alert_at is not null and f.alert_at > seen.seen_at)
  order by f.created_at desc, f.id, abs(coalesce(f.impact, 0)) desc, f.line_desc;
end $$;
revoke all on function public.price_alerts(uuid) from public, anon;
grant execute on function public.price_alerts(uuid) to authenticated;

-- ---------------------------------------------------------------- verification (all true)
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'suppliers' and column_name = 'regions_served') as supplier_areas,
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'clients' and column_name = 'region') as client_region,
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'latest_prices' and column_name = 'supplier_regions') as prices_carry_area,
  (select count(*) from public.suppliers where company_id is null and registered_at is null and island_group is null) = 0 as typed_in_lists_tagged,
  public.supplier_serves_region((select id from public.suppliers where name = 'Prime Tech Philippines' and company_id is null limit 1), 'NCR')
    and not public.supplier_serves_region((select id from public.suppliers where name = 'Prime Tech Philippines' and company_id is null limit 1), 'VII') as ncr_rule_works;
