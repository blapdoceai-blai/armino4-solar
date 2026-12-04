-- Migration 59 (2026-12-04): datasheet values checked automatically (Billy). After one read, the read-datasheet
-- function runs the sanity rules (Vmp < Voc, Imp < Isc, Vmp x Imp = watts, MPPT range inside the max DC voltage,
-- battery voltage matches its class, AC current matches the kW, nothing missing, the exact model's column, the
-- right file). When all pass it calls auto_check_datasheet_specs() with the service key: the product is
-- "checked automatically" and ready for designs (a supplier's product is approved), with no button. When any
-- fails, only that product waits for the ARMINO4 team. The team can run the same check on products already read.
-- Also: one datasheet with several kinds (an inverter and its battery) adds each model as its own kind.
-- Re-runnable.

alter table public.catalog_items drop constraint if exists catalog_items_specs_checked_as_check;
alter table public.catalog_items add constraint catalog_items_specs_checked_as_check
  check (specs_checked_as is null or specs_checked_as in ('armino4', 'supplier', 'auto'));

-- True when the request comes with the service key (the read-datasheet function), not a signed-in person.
create or replace function public.request_is_service() returns boolean
language sql stable set search_path = public as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', current_setting('request.jwt.claim.role', true), '') = 'service_role'
$$;
revoke all on function public.request_is_service() from public, anon, authenticated;

-- Marks a product's specs checked automatically.
--   * service key (read-datasheet, right after its own read passed every rule): the stored read is used.
--   * the ARMINO4 team (running the check on products read earlier): the values it sends, which must pass too.
create or replace function public.auto_check_datasheet_specs(p_item uuid, p_reading jsonb default null, p_specs jsonb default null, p_problems jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c catalog_items%rowtype;
  v_service boolean := public.request_is_service();
  v_specs jsonb;
  v_problems jsonb;
  v_bad text;
  v_today text := to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD');
begin
  if not v_service and not public.is_platform_admin() then raise exception 'Only the ARMINO4 team'; end if;
  select * into c from catalog_items where id = p_item for update;
  if not found or c.company_id is not null or c.status = 'rejected' then raise exception 'Product not found'; end if;
  if c.type not in ('panel', 'inverter', 'battery') then raise exception 'Only panels, inverters and batteries'; end if;
  if v_service then
    if c.specs_review <> 'unverified' then return null; end if;
    if not exists (select 1 from datasheet_reads r where r.catalog_item_id = c.id and r.status = 'done' and r.datasheet_path = c.datasheet_path
                     and r.created_at > now() - interval '15 minutes') then
      raise exception 'No recent read of this datasheet';
    end if;
    v_specs := c.specs;
    v_problems := c.specs_problems;
  else
    if p_specs is null then raise exception 'Send the values to check'; end if;
    v_specs := p_specs;
    v_problems := coalesce(p_problems, '[]'::jsonb);
  end if;
  v_bad := public.spec_shape_problem(c.type, v_specs);
  if v_bad is not null then raise exception '%', v_bad; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(v_problems, '[]'::jsonb)) e
              where e ->> 'level' in ('missing', 'error') or coalesce((e ->> 'hold')::boolean, false)) then
    raise exception 'Some values need a person to look at them';
  end if;
  v_specs := public.catalog_spec(p_item, v_specs, true);
  update catalog_items set engine_key = v_specs ->> 'id', specs = v_specs, specs_review = 'checked',
    specs_reading = coalesce(p_reading, specs_reading), specs_problems = v_problems,
    specs_checked_by = case when v_service then null else auth.uid() end, specs_checked_at = now(), specs_checked_as = 'auto',
    specs_source = 'Read from the datasheet (' || coalesce(regexp_replace(c.datasheet_path, '^[^/]*/', ''), 'no file') || ') and checked automatically on ' || v_today,
    status = case when status = 'pending' then 'approved' else status end,
    review_note = case when status = 'pending' then coalesce(review_note || ' · ', '') || 'Approved automatically: the datasheet values passed every check (' || v_today || ')'
                       else review_note end,
    updated_at = now()
    where id = p_item;
  return v_specs;
end $$;
revoke all on function public.auto_check_datasheet_specs(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.auto_check_datasheet_specs(uuid, jsonb, jsonb, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------- one datasheet, several kinds
drop function if exists public.datasheet_intake_save(text, uuid, text, text, text, text[], text, text, integer, integer);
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

select
  exists (select 1 from pg_proc where proname = 'auto_check_datasheet_specs') as auto_check,
  exists (select 1 from pg_proc where proname = 'datasheet_intake_save' and pronargs = 11) as intake_kinds;
