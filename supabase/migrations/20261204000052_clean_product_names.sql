-- Migration 52 (2026-12-04): some hand-typed catalog models carry "(specs unverified)" in the model text
-- (Deye SG06 6 kW, SG02 8 kW). Strip it when the datasheet reader names the model to look for, and when
-- specs are saved, so a checked product doesn't keep the tag and an unchecked one doesn't get it twice.
-- Re-runnable.

create or replace function public.catalog_clean_model(p_model text) returns text
language sql immutable set search_path = public as $$
  select btrim(regexp_replace(coalesce(p_model, ''), '\s*\(specs unverified\)\s*$', '', 'i'))
$$;

create or replace function public.datasheet_read_target(p_item uuid)
returns table (type public.catalog_type, brand text, model text, datasheet_path text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.can_review_specs(p_item) then raise exception 'Product not found'; end if;
  if (select c.datasheet_path from catalog_items c where c.id = p_item) is null then raise exception 'Upload the datasheet first'; end if;
  if (select count(*) from datasheet_reads r where r.catalog_item_id = p_item and r.created_at > now() - interval '1 day') >= 10 then
    raise exception 'This datasheet was read 10 times today. Type the values in, or try again tomorrow.';
  end if;
  return query select c.type, c.brand, public.catalog_clean_model(c.model), c.datasheet_path from catalog_items c where c.id = p_item;
end $$;

create or replace function public.catalog_spec(p_item uuid, p_specs jsonb, p_checked boolean) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c catalog_items%rowtype;
  v_key text;
  v_model text;
  v_known boolean;
  v jsonb;
begin
  select * into c from catalog_items where id = p_item;
  v_key := coalesce(c.engine_key, public.catalog_engine_key(p_item));
  v_model := public.catalog_clean_model(c.model);
  if position(lower(c.brand) in lower(v_model)) <> 1 then v_model := c.brand || ' ' || v_model; end if;
  -- Known brand: another approved, checked product of the same brand and type.
  v_known := exists (select 1 from catalog_items k where k.id <> c.id and k.company_id is null and k.status = 'approved' and k.type = c.type
                       and k.specs_review = 'checked' and lower(k.brand) = lower(c.brand)
                       and case c.type when 'panel' then coalesce((k.specs ->> 'tier1')::boolean, false)
                                       when 'inverter' then coalesce((k.specs ->> 'tier1OrKnownBrand')::boolean, false)
                                       else coalesce((k.specs ->> 'knownBrand')::boolean, false) end);
  v := (p_specs - 'id' - 'brand' - 'model' - 'specsUnverified' - 'tier1' - 'tier1OrKnownBrand' - 'knownBrand' - 'compatibleBatteryIds')
       || jsonb_build_object('id', v_key, 'brand', c.brand, 'model', v_model || case when p_checked then '' else ' (specs unverified)' end);
  if not p_checked then v := v || jsonb_build_object('specsUnverified', true); end if;
  v := v || case c.type
    when 'panel' then jsonb_build_object('tier1', c.tier1 or v_known)
    when 'inverter' then jsonb_build_object('tier1OrKnownBrand', v_known, 'compatibleBatteryIds', '[]'::jsonb)
    else jsonb_build_object('knownBrand', v_known) end;
  return v;
end $$;

revoke all on function public.catalog_spec(uuid, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.datasheet_read_target(uuid) from public, anon;
grant execute on function public.datasheet_read_target(uuid) to authenticated;
grant execute on function public.catalog_clean_model(text) to authenticated;

select public.catalog_clean_model('Deye SUN-8K-SG02LP1-EU-AM2 8 kW (specs unverified)') = 'Deye SUN-8K-SG02LP1-EU-AM2 8 kW' as names_cleaned;
