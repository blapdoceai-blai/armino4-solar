-- Migration 91 (2026-12-15, Billy): type a panel's, inverter's or battery's datasheet values by hand, like typing
-- prices on the price list. For when the PDF can't be read, is a bad photo, or isn't at hand yet.
--
--   add_product_typed_specs(...)  one save: adds the product AND its typed values in the same transaction.
--     ARMINO4 team (p_as_team)    shared product, approved, for the supplier picked (or none). The team may mark the
--                                 values checked (only when no value is marked red), as on "Datasheet specs to check".
--     supplier account            product waits for the ARMINO4 team (pending), values "typed in by <supplier>; not
--                                 checked yet" (a supplier's check never counts for designs, migration 55).
--     datasheet file              optional. Without it the values stay usable but flagged, and the source says
--                                 "no datasheet file yet"; the file can be added later on the product (team: any
--                                 product, supplier: its own), as before (replace_product_datasheet).
--   Same rules as the other ways in: brand + model at least 2 letters, no duplicate model code (catalog_same_model),
--   30 products waiting per supplier, values in the engine's spec shape (spec_shape_problem via save_datasheet_specs).
-- Re-runnable.

create or replace function public.add_product_typed_specs(
  p_type public.catalog_type, p_brand text, p_model text,
  p_reading jsonb, p_specs jsonb, p_problems jsonb,
  p_datasheet_path text default null, p_supplier uuid default null, p_note text default null,
  p_as_team boolean default false, p_checked boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_team boolean := coalesce(p_as_team, false);
  v_supplier uuid;
  v_id uuid;
  v_same uuid;
  v_path text := nullif(btrim(coalesce(p_datasheet_path, '')), '');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v_team and not public.is_platform_admin() then raise exception 'Only the ARMINO4 team can add shared products here'; end if;
  if not v_team then v_supplier := public.require_supplier(); end if;
  if p_type not in ('panel', 'inverter', 'battery') then raise exception 'Only panels, inverters and batteries have datasheet values'; end if;
  if length(btrim(coalesce(p_brand, ''))) < 2 or length(btrim(coalesce(p_model, ''))) < 2 then raise exception 'Type the brand and the full model code'; end if;
  if length(p_brand) > 60 or length(p_model) > 120 then raise exception 'Brand or model is too long'; end if;
  if p_specs is null or jsonb_typeof(p_specs) <> 'object' then raise exception 'Some datasheet values are missing'; end if;
  if v_path is not null and (length(v_path) > 300 or split_part(v_path, '/', 1) <> case when v_team then 'armino4' else v_supplier::text end) then
    raise exception 'Upload the datasheet first';
  end if;
  if v_team and p_supplier is not null and not exists (select 1 from suppliers s where s.id = p_supplier and s.company_id is null) then
    raise exception 'Supplier not found';
  end if;
  if not v_team and (select count(*) from catalog_items where submitted_by_supplier = v_supplier and status = 'pending') >= 30 then
    raise exception 'You have 30 products waiting for review. Please wait for the ARMINO4 team.';
  end if;
  v_same := public.catalog_same_model(p_brand, p_model);
  if v_same is not null then
    raise exception 'Already in the list: %. %', public.catalog_duplicate_label(v_same),
      case when v_team then 'Open it under Datasheet specs to check and type the values there.' else 'Find it in your Price list and add your price there.' end;
  end if;

  if v_team then
    insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, specs_review, source_supplier)
    values (null, p_type, btrim(p_brand), btrim(p_model), '{}'::jsonb, 'Typed in by the ARMINO4 team', v_path, 'approved', 'none', p_supplier)
    returning id into v_id;
  else
    insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, submitted_by_supplier, source_supplier, review_note)
    values (null, p_type, btrim(p_brand), btrim(p_model), '{}'::jsonb, null, v_path, 'pending', v_supplier, v_supplier,
            nullif(btrim(left(coalesce(p_note, ''), 300)), ''))
    returning id into v_id;
  end if;

  -- Same save as typing the values on "Datasheet specs to check": shape check, engine id, review state, source.
  perform public.save_datasheet_specs(v_id, p_reading, p_specs, coalesce(p_problems, '[]'::jsonb), v_team and coalesce(p_checked, false));
  update catalog_items
     set specs_source = specs_source || case when v_path is null then '; no datasheet file yet' else '' end,
         review_note = case when v_team then nullif(btrim(left(coalesce(p_note, ''), 300)), '') else review_note end
   where id = v_id;
  return v_id;
end $$;

revoke all on function public.add_product_typed_specs(public.catalog_type, text, text, jsonb, jsonb, jsonb, text, uuid, text, boolean, boolean) from public, anon;
grant execute on function public.add_product_typed_specs(public.catalog_type, text, text, jsonb, jsonb, jsonb, text, uuid, text, boolean, boolean) to authenticated;

select exists (select 1 from pg_proc where proname = 'add_product_typed_specs') as typed_specs_function,
       exists (select 1 from pg_proc where proname = 'save_datasheet_specs' and prosrc like '%waiting for the ARMINO4 team%') as save_specs_ready;
