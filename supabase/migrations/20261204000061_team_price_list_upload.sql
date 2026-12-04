-- Migration 61 (2026-12-04): the ARMINO4 team uploads a price list for a typed-in supplier (Billy: "where is the
-- part to upload new price list pdf file" — his six suppliers are typed-in lists with no supplier account).
-- Same read, match and review as a supplier's own upload (migration 60). The file goes to
-- supplier-files/armino4/<supplier_id>/price-lists/..., and the prices are saved as that supplier's shared prices.
-- Only for shared typed-in suppliers (no account): every installer sees these prices, so only the ARMINO4 team
-- (platform admins) may change them. A registered supplier keeps its own list.
-- Re-runnable.

-- A shared supplier with no account (typed in from its price list).
create or replace function public.is_typed_in_supplier(p_supplier uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from suppliers s
                  where s.id = p_supplier and s.company_id is null and s.registered_at is null
                    and not exists (select 1 from supplier_members m where m.supplier_id = s.id))
$$;

-- Who may send this file and the daily cap; called before reading. Suppliers: their own folder. The ARMINO4
-- team: armino4/<typed-in supplier id>/...
create or replace function public.price_list_read_check(p_path text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v_supplier uuid := public.my_supplier_id();
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v_supplier is not null then
    if split_part(coalesce(p_path, ''), '/', 1) is distinct from v_supplier::text then raise exception 'Upload the price list first'; end if;
  else
    if not public.is_platform_admin() then raise exception 'Only suppliers and the ARMINO4 team upload price lists'; end if;
    if split_part(coalesce(p_path, ''), '/', 1) <> 'armino4' or split_part(p_path, '/', 2) !~ '^[0-9a-f-]{36}$' then
      raise exception 'Upload the price list first';
    end if;
    v_supplier := split_part(p_path, '/', 2)::uuid;
    if not public.is_typed_in_supplier(v_supplier) then raise exception 'This supplier keeps its own price list in the app'; end if;
  end if;
  if (select count(*) from price_list_reads r where r.supplier_id = v_supplier and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'You uploaded 20 price lists today. Please try again tomorrow.';
  end if;
  return v_supplier;
end $$;

-- The product list to price: the team sees the approved products.
create or replace function public.supplier_catalog()
returns table (id uuid, type public.catalog_type, brand text, model text, status text, review_note text, has_specs boolean, datasheet_path text)
language sql stable security definer set search_path = public as $$
  select c.id, c.type, c.brand, c.model, c.status, c.review_note, c.specs <> '{}'::jsonb, c.datasheet_path
  from catalog_items c
  where (public.my_supplier_id() is not null or public.is_platform_admin()) and c.company_id is null
    and (c.status = 'approved' or c.submitted_by_supplier = public.my_supplier_id())
  order by c.type, c.brand, c.model
$$;

-- A typed-in supplier's current shared prices (same shape as my_supplier_prices).
create or replace function public.team_supplier_prices(p_supplier uuid)
returns table (catalog_item_id uuid, for_company_id uuid, price_php numeric, entered_price numeric, vat_included boolean, min_qty integer,
               stock text, price_date date, valid_until date, description text, captured_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Only the ARMINO4 team'; end if;
  return query
  select distinct on (sp.catalog_item_id)
         sp.catalog_item_id, sp.for_company_id, sp.price_php, sp.entered_price, sp.vat_included, sp.min_qty, sp.stock,
         sp.price_date, sp.valid_until, sp.description, sp.captured_at
  from supplier_prices sp
  where sp.supplier_id = p_supplier and sp.company_id is null and sp.for_company_id is null
  order by sp.catalog_item_id, sp.captured_at desc;
end $$;

-- Saves one price from the uploaded list as the typed-in supplier's shared price (VAT-inclusive for quotes,
-- like save_my_price). The newest row wins in latest_prices; older rows stay as history for price alerts.
create or replace function public.team_save_supplier_price(p_supplier uuid, p_item uuid, p_price numeric, p_vat_included boolean,
  p_min_qty integer default null, p_stock text default 'in_stock', p_price_date date default null, p_valid_until date default null,
  p_description text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_date date := coalesce(p_price_date, (now() at time zone 'Asia/Manila')::date);
  v_php numeric(12,2);
  v_desc text := nullif(btrim(left(coalesce(p_description, ''), 200)), '');
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Only the ARMINO4 team updates shared price lists'; end if;
  if not public.is_typed_in_supplier(p_supplier) then raise exception 'This supplier keeps its own price list in the app'; end if;
  if p_price is null or p_price <= 0 or p_price > 10000000 then raise exception 'Enter a price above zero'; end if;
  if p_vat_included is null then raise exception 'Say whether the price includes VAT'; end if;
  if p_min_qty is not null and p_min_qty < 1 then raise exception 'Minimum order must be 1 or more'; end if;
  if p_stock is not null and p_stock not in ('in_stock', 'low', 'out_of_stock', 'on_order') then raise exception 'Unknown stock status'; end if;
  if v_date > v_today + 1 then raise exception 'The price date cannot be in the future'; end if;
  if p_valid_until is not null and p_valid_until < v_date then raise exception 'Valid-until must be on or after the price date'; end if;
  if not exists (select 1 from catalog_items c where c.id = p_item and c.company_id is null and c.status = 'approved') then
    raise exception 'Product not found';
  end if;
  select name into v_name from suppliers where id = p_supplier;
  v_php := round(case when p_vat_included then p_price else p_price * 1.12 end, 2);
  if not p_vat_included then
    v_desc := coalesce(v_desc, (select model from catalog_items where id = p_item)) || ' (₱' || trim(to_char(p_price, 'FM999,999,990.00')) || ' + 12% VAT)';
  end if;
  insert into supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, valid_until, source_file, description,
                               min_qty, for_company_id, posted_by, entered_price, vat_included, stock)
  values (null, p_item, p_supplier, v_php, v_date, p_valid_until,
          v_name || ' price list ' || to_char(v_date, 'YYYY-MM-DD') || ' (uploaded by the ARMINO4 team ' || to_char(v_today, 'YYYY-MM-DD') || ')',
          v_desc, p_min_qty, null, auth.uid(), p_price, p_vat_included, coalesce(p_stock, 'in_stock'));
  update suppliers set prices_updated_at = now() where id = p_supplier;
end $$;

revoke all on function public.is_typed_in_supplier(uuid), public.price_list_read_check(text), public.supplier_catalog(),
  public.team_supplier_prices(uuid),
  public.team_save_supplier_price(uuid, uuid, numeric, boolean, integer, text, date, date, text) from public, anon;
grant execute on function public.is_typed_in_supplier(uuid), public.price_list_read_check(text), public.supplier_catalog(),
  public.team_supplier_prices(uuid),
  public.team_save_supplier_price(uuid, uuid, numeric, boolean, integer, text, date, date, text) to authenticated;

select
  exists (select 1 from pg_proc where proname = 'team_save_supplier_price') as team_save_supplier_price,
  exists (select 1 from pg_proc where proname = 'team_supplier_prices') as team_supplier_prices,
  (select count(*) from suppliers s where public.is_typed_in_supplier(s.id)) as typed_in_suppliers;
