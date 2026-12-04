-- Migration 56 (2026-12-04): duplicate alert. Before a supplier or the ARMINO4 team adds a panel, inverter or
-- battery, the app looks for the same product already in the list:
--   * same model code: brand, spacing, punctuation, case, "(specs unverified)" and a trailing "10 kW" ignored
--     (catalog_model_key, migration 54). Adding it is refused: a supplier adds its price to the existing one.
--   * same datasheet file: the storage eTag (MD5 of the file) and size match a file a product already uses.
--     Only a warning: one series sheet legitimately covers several models.
-- Re-runnable.

create or replace function public.catalog_brand_key(p_brand text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(lower(coalesce(p_brand, '')), '[^a-z0-9]', '', 'g')
$$;

-- The shared product with this brand and model code, if any (pending ones included, rejected ones not).
create or replace function public.catalog_same_model(p_brand text, p_model text, p_except uuid default null)
returns uuid language sql stable security definer set search_path = public as $$
  select c.id from catalog_items c
   where c.company_id is null and c.status <> 'rejected' and c.id is distinct from p_except
     and public.catalog_brand_key(c.brand) = public.catalog_brand_key(p_brand)
     and length(public.catalog_model_key(p_brand, p_model)) >= 3
     and public.catalog_model_key(c.brand, c.model) = public.catalog_model_key(p_brand, p_model)
   order by (c.status = 'approved') desc, (c.specs_review = 'checked') desc, c.created_at
   limit 1
$$;
revoke all on function public.catalog_brand_key(text), public.catalog_same_model(text, text, uuid) from public, anon, authenticated;

create or replace function public.catalog_display_name(p_brand text, p_model text) returns text
language sql immutable set search_path = public as $$
  select case when position(lower(p_brand) in lower(public.catalog_clean_model(p_model))) = 1 then public.catalog_clean_model(p_model)
              else p_brand || ' ' || public.catalog_clean_model(p_model) end
$$;

-- What the add forms show before adding: products with the same model code, and products that already use
-- the same datasheet file (when the file is uploaded). Only for the team and suppliers; a file is compared only
-- when it sits in the caller's own folder.
create or replace function public.find_duplicate_products(p_brand text, p_model text, p_datasheet_path text default null)
returns table (id uuid, type public.catalog_type, name text, status text, specs_review text, match text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_team boolean := public.is_platform_admin();
  v_folder text := case when public.is_platform_admin() then 'armino4' else public.my_supplier_id()::text end;
  v_same uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not v_team and public.my_supplier_id() is null then raise exception 'Only suppliers and the ARMINO4 team'; end if;
  v_same := public.catalog_same_model(p_brand, p_model);
  return query
    select c.id, c.type, public.catalog_display_name(c.brand, c.model), c.status, c.specs_review, 'model'::text
      from catalog_items c where c.id = v_same;
  if p_datasheet_path is not null and split_part(p_datasheet_path, '/', 1) = v_folder then
    return query
      select c.id, c.type, public.catalog_display_name(c.brand, c.model), c.status, c.specs_review, 'file'::text
        from storage.objects n
        join storage.objects o on o.bucket_id = 'supplier-files' and o.name <> n.name
             and o.metadata ->> 'eTag' = n.metadata ->> 'eTag' and o.metadata ->> 'size' = n.metadata ->> 'size'
        join catalog_items c on c.datasheet_path = o.name
       where n.bucket_id = 'supplier-files' and n.name = p_datasheet_path and coalesce(n.metadata ->> 'eTag', '') <> ''
         and c.company_id is null and c.status <> 'rejected' and c.id is distinct from v_same
       order by c.created_at
       limit 12;
  end if;
end $$;
revoke all on function public.find_duplicate_products(text, text, text) from public, anon;
grant execute on function public.find_duplicate_products(text, text, text) to authenticated;

-- ---------------------------------------------------------------- the add functions refuse the same model
create or replace function public.team_add_product(p_type public.catalog_type, p_brand text, p_model text, p_datasheet_path text, p_supplier uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_same uuid;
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
  v_same := public.catalog_same_model(p_brand, p_model);
  if v_same is not null then
    raise exception 'Already in the list as %. Open it below to upload the datasheet there.',
      (select public.catalog_display_name(c.brand, c.model) from catalog_items c where c.id = v_same);
  end if;
  insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, specs_review, source_supplier)
  values (null, p_type, btrim(p_brand), btrim(p_model), '{}'::jsonb, 'Added by the ARMINO4 team; datasheet not read yet', p_datasheet_path, 'approved', 'none', p_supplier)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.submit_supplier_product(p_type public.catalog_type, p_brand text, p_model text, p_datasheet_path text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_supplier uuid := public.require_supplier();
  v_id uuid;
  v_same uuid;
begin
  if length(btrim(coalesce(p_brand, ''))) < 2 or length(btrim(coalesce(p_model, ''))) < 2 then raise exception 'Type the brand and model'; end if;
  if length(p_brand) > 60 or length(p_model) > 120 then raise exception 'Brand or model is too long'; end if;
  if p_type in ('panel', 'inverter', 'battery') and p_datasheet_path is null then
    raise exception 'Panels, inverters and batteries need the datasheet: the safety checks run on its values';
  end if;
  if p_datasheet_path is not null and split_part(p_datasheet_path, '/', 1) <> v_supplier::text then raise exception 'Upload the datasheet first'; end if;
  if (select count(*) from catalog_items where submitted_by_supplier = v_supplier and status = 'pending') >= 30 then
    raise exception 'You have 30 products waiting for review. Please wait for the ARMINO4 team.';
  end if;
  v_same := public.catalog_same_model(p_brand, p_model);
  if v_same is not null then
    raise exception 'Already in the list as %. Find it in your Price list and add your price there.',
      (select public.catalog_display_name(c.brand, c.model) from catalog_items c where c.id = v_same);
  end if;
  insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, submitted_by_supplier, review_note)
  values (null, p_type, btrim(p_brand), btrim(p_model), '{}'::jsonb, null, p_datasheet_path, 'pending', v_supplier, nullif(btrim(left(coalesce(p_note, ''), 300)), ''))
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.team_add_product(public.catalog_type, text, text, text, uuid), public.submit_supplier_product(public.catalog_type, text, text, text, text) from public, anon;
grant execute on function public.team_add_product(public.catalog_type, text, text, text, uuid), public.submit_supplier_product(public.catalog_type, text, text, text, text) to authenticated;

select
  exists (select 1 from pg_proc where proname = 'find_duplicate_products') as find_duplicate_products,
  public.catalog_same_model('Deye', 'SUN-10K-SG06LP1-EU-CM3') is not null as deye_10k_found;
