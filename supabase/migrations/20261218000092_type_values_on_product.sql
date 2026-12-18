-- Migration 92 (2026-12-18, Billy): type the datasheet values by hand on a product that is already in the list,
-- from its card on the Equipment tab (e.g. JinKo Tiger Neo JKM565N-72HL4-(V), "Hidden: no datasheet" since
-- migration 83 but priced and used in designs and quotes).
--
--   team_product_specs(p_item)            ARMINO4 team: the product's kind, name, current specs and last reading,
--                                         hidden ones too, so the form opens with the values it already has.
--   team_type_product_specs(p_item, ...)  ARMINO4 team: saves the typed values (save_datasheet_specs: shape check,
--                                         unverified unless marked checked, never checked with a value in red).
--                                         A product hidden for having no datasheet ('retired') is shown again,
--                                         same id, engine id and prices; the source says "no datasheet file yet"
--                                         until the PDF is uploaded on the card.
-- Re-runnable. Needs migrations 50/55 (save_datasheet_specs) and 83 ('retired').

create or replace function public.team_product_specs(p_item uuid)
returns table (id uuid, type public.catalog_type, brand text, model text, status text, datasheet_path text, specs jsonb, reading jsonb, specs_review text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Only the ARMINO4 team can do this'; end if;
  return query
    select c.id, c.type, c.brand, c.model, c.status, c.datasheet_path, c.specs, c.specs_reading, c.specs_review
      from catalog_items c
     where c.id = p_item and c.company_id is null and c.type in ('panel', 'inverter', 'battery');
end $$;

create or replace function public.team_type_product_specs(p_item uuid, p_reading jsonb, p_specs jsonb, p_problems jsonb, p_checked boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare
  c catalog_items%rowtype;
  v_today text := to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD');
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Only the ARMINO4 team can do this'; end if;
  select * into c from catalog_items where id = p_item and company_id is null and type in ('panel', 'inverter', 'battery');
  if not found then raise exception 'Product not found'; end if;
  if c.status = 'rejected' then raise exception 'This product was removed. Add it again instead.'; end if;
  perform public.save_datasheet_specs(p_item, p_reading, p_specs, coalesce(p_problems, '[]'::jsonb), coalesce(p_checked, false));
  update catalog_items
     set specs_source = specs_source || case when coalesce(datasheet_path, '') = '' then '; no datasheet file yet' else '' end,
         status = case when status = 'retired' then 'approved' else status end,
         review_note = case when status = 'retired'
                            then coalesce(review_note || ' · ', '') || 'Back on ' || v_today || ': datasheet values typed in by the ARMINO4 team'
                            else review_note end,
         updated_at = now()
   where id = p_item;
  return (select status from catalog_items where id = p_item);
end $$;

revoke all on function public.team_product_specs(uuid), public.team_type_product_specs(uuid, jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.team_product_specs(uuid), public.team_type_product_specs(uuid, jsonb, jsonb, jsonb, boolean) to authenticated;

select exists (select 1 from pg_proc where proname = 'team_type_product_specs') as type_on_product_function,
       exists (select 1 from pg_proc where proname = 'team_product_specs') as load_specs_function;
