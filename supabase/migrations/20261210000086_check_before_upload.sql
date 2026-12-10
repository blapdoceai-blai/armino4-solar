-- 10 Dec 2026 (Billy): "Is it already listed?" before anyone uploads a datasheet. A supplier or the ARMINO4 team
-- types a brand and/or model ("Deye 12K SG06", "Jinko 590", "SUN-12K-SG06LP1") and the app answers yes or no
-- before the upload opens:
--
--   check_listed_equipment(p_tokens)   shared panels, inverters and batteries (rejected left out) whose brand +
--                                      model, as letters and digits only, holds every word typed. The web app
--                                      makes the words (listed-check.ts: lower case, units and filler words like
--                                      "solar" or "panel" dropped, "12kW" -> "12k", "590W" -> "590"). Same model
--                                      code (catalog_model_key, migration 54) first, shown products next.
--                                      Per product: datasheet yes/no, hidden (retired = no datasheet, migration 83;
--                                      hidden_no_price, migration 84; pending), whether any supplier prices it, and
--                                      a price: the ARMINO4 team sees the cheapest current shared price and its
--                                      supplier (as the equipment monitor, migration 85); a supplier sees only its
--                                      own current price, never anyone else's.
--   datasheet_intake_save              as migration 59, plus: when a SUPPLIER's datasheet holds a model that is
--                                      listed but hidden for having no datasheet (retired), the file is linked to
--                                      it, so the upload brings it back (trigger catalog_items_revive, migration 83).
--                                      Its values are not re-read by the supplier; the team can read them.
-- Re-runnable. Needs migrations 83 to 85 first.

create or replace function public.check_listed_equipment(p_tokens text[])
returns table (id uuid, type text, name text, status text, hidden_no_price boolean, has_datasheet boolean,
               specs_review text, priced boolean, price_php numeric, price_date date, price_supplier text, exact boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_team boolean := public.is_platform_admin();
  v_supplier uuid := public.my_supplier_id();
  v_tokens text[];
  v_key text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not v_team and v_supplier is null then raise exception 'Only suppliers and the ARMINO4 team'; end if;
  select coalesce(array_agg(distinct t), '{}') into v_tokens
    from (select regexp_replace(lower(x), '[^a-z0-9]', '', 'g') as t from unnest(coalesce(p_tokens, '{}')) x) s
   where length(t) >= 2 or t ~ '^[0-9]+$';
  if cardinality(v_tokens) = 0 then return; end if;
  if cardinality(v_tokens) > 8 then raise exception 'Type fewer words: brand and model are enough'; end if;
  v_key := array_to_string(p_tokens, '');
  return query
    with cur as (
      select * from (
        select distinct on (sp.catalog_item_id, sp.supplier_id, sp.for_company_id, sp.company_id)
               sp.catalog_item_id, sp.supplier_id, sp.company_id, sp.for_company_id, sp.price_php, sp.price_date, sp.stock,
               s.name as supplier_name
          from supplier_prices sp join suppliers s on s.id = sp.supplier_id
         order by sp.catalog_item_id, sp.supplier_id, sp.for_company_id, sp.company_id, sp.captured_at desc
      ) x where x.stock is distinct from 'out_of_stock'
    ),
    hits as (
      select c.*,
             public.catalog_model_key(c.brand, c.model) = public.catalog_model_key(c.brand, v_key)
               or public.catalog_brand_key(c.brand) || public.catalog_model_key(c.brand, c.model) = regexp_replace(lower(v_key), '[^a-z0-9]', '', 'g')
               as is_exact
        from catalog_items c
       where c.company_id is null and c.type in ('panel', 'inverter', 'battery') and c.status <> 'rejected'
         and not exists (
           select 1 from unnest(v_tokens) t
            where position(t in public.catalog_brand_key(c.brand) || '|' || regexp_replace(lower(c.model), '[^a-z0-9]', '', 'g')) = 0)
    )
    select h.id, h.type::text, public.catalog_display_name(h.brand, h.model), h.status, h.hidden_no_price,
           coalesce(h.datasheet_path, '') <> '', h.specs_review,
           exists (select 1 from cur where cur.catalog_item_id = h.id and cur.company_id is null and cur.for_company_id is null),
           p.price_php, p.price_date, p.supplier_name, h.is_exact
      from hits h
      left join lateral (
        select cur.price_php, cur.price_date, case when v_team then cur.supplier_name end as supplier_name from cur
         where cur.catalog_item_id = h.id and cur.company_id is null and cur.for_company_id is null
           and (v_team or cur.supplier_id = v_supplier)
         order by cur.price_php, cur.price_date desc limit 1
      ) p on true
     order by h.is_exact desc, (h.status = 'approved' and not h.hidden_no_price) desc,
              length(h.brand || h.model), h.brand, h.model
     limit 25;
end $$;
revoke all on function public.check_listed_equipment(text[]) from public, anon;
grant execute on function public.check_listed_equipment(text[]) to authenticated;

create or replace function public.datasheet_intake_save(p_path text, p_supplier uuid, p_status text, p_type text, p_brand text,
  p_models text[], p_reason text, p_note text, p_input_tokens integer, p_output_tokens integer, p_types text[])
returns table (intake_id uuid, id uuid, model text, action text)
language plpgsql security definer set search_path = public as $$
declare
  v_team boolean := public.is_platform_admin();
  v_supplier uuid := public.datasheet_intake_check(p_path, p_supplier);
  v_intake uuid;
  v_type public.catalog_type;
  v_brand text := btrim(regexp_replace(coalesce(p_brand, ''), '\s+', ' ', 'g'));
  v_today text := to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD');
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 300)), '');
  m text;
  i integer := 0;
  v_t text;
  v_keys text[] := '{}';
  v_key text;
  v_same uuid;
  e catalog_items%rowtype;
  v_id uuid;
  v_rows jsonb := '[]'::jsonb;
