-- 8 Dec 2026: a quote counts when the purchasing list is opened, not only when the final quote PDF is made
-- (Billy: free-trial users took the full equipment list and prices from the app and typed their own quote).
--
-- Free and unlimited: bill scan, sizing (kWp, battery kWh), safety checks and a rough price range.
-- Counted as 1 quote: opening the itemised purchasing list (items, quantities, prices) for a client
-- (open_price_list). It uses the same allowance as an issued quote (claim_quote: plan, free trial,
-- prepaid quote) and writes the same quote_usage row, so:
--   * opening it again for that client within billing_config.reissue_free_days (90) is free;
--   * issuing the quote to that client afterwards is a free re-issue, never a second count.
-- Companies on an active Solo / Team / Enterprise plan see everything as before (unlimited quotes).
--
-- Enforced in the database, not only on screen:
--   * supplier_prices: the shared and dealer supplier prices are readable only with an active plan; a
--     company always reads the prices it typed in itself. Without a plan the browser gets a client's
--     prices only from client_prices(), and only once that client's list is open.
--   * boms, bom_lines, quotes: readable once the client's list was opened (any time; an issued quote
--     never disappears), or with an active plan.
--   * create-quote refuses any quote (DRAFT included) for a client whose list is not open; save-design
--     prices a design only for an open client.
--
-- Rough price range (free): billing_config.rough_* rates, set by the ARMINO4 team (one UPDATE).
-- Defaults checked against the doc 04 reference job (Rev B turnkey ₱1,540,053 for 17.22 kWp + 32 kWh
-- falls inside); not supplier prices, not a quote.
--
-- RE-RUNNABLE: pasting this file twice finishes cleanly. Ends with a verification select (all true).

-- ---------------------------------------------------------------- 1. rough price range rates
alter table public.billing_config add column if not exists rough_php_per_kwp_low  numeric(12,2) not null default 50000 check (rough_php_per_kwp_low >= 0);
alter table public.billing_config add column if not exists rough_php_per_kwp_high numeric(12,2) not null default 70000 check (rough_php_per_kwp_high >= 0);
alter table public.billing_config add column if not exists rough_php_per_battery_kwh_low  numeric(12,2) not null default 9000 check (rough_php_per_battery_kwh_low >= 0);
alter table public.billing_config add column if not exists rough_php_per_battery_kwh_high numeric(12,2) not null default 14000 check (rough_php_per_battery_kwh_high >= 0);
comment on column public.billing_config.rough_php_per_kwp_low is 'Rough price range shown before the purchasing list is opened: installed price per kWp of panels (low end).';

-- ---------------------------------------------------------------- 2. helpers
-- A paid plan is running (same rule as claim_quote's 'plan').
create or replace function public.has_active_plan(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select b.plan <> 'trial' and (b.plan_until is null and b.plan = 'enterprise' or b.plan_until > now())
                     from company_billing b where b.company_id = p_company), false)
$$;

-- Live prices for this client: an active plan, or the list was opened (or a quote issued) within the re-issue window.
create or replace function public.price_list_live(p_company uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_active_plan(p_company)
      or exists (select 1 from quote_usage u
                  where u.company_id = p_company and u.client_id = p_client
                    and u.created_at > now() - make_interval(days => (select reissue_free_days from billing_config where id)))
$$;

-- Saved purchasing lists and quotes of this client stay readable once its list was ever opened.
create or replace function public.price_list_ever_open(p_company uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_active_plan(p_company)
      or exists (select 1 from quote_usage u where u.company_id = p_company and u.client_id = p_client)
$$;

create or replace function public.design_price_open(p_design uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.price_list_ever_open(d.company_id, d.client_id) from designs d where d.id = p_design), false)
$$;

create or replace function public.bom_price_open(p_bom uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.design_price_open(b.design_id) from boms b where b.id = p_bom), false)
$$;

revoke all on function public.has_active_plan(uuid), public.price_list_live(uuid, uuid), public.price_list_ever_open(uuid, uuid),
  public.design_price_open(uuid), public.bom_price_open(uuid) from public, anon;
