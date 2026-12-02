-- 2 Dec 2026: supplier price alerts. When a supplier changes a price after a quote went out, the
-- quote is flagged: which line, old and new price, the supplier, when it changed, and what it does
-- to the installer's cost. Built from data the app already keeps, so nothing new is written when a
-- quote is made and no edge function changes:
--   * the quote's purchasing list = bom_lines of the quoted design (quoted designs are archived, not
--     replaced, when the client is saved again, so their lines keep the prices the quote used);
--     when the client signed another option online, that option's lines;
--   * the price now = the newest price from the same supplier for the same item that this company
--     can use (its own price first, then its dealer price or the public price, cheapest), skipping
--     out-of-stock prices and minimum orders above the quoted quantity.
--
-- Which quotes: the latest quote sent to each client (status sent or approved, or made into a
-- proposal link), not a DRAFT PDF, not rejected or expired, still inside its valid-until date
-- (an approved or signed quote stays watched for 180 days, until the materials are bought).
--
-- Alert kinds: up / down (price changed after the quote was made), out_of_stock (the supplier
-- marked it out of stock after the quote), min_order (now sold only from a minimum order above the
-- quoted quantity), removed (the supplier no longer lists it).
-- "Mark as seen" hides the current alerts of a quote; a later change shows again.
--
-- Owners, engineers and sales see alerts (crew and portal clients don't see costs).
--
-- RE-RUNNABLE: pasting this file twice finishes cleanly. Ends with a verification select.

-- ---------------------------------------------------------------- 1. seen marks
create table if not exists public.quote_price_alerts_seen (
  quote_id   uuid primary key references public.quotes (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  seen_at    timestamptz not null default now(),
  seen_by    uuid references auth.users (id) on delete set null
);
create index if not exists quote_price_alerts_seen_company_idx on public.quote_price_alerts_seen (company_id);
alter table public.quote_price_alerts_seen enable row level security;
drop policy if exists quote_price_alerts_seen_select on public.quote_price_alerts_seen;
create policy quote_price_alerts_seen_select on public.quote_price_alerts_seen for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
-- Written only through mark_price_alerts_seen() below.
revoke insert, update, delete on public.quote_price_alerts_seen from authenticated, anon;
grant select on public.quote_price_alerts_seen to authenticated;

-- Speeds up "newest price of this item from this supplier".
create index if not exists supplier_prices_item_supplier_idx on public.supplier_prices (catalog_item_id, supplier_id, captured_at desc);

-- ---------------------------------------------------------------- 2. alerts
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
  min_order_qty     integer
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
           bl.unit_price, bl.price_date as line_price_date
    from open_quotes q
    join boms b on b.design_id = q.design_id and b.company_id = v_company
    join bom_lines bl on bl.bom_id = b.id
    where bl.catalog_item_id is not null and bl.supplier_id is not null and bl.unit_price is not null and bl.qty > 0
  ),
  priced as (
    select l.*, cur.price_php as cur_price, cur.price_date as cur_date, cur.captured_at as cur_at,
           last_any.captured_at as last_at, last_any.n as n_rows,
           last_any.in_stock, last_any.min_order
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
  ),
  flagged as (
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
  )
  select f.id, f.quote_no, f.client_id, c.name, f.status, dz.option_label::text, f.issued_on, f.valid_until, f.total_php, f.created_at,
         f.line_desc, f.line_qty, s.name, f.unit_price, f.line_price_date,
         case when f.alert_kind in ('up', 'down') then f.cur_price end,
         case when f.alert_kind in ('up', 'down') then f.cur_date end,
         f.alert_at, f.alert_kind,
         case when f.alert_kind in ('up', 'down') then round((f.cur_price - f.unit_price) * f.line_qty, 2) end,
         case when f.alert_kind = 'min_order' then f.min_order end
  from flagged f
  join clients c on c.id = f.client_id
  join designs dz on dz.id = f.design_id
  left join suppliers s on s.id = f.supplier_id
  left join quote_price_alerts_seen seen on seen.quote_id = f.id
  where f.alert_kind is not null
    and (seen.seen_at is null or (f.alert_at is not null and f.alert_at > seen.seen_at))
  order by f.created_at desc, f.id, abs(coalesce((f.cur_price - f.unit_price) * f.line_qty, 0)) desc, f.line_desc;
end $$;
revoke all on function public.price_alerts(uuid) from public, anon;
grant execute on function public.price_alerts(uuid) to authenticated;

-- ---------------------------------------------------------------- 3. mark as seen
create or replace function public.mark_price_alerts_seen(p_quote uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_company uuid := public.current_company_id();
begin
  if auth.uid() is null or v_company is null or not public.can_edit() then
    raise exception 'Only owners, engineers and sales can clear price alerts';
  end if;
  if not exists (select 1 from quotes where id = p_quote and company_id = v_company) then
    raise exception 'Quote not found';
  end if;
  insert into quote_price_alerts_seen (quote_id, company_id, seen_at, seen_by)
  values (p_quote, v_company, now(), auth.uid())
  on conflict (quote_id) do update set seen_at = excluded.seen_at, seen_by = excluded.seen_by;
end $$;
revoke all on function public.mark_price_alerts_seen(uuid) from public, anon;
grant execute on function public.mark_price_alerts_seen(uuid) to authenticated;

-- ---------------------------------------------------------------- verification (all true)
select
  to_regclass('public.quote_price_alerts_seen') is not null as seen_table,
  (select relrowsecurity from pg_class where oid = 'public.quote_price_alerts_seen'::regclass) as seen_rls,
  to_regprocedure('public.price_alerts(uuid)') is not null as alerts_function,
  to_regprocedure('public.mark_price_alerts_seen(uuid)') is not null as seen_function;
