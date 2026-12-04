-- Migration 58 (2026-12-04): add products from the datasheet alone. The ARMINO4 team (with a supplier box) or a
-- supplier uploads only the PDF; read-datasheet works out the kind of product, the brand and every model on it,
-- and datasheet_intake_save() adds one product per model. Models already in the list are linked, not added again
-- (like the series split, migration 54). A sheet the reader is unsure about is held for the team, never guessed.
-- Re-runnable.

create table if not exists public.datasheet_intakes (
  id              uuid primary key default gen_random_uuid(),
  datasheet_path  text not null,
  supplier_id     uuid references public.suppliers (id) on delete set null,
  status          text not null check (status in ('added', 'held', 'failed', 'removed')),
  sheet_product   text,
  brand           text,
  models          jsonb,
  result          jsonb,
  reason          text,
  note            text,
  input_tokens    integer,
  output_tokens   integer,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists datasheet_intakes_created_idx on public.datasheet_intakes (created_at desc);
alter table public.datasheet_intakes enable row level security;
drop policy if exists datasheet_intakes_select on public.datasheet_intakes;
create policy datasheet_intakes_select on public.datasheet_intakes for select to authenticated
  using (public.is_platform_admin() or (supplier_id is not null and supplier_id = public.my_supplier_id() and split_part(datasheet_path, '/', 1) = supplier_id::text));
grant select on public.datasheet_intakes to authenticated;

-- Who may send this file, and the daily cap (the function calls this before reading).
create or replace function public.datasheet_intake_check(p_path text, p_supplier uuid default null) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v_folder text := split_part(coalesce(p_path, ''), '/', 1);
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if public.is_platform_admin() then
    if v_folder <> 'armino4' then raise exception 'Upload the datasheet first'; end if;
    if p_supplier is not null and not exists (select 1 from suppliers s where s.id = p_supplier and s.company_id is null) then
      raise exception 'Supplier not found';
    end if;
  else
    if public.my_supplier_id() is null then raise exception 'Only suppliers and the ARMINO4 team'; end if;
    if v_folder is distinct from public.my_supplier_id()::text then raise exception 'Upload the datasheet first'; end if;
  end if;
  if (select count(*) from datasheet_intakes i where i.created_by = auth.uid() and i.created_at > now() - interval '1 day') >= 30 then
    raise exception 'You sent 30 datasheets today. Please try again tomorrow.';
  end if;
  return case when public.is_platform_admin() then p_supplier else public.my_supplier_id() end;
end $$;

-- Saves what the reader found. 'added': one product per model (or the existing one), returned for reading.
-- action: created (new, read it), read (listed, not checked: read it), kept (listed with checked specs: datasheet
-- linked if it had none, values kept), other (listed by someone else: left alone, add your price to it).
create or replace function public.datasheet_intake_save(p_path text, p_supplier uuid, p_status text, p_type text, p_brand text,
  p_models text[], p_reason text, p_note text, p_input_tokens integer, p_output_tokens integer)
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
  v_type := p_type::public.catalog_type;
  if length(v_brand) < 2 or length(v_brand) > 60 then raise exception 'The brand is not clear'; end if;
  if cardinality(coalesce(p_models, '{}')) between 1 and 12 is not true then raise exception 'Between 1 and 12 models per datasheet'; end if;
  if not v_team and (select count(*) from catalog_items c where c.submitted_by_supplier = v_supplier and c.status = 'pending') + cardinality(p_models) > 30 then
    raise exception 'You have too many products waiting for review. Please wait for the ARMINO4 team.';
  end if;

  foreach m in array p_models loop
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

-- Held datasheets for the team (every one) or a supplier (its own).
drop function if exists public.held_datasheet_intakes();
create function public.held_datasheet_intakes()
returns table (id uuid, datasheet_path text, supplier_id uuid, supplier_name text, sheet_product text, brand text, models jsonb, reason text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, i.datasheet_path, i.supplier_id, s.name, i.sheet_product, i.brand, i.models, i.reason, i.created_at
    from datasheet_intakes i left join suppliers s on s.id = i.supplier_id
   where i.status in ('held', 'failed')
     and (public.is_platform_admin() or (i.supplier_id is not null and i.supplier_id = public.my_supplier_id()))
   order by i.created_at desc
   limit 50
$$;

-- Clear a held datasheet from the list (the file stays in storage, like other replaced datasheets).
create or replace function public.dismiss_datasheet_intake(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  update datasheet_intakes i set status = 'removed'
   where i.id = p_id and i.status in ('held', 'failed')
     and (public.is_platform_admin() or (i.supplier_id is not null and i.supplier_id = public.my_supplier_id()));
  if not found then raise exception 'Not found'; end if;
end $$;

revoke all on function public.datasheet_intake_check(text, uuid),
  public.datasheet_intake_save(text, uuid, text, text, text, text[], text, text, integer, integer),
  public.held_datasheet_intakes(), public.dismiss_datasheet_intake(uuid) from public, anon;
grant execute on function public.datasheet_intake_check(text, uuid),
  public.datasheet_intake_save(text, uuid, text, text, text, text[], text, text, integer, integer),
  public.held_datasheet_intakes(), public.dismiss_datasheet_intake(uuid) to authenticated;

select
  exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'datasheet_intakes') as datasheet_intakes,
  exists (select 1 from pg_proc where proname = 'datasheet_intake_save') as datasheet_intake_save;
