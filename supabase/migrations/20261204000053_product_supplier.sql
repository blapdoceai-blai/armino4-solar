-- Migration 53 (2026-12-04): which supplier a product comes from. The ARMINO4 team picks it when adding a
-- product with its datasheet (or later on the review screen), and the review list shows it. Products a
-- supplier submitted keep that supplier; others fall back to the suppliers that have a price for them.
-- Re-runnable.

alter table public.catalog_items add column if not exists source_supplier uuid references public.suppliers(id) on delete set null;
create index if not exists catalog_items_source_supplier_idx on public.catalog_items (source_supplier);

-- ---------------------------------------------------------------- add with a supplier
drop function if exists public.team_add_product(public.catalog_type, text, text, text);
create or replace function public.team_add_product(p_type public.catalog_type, p_brand text, p_model text, p_datasheet_path text, p_supplier uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.is_platform_admin() then raise exception 'Only the ARMINO4 team can add products here'; end if;
  if p_type not in ('panel', 'inverter', 'battery') then raise exception 'Only panels, inverters and batteries'; end if;
  if length(btrim(coalesce(p_brand, ''))) < 2 or length(btrim(coalesce(p_model, ''))) < 2 then raise exception 'Type the brand and model'; end if;
  if length(p_brand) > 60 or length(p_model) > 120 then raise exception 'Brand or model is too long'; end if;
  if p_datasheet_path is null or split_part(p_datasheet_path, '/', 1) <> 'armino4' then raise exception 'Upload the datasheet first'; end if;
  if p_supplier is not null and not exists (select 1 from suppliers s where s.id = p_supplier and s.company_id is null) then
    raise exception 'Supplier not found';
  end if;
  if exists (select 1 from catalog_items where company_id is null and status <> 'rejected'
               and lower(brand) = lower(btrim(p_brand)) and lower(model) = lower(btrim(p_model))) then
    raise exception 'This product is already in the list. Open it below and upload the datasheet there.';
  end if;
  insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, specs_review, source_supplier)
  values (null, p_type, btrim(p_brand), btrim(p_model), '{}'::jsonb, 'Added by the ARMINO4 team; datasheet not read yet', p_datasheet_path, 'approved', 'none', p_supplier)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- set or change it later
create or replace function public.team_set_product_supplier(p_item uuid, p_supplier uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.is_platform_admin() then raise exception 'Only the ARMINO4 team can change this'; end if;
  if not exists (select 1 from catalog_items c where c.id = p_item and c.company_id is null) then raise exception 'Product not found'; end if;
  if p_supplier is not null and not exists (select 1 from suppliers s where s.id = p_supplier and s.company_id is null) then
    raise exception 'Supplier not found';
  end if;
  update catalog_items set source_supplier = p_supplier, updated_at = now() where id = p_item;
end $$;

-- ---------------------------------------------------------------- review list shows the supplier
drop function if exists public.datasheet_review_queue();
create function public.datasheet_review_queue()
returns table (id uuid, type public.catalog_type, brand text, model text, status text, supplier_name text, source_supplier uuid, datasheet_path text,
               specs_review text, specs jsonb, specs_reading jsonb, specs_problems jsonb, specs_source text, specs_checked_as text, specs_checked_at timestamptz,
               last_read_at timestamptz, last_read_status text, last_read_error text, last_extraction jsonb)
language sql stable security definer set search_path = public as $$
  select c.id, c.type, c.brand, c.model, c.status,
         coalesce(s.name, ss.name,
                  (select string_agg(distinct x.name, ', ') from supplier_prices p join suppliers x on x.id = p.supplier_id
                    where p.catalog_item_id = c.id and x.company_id is null)),
         c.source_supplier, c.datasheet_path, c.specs_review, c.specs, c.specs_reading, c.specs_problems,
         c.specs_source, c.specs_checked_as, c.specs_checked_at, r.created_at, r.status, r.error, r.extraction
  from catalog_items c
  left join suppliers s on s.id = c.submitted_by_supplier
  left join suppliers ss on ss.id = c.source_supplier
  left join lateral (select * from datasheet_reads x where x.catalog_item_id = c.id order by x.created_at desc limit 1) r on true
  where c.company_id is null and c.type in ('panel', 'inverter', 'battery') and c.status <> 'rejected'
    and ((public.is_platform_admin() and (c.specs_review <> 'checked' or c.submitted_by_supplier is not null))
         or (c.submitted_by_supplier is not null and c.submitted_by_supplier = public.my_supplier_id()))
  order by (c.specs_review = 'checked'), c.created_at desc
$$;

revoke all on function public.team_add_product(public.catalog_type, text, text, text, uuid), public.team_set_product_supplier(uuid, uuid),
  public.datasheet_review_queue() from public, anon;
grant execute on function public.team_add_product(public.catalog_type, text, text, text, uuid), public.team_set_product_supplier(uuid, uuid),
  public.datasheet_review_queue() to authenticated;

select exists (select 1 from information_schema.columns where table_name = 'catalog_items' and column_name = 'source_supplier') as supplier_column,
       exists (select 1 from pg_proc where proname = 'team_set_product_supplier') as set_supplier_function;
