-- 2 Dec 2026: cheaper supplier alert. Adds to the supplier price alerts (migration 38): a sent
-- quote is also flagged when ANOTHER supplier now sells a quoted item for less than the supplier the
-- quote used (kind cheaper_elsewhere), with that supplier's name, its price and the saving if bought
-- there. Only prices posted after the quote count, from suppliers the company can see (its own,
-- linked or listed), in stock, still valid, minimum order met, the company's dealer prices included.
-- Mounting is left out: rails, clamps and feet are bought from one supplier as a set.
--
-- Needs migration 38 first. Replaces price_alerts() (one new column, other_supplier_name).
-- RE-RUNNABLE: pasting this file twice finishes cleanly. Ends with a verification select.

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
           bl.unit_price, bl.price_date as line_price_date, bl.section::text as line_section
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
  to_regclass('public.quote_price_alerts_seen') is not null as migration38_present,
  exists (select 1 from pg_proc p, unnest(p.proargnames) a where p.proname = 'price_alerts' and a = 'other_supplier_name') as cheaper_supplier_alerts;
