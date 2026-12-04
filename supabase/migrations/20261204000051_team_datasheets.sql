-- Migration 51 (2026-12-04): the ARMINO4 team (platform admins) can add a panel, inverter or battery with its
-- datasheet themselves, and upload a datasheet for a product that has none, without a supplier account.
-- Team files go in supplier-files/armino4/. Re-runnable.

-- ---------------------------------------------------------------- 1. storage: the team's own folder
drop policy if exists "team uploads datasheets" on storage.objects;
drop policy if exists "team reads datasheets" on storage.objects;
drop policy if exists "team deletes datasheets" on storage.objects;
create policy "team uploads datasheets" on storage.objects for insert to authenticated
  with check (bucket_id = 'supplier-files' and (storage.foldername(name))[1] = 'armino4' and public.is_platform_admin());
create policy "team reads datasheets" on storage.objects for select to authenticated
  using (bucket_id = 'supplier-files' and (storage.foldername(name))[1] = 'armino4' and public.is_platform_admin());
create policy "team deletes datasheets" on storage.objects for delete to authenticated
  using (bucket_id = 'supplier-files' and (storage.foldername(name))[1] = 'armino4' and public.is_platform_admin());

-- ---------------------------------------------------------------- 2. add a product with its datasheet
-- Shared (all installers), approved at once: the team is the reviewer. Specs stay empty until the datasheet
-- is read, then UNVERIFIED until checked, so designs warn on it like a supplier's product.
create or replace function public.team_add_product(p_type public.catalog_type, p_brand text, p_model text, p_datasheet_path text)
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
  if exists (select 1 from catalog_items where company_id is null and status <> 'rejected'
               and lower(brand) = lower(btrim(p_brand)) and lower(model) = lower(btrim(p_model))) then
    raise exception 'This product is already in the list. Open it below and upload the datasheet there.';
  end if;
  insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, specs_review)
  values (null, p_type, btrim(p_brand), btrim(p_model), '{}'::jsonb, 'Added by the ARMINO4 team; datasheet not read yet', p_datasheet_path, 'approved', 'none')
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- 3. new datasheet for any product (team) or own product (supplier)
create or replace function public.replace_product_datasheet(p_item uuid, p_datasheet_path text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_folder text := split_part(coalesce(p_datasheet_path, ''), '/', 1);
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.can_review_specs(p_item) then raise exception 'Product not found'; end if;
  -- Files live in the supplier's own folder (migration 34) or the team's armino4/ folder (above).
  if p_datasheet_path is null
     or not ((v_folder = 'armino4' and public.is_platform_admin())
             or v_folder is not distinct from (select submitted_by_supplier::text from catalog_items where id = p_item)) then
    raise exception 'Upload the datasheet first';
  end if;
  update catalog_items set datasheet_path = p_datasheet_path, updated_at = now() where id = p_item;
end $$;

revoke all on function public.team_add_product(public.catalog_type, text, text, text), public.replace_product_datasheet(uuid, text) from public, anon;
grant execute on function public.team_add_product(public.catalog_type, text, text, text), public.replace_product_datasheet(uuid, text) to authenticated;

select
  exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'team uploads datasheets') as team_upload_policy,
  exists (select 1 from pg_proc where proname = 'team_add_product') as team_add_product;