grant execute on function public.has_active_plan(uuid), public.price_list_live(uuid, uuid), public.price_list_ever_open(uuid, uuid),
  public.design_price_open(uuid), public.bom_price_open(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- 3. status and opening (browser)
-- { open, plan_active, would_count_as, reason, trial_left, credits, ... } for a client of the caller's company.
create or replace function public.price_list_status(p_client uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_company uuid := public.current_company_id();
  r jsonb;
begin
  if auth.uid() is null or v_company is null then raise exception 'Sign in first'; end if;
  if not public.can_edit() then raise exception 'Only owners, engineers and sales open purchasing lists'; end if;
  if not exists (select 1 from clients c where c.id = p_client and c.company_id = v_company) then raise exception 'Client not found'; end if;
  if public.price_list_live(v_company, p_client) then
    return jsonb_build_object('open', true, 'plan_active', public.has_active_plan(v_company));
  end if;
  -- What opening would use (dry run: nothing is counted).
  r := public.claim_quote(v_company, p_client, null, false, true);
  return r || jsonb_build_object('open', false, 'plan_active', false, 'would_count_as', r->>'counted_as');
end $$;

-- Opens the itemised purchasing list for this client: counts 1 quote (trial, prepaid) unless it is already
-- open or a plan is running. Safe to call twice: the second call finds the first one's quote_usage row.
create or replace function public.open_price_list(p_client uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_company uuid := public.current_company_id();
  r jsonb;
begin
  if auth.uid() is null or v_company is null then raise exception 'Sign in first'; end if;
  if not public.can_edit() then raise exception 'Only owners, engineers and sales open purchasing lists'; end if;
  if not exists (select 1 from clients c where c.id = p_client and c.company_id = v_company) then raise exception 'Client not found'; end if;
  if public.has_active_plan(v_company) then
    return jsonb_build_object('open', true, 'plan_active', true, 'counted_as', 'plan');
  end if;
  -- claim_quote locks the company's billing row, so two clicks at once count once (the second is a re-issue).
  r := public.claim_quote(v_company, p_client, null, false, false);
  return r || jsonb_build_object('open', (r->>'allowed')::boolean, 'plan_active', false);
end $$;

-- This client's supplier prices (same rows and columns as latest_prices would give with a plan), only while
-- its list is open. The browser and save-design use it for companies without a plan.
create or replace function public.client_prices(p_client uuid)
returns table (catalog_item_id uuid, price_php numeric, price_date date, valid_until date, supplier_name text, company_id uuid,
               description text, min_qty integer, supplier_island text, supplier_regions text[], supplier_nationwide boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_company uuid := public.current_company_id();
begin
  if auth.uid() is null or v_company is null then raise exception 'Sign in first'; end if;
  if not public.can_edit() then raise exception 'Only owners, engineers and sales see supplier prices'; end if;
  if not exists (select 1 from clients c where c.id = p_client and c.company_id = v_company) then raise exception 'Client not found'; end if;
  if not public.price_list_live(v_company, p_client) then
    raise exception 'Open the purchasing list for this client first (it uses 1 quote).';
  end if;
  return query
  select lp.catalog_item_id, lp.price_php, lp.price_date, lp.valid_until, lp.supplier_name, lp.company_id,
         lp.description, lp.min_qty::integer, lp.supplier_island, lp.supplier_regions, lp.supplier_nationwide
  from latest_prices lp
  where (lp.company_id is null or lp.company_id = v_company)
    and (lp.for_company_id is null or lp.for_company_id = v_company)
    and public.supplier_visible(lp.supplier_id);
end $$;

revoke all on function public.price_list_status(uuid), public.open_price_list(uuid), public.client_prices(uuid) from public, anon;
grant execute on function public.price_list_status(uuid), public.open_price_list(uuid), public.client_prices(uuid) to authenticated;

-- ---------------------------------------------------------------- 4. row-level security
-- Supplier prices: as migration 44, and the shared / dealer rows only with an active plan.
drop policy if exists supplier_prices_select on public.supplier_prices;
create policy supplier_prices_select on public.supplier_prices for select to authenticated
  using (
    (public.can_edit()
      and (company_id is null or company_id = public.current_company_id())
      and (for_company_id is null or for_company_id = public.current_company_id())
      and public.supplier_visible(supplier_id)
      and (company_id = public.current_company_id() or public.has_active_plan(public.current_company_id())))
    or supplier_id = public.my_supplier_id());

-- Purchasing lists and quotes: as migration 44, and only for a client whose list was opened.
drop policy if exists boms_editor_select on public.boms;
create policy boms_editor_select on public.boms for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit() and public.design_price_open(design_id));
drop policy if exists bom_lines_editor_select on public.bom_lines;
create policy bom_lines_editor_select on public.bom_lines for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit() and public.bom_price_open(bom_id));
drop policy if exists quotes_editor_select on public.quotes;
create policy quotes_editor_select on public.quotes for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit() and public.design_price_open(design_id));

-- ---------------------------------------------------------------- 5. verification (all true)
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'billing_config' and column_name like 'rough_php_%') = 4 as rough_rates_added,
  (select qual like '%has_active_plan%' from pg_policies where schemaname = 'public' and policyname = 'supplier_prices_select') as shared_prices_need_plan,
  (select count(*) from pg_policies where schemaname = 'public' and policyname in ('boms_editor_select', 'bom_lines_editor_select', 'quotes_editor_select')
     and qual like '%price_open%') = 3 as lists_need_open,
  exists (select 1 from pg_proc where proname = 'open_price_list') as open_price_list_ready,
  exists (select 1 from pg_proc where proname = 'client_prices') as client_prices_ready;