begin
  if p_status not in ('added', 'held', 'failed') then raise exception 'Unknown status'; end if;
  insert into datasheet_intakes (datasheet_path, supplier_id, status, sheet_product, brand, models, reason, note, input_tokens, output_tokens)
  values (p_path, v_supplier, p_status, left(p_type, 20), left(v_brand, 60), to_jsonb(coalesce(p_models, '{}')), left(p_reason, 500), v_note,
          p_input_tokens, p_output_tokens)
  returning datasheet_intakes.id into v_intake;
  if p_status <> 'added' then return; end if;

  if p_type not in ('panel', 'inverter', 'battery') then raise exception 'Only panels, inverters and batteries'; end if;
  if p_types is not null and cardinality(p_types) <> cardinality(p_models) then raise exception 'One kind per model'; end if;
  if length(v_brand) < 2 or length(v_brand) > 60 then raise exception 'The brand is not clear'; end if;
  if cardinality(coalesce(p_models, '{}')) between 1 and 12 is not true then raise exception 'Between 1 and 12 models per datasheet'; end if;
  if not v_team and (select count(*) from catalog_items c where c.submitted_by_supplier = v_supplier and c.status = 'pending') + cardinality(p_models) > 30 then
    raise exception 'You have too many products waiting for review. Please wait for the ARMINO4 team.';
  end if;

  foreach m in array p_models loop
    i := i + 1;
    -- Each model's own kind (an inverter and its battery on one sheet); the sheet's kind when not given.
    v_t := coalesce(p_types[i], p_type);
    if v_t not in ('panel', 'inverter', 'battery') then continue; end if;
    v_type := v_t::public.catalog_type;
    m := btrim(regexp_replace(coalesce(m, ''), '\s+', ' ', 'g'));
    v_key := public.catalog_model_key(v_brand, m);
    if length(m) not between 3 and 120 or length(v_key) < 3 or v_key = any (v_keys) then continue; end if;
    v_keys := v_keys || v_key;
    v_same := public.catalog_same_model(v_brand, m);
    select * into e from catalog_items c where c.id = v_same and c.status <> 'rejected';
    if found then
      if not public.can_review_specs(e.id) then
        -- Listed but hidden for having no datasheet (migration 83): this file brings it back.
        if e.status = 'retired' and coalesce(e.datasheet_path, '') = '' then
          update catalog_items c set datasheet_path = p_path, updated_at = now() where c.id = e.id;
        end if;
        intake_id := v_intake; id := e.id; model := e.model; action := 'other';
      else
        if e.datasheet_path is null then
          update catalog_items c set datasheet_path = p_path, updated_at = now() where c.id = e.id;
        end if;
        intake_id := v_intake; id := e.id; model := e.model; action := case when e.specs_review = 'checked' then 'kept' else 'read' end;
      end if;
    else
      insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, specs_review,
                                 submitted_by_supplier, source_supplier, review_note)
      values (null, v_type, v_brand, m, '{}'::jsonb, 'Added from its datasheet on ' || v_today || '; not read yet', p_path,
              case when v_team then 'approved' else 'pending' end, 'none',
              case when v_team then null else v_supplier end, case when v_team then v_supplier else null end,
              case when v_team then null else v_note end)
      returning catalog_items.id into v_id;
      intake_id := v_intake; id := v_id; model := m; action := 'created';
    end if;
    v_rows := v_rows || jsonb_build_object('id', id, 'model', model, 'action', action);
    return next;
  end loop;
  update datasheet_intakes i set result = v_rows where i.id = v_intake;
end $$;

revoke all on function public.datasheet_intake_save(text, uuid, text, text, text, text[], text, text, integer, integer, text[]) from public, anon;
grant execute on function public.datasheet_intake_save(text, uuid, text, text, text, text[], text, text, integer, integer, text[]) to authenticated;

-- Check: both functions exist.
select exists (select 1 from pg_proc where proname = 'check_listed_equipment') as check_fn,
       exists (select 1 from pg_proc where proname = 'datasheet_intake_save' and pronargs = 11) as intake_fn;
