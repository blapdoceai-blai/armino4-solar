-- Migration 50: read supplier datasheets automatically (Billy 2026-12-04).
--
-- A supplier adds a panel, inverter or battery with its datasheet (migration 34). The read-datasheet
-- function sends the datasheet to the Claude API, turns what it read into the engine's spec and saves it
-- here as UNVERIFIED (specs.specsUnverified = true, model ends "(specs unverified)"). Designs can use it
-- once the product is approved, with a "specs not checked" warning on the safety checks. The ARMINO4
-- team or the supplier then checks the values side by side with the PDF and marks them checked.
--
--   * catalog_items.specs_review: 'none' (no specs), 'unverified' (read automatically or a best reading),
--     'checked' (a person compared them with the datasheet). Existing specs count as checked, except the
--     ones already flagged specsUnverified (Deye 6K SG06 / 8K SG02).
--   * catalog_items.specs_reading / specs_problems: the last reading (what the review form shows) and
--     what doesn't add up in it.
--   * datasheet_reads: every automatic read (who, when, what came back, tokens), for cost and audit.
--   * Brand flags (Tier 1, known brand) never come from a datasheet: they come from the catalog.
--   * Re-runnable.

-- ---------------------------------------------------------------- 1. columns
alter table public.catalog_items add column if not exists specs_review text not null default 'none';
alter table public.catalog_items drop constraint if exists catalog_items_specs_review_check;
alter table public.catalog_items add constraint catalog_items_specs_review_check check (specs_review in ('none', 'unverified', 'checked'));
alter table public.catalog_items add column if not exists specs_reading jsonb;
alter table public.catalog_items add column if not exists specs_problems jsonb;
alter table public.catalog_items add column if not exists specs_checked_by uuid references auth.users (id) on delete set null;
alter table public.catalog_items add column if not exists specs_checked_at timestamptz;
alter table public.catalog_items add column if not exists specs_checked_as text;
alter table public.catalog_items drop constraint if exists catalog_items_specs_checked_as_check;
alter table public.catalog_items add constraint catalog_items_specs_checked_as_check check (specs_checked_as is null or specs_checked_as in ('armino4', 'supplier'));

-- Specs that were in the catalog before this migration were entered from datasheets by hand.
update public.catalog_items
   set specs_review = case when coalesce((specs ->> 'specsUnverified')::boolean, false) then 'unverified' else 'checked' end
 where specs_review = 'none' and specs <> '{}'::jsonb;

-- ---------------------------------------------------------------- 2. read history
create table if not exists public.datasheet_reads (
  id               uuid primary key default gen_random_uuid(),
  catalog_item_id  uuid not null references public.catalog_items (id) on delete cascade,
  datasheet_path   text not null,
  status           text not null check (status in ('done', 'failed')),
  model            text,
  extraction       jsonb,
  reading          jsonb,
  problems         jsonb,
  error            text,
  input_tokens     integer,
  output_tokens    integer,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists datasheet_reads_item_idx on public.datasheet_reads (catalog_item_id, created_at desc);
alter table public.datasheet_reads enable row level security;

-- Who may read a product's datasheet and check its specs: the ARMINO4 team, or the supplier that added it.
create or replace function public.can_review_specs(p_item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from catalog_items c
    where c.id = p_item and c.company_id is null and c.type in ('panel', 'inverter', 'battery')
      and (public.is_platform_admin() or (c.submitted_by_supplier is not null and c.submitted_by_supplier = public.my_supplier_id()))
  )
$$;
revoke all on function public.can_review_specs(uuid) from public, anon;
grant execute on function public.can_review_specs(uuid) to authenticated;

drop policy if exists datasheet_reads_select on public.datasheet_reads;
create policy datasheet_reads_select on public.datasheet_reads for select to authenticated using (public.can_review_specs(catalog_item_id));
-- No insert/update/delete policies: rows are written only by record_datasheet_read below.
grant select on public.datasheet_reads to authenticated;
grant select, insert on public.datasheet_reads to service_role;

-- ---------------------------------------------------------------- 3. helpers
-- Engine id for a product that has none yet: brand-model slug plus a short id, e.g. 'ja-solar-jam66d45-630-lb-3f9a1c'.
create or replace function public.catalog_engine_key(p_item uuid) returns text
language sql stable security definer set search_path = public as $$
  select left(trim(both '-' from regexp_replace(lower(c.brand || '-' || c.model), '[^a-z0-9]+', '-', 'g')), 48) || '-' || left(replace(c.id::text, '-', ''), 6)
  from catalog_items c where c.id = p_item
$$;
revoke all on function public.catalog_engine_key(uuid) from public, anon, authenticated;

-- Required spec keys per type (numbers above zero, or the listed text values).
create or replace function public.spec_shape_problem(p_type public.catalog_type, p jsonb) returns text
language plpgsql immutable set search_path = public as $$
declare
  k text;
  keys text[] := case p_type
    when 'panel' then array['watts', 'vocV', 'vmpV', 'iscA', 'impA', 'lengthMm', 'widthMm']
    when 'inverter' then array['acKw', 'mpptCount', 'inputsPerMppt', 'maxDcV', 'maxInputCurrentPerMpptA', 'maxIscPerMpptA', 'maxPvKwp']
    else array['nominalV', 'ah', 'kwh'] end;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Specs are missing'; end if;
  foreach k in array keys loop
    if jsonb_typeof(p -> k) is distinct from 'number' or (p ->> k)::numeric <= 0 then return 'Specs need ' || k; end if;
  end loop;
  if p_type = 'inverter' then
    if (p ->> 'phase') is null or (p ->> 'phase') not in ('single', 'three') then return 'Specs need phase'; end if;
    if jsonb_typeof(p -> 'mpptRangeV') is distinct from 'array' or jsonb_array_length(p -> 'mpptRangeV') <> 2 then return 'Specs need the MPPT range'; end if;
    if (p ->> 'batteryClass') is not null and (p ->> 'batteryClass') not in ('LV', 'HV') then return 'Battery class must be LV or HV'; end if;
  end if;
  return null;
end $$;

-- Puts the catalog's own identity and brand flags on a spec and sets the unverified flag.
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
  v_model := c.brand || ' ' || c.model;
  if position(lower(c.brand) in lower(c.model)) = 1 then v_model := c.model; end if;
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

-- ---------------------------------------------------------------- 4. the read-datasheet function's calls
-- What to read: refuses callers who may not, products without a datasheet, and more than 10 reads a day per product.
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
  return query select c.type, c.brand, c.model, c.datasheet_path from catalog_items c where c.id = p_item;
end $$;

-- Saves one read. A good read replaces the specs with the new UNVERIFIED ones (also on a product that
-- was checked: reading again means the datasheet changed). A failed read changes nothing but the log.
create or replace function public.record_datasheet_read(p_item uuid, p_path text, p_status text, p_model text, p_extraction jsonb,
  p_reading jsonb, p_problems jsonb, p_specs jsonb, p_error text, p_input_tokens integer, p_output_tokens integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c catalog_items%rowtype;
  v_specs jsonb;
  v_today text := to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.can_review_specs(p_item) then raise exception 'Product not found'; end if;
  select * into c from catalog_items where id = p_item for update;
  if p_path is distinct from c.datasheet_path then raise exception 'The datasheet changed. Read it again.'; end if;
  if p_status not in ('done', 'failed') then raise exception 'Unknown status'; end if;
  insert into datasheet_reads (catalog_item_id, datasheet_path, status, model, extraction, reading, problems, error, input_tokens, output_tokens)
  values (p_item, p_path, p_status, left(p_model, 60), p_extraction, p_reading, p_problems, left(p_error, 500), p_input_tokens, p_output_tokens);
  if p_status = 'failed' then return null; end if;

  update catalog_items set specs_reading = p_reading, specs_problems = coalesce(p_problems, '[]'::jsonb), updated_at = now() where id = p_item;
  if p_specs is null or public.spec_shape_problem(c.type, p_specs) is not null then
    -- Something required wasn't printed: keep the reading for the review form; designs can't use it yet.
    update catalog_items set specs = '{}'::jsonb, specs_review = 'none', specs_checked_by = null, specs_checked_at = null, specs_checked_as = null,
      specs_source = 'Datasheet read automatically on ' || v_today || ': some values were not found, type them in' where id = p_item;
    return null;
  end if;
  v_specs := public.catalog_spec(p_item, p_specs, false);
  update catalog_items set engine_key = v_specs ->> 'id', specs = v_specs, specs_review = 'unverified',
    specs_checked_by = null, specs_checked_at = null, specs_checked_as = null,
    specs_source = 'Read automatically from the datasheet (' || regexp_replace(c.datasheet_path, '^[^/]*/', '') || ') on ' || v_today || '; not checked yet'
    where id = p_item;
  return v_specs;
end $$;

-- ---------------------------------------------------------------- 5. review screen
-- Saves what the reviewer typed. p_checked = the values were compared with the datasheet and are right.
create or replace function public.save_datasheet_specs(p_item uuid, p_reading jsonb, p_specs jsonb, p_problems jsonb, p_checked boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c catalog_items%rowtype;
  v_specs jsonb;
  v_bad text;
  v_as text;
  v_who text;
  v_today text := to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.can_review_specs(p_item) then raise exception 'Product not found'; end if;
  select * into c from catalog_items where id = p_item for update;
  v_bad := public.spec_shape_problem(c.type, p_specs);
  if v_bad is not null then raise exception '%', v_bad; end if;
  if coalesce(p_checked, false) and exists (select 1 from jsonb_array_elements(coalesce(p_problems, '[]'::jsonb)) e where e ->> 'level' in ('missing', 'error')) then
    raise exception 'Fix the values marked in red before marking the specs checked';
  end if;
  v_as := case when public.is_platform_admin() then 'armino4' else 'supplier' end;
  v_who := case when v_as = 'armino4' then 'the ARMINO4 team' else coalesce((select s.name from suppliers s where s.id = c.submitted_by_supplier), 'the supplier') end;
  v_specs := public.catalog_spec(p_item, p_specs, coalesce(p_checked, false));
  update catalog_items set engine_key = v_specs ->> 'id', specs = v_specs, specs_reading = p_reading, specs_problems = coalesce(p_problems, '[]'::jsonb),
    specs_review = case when p_checked then 'checked' else 'unverified' end,
    specs_checked_by = case when p_checked then auth.uid() end,
    specs_checked_at = case when p_checked then now() end,
    specs_checked_as = case when p_checked then v_as end,
    specs_source = case when p_checked
      then 'Checked against the datasheet (' || coalesce(regexp_replace(c.datasheet_path, '^[^/]*/', ''), 'no file') || ') by ' || v_who || ' on ' || v_today
      else 'Typed in by ' || v_who || ' on ' || v_today || '; not checked yet' end,
    updated_at = now()
    where id = p_item;
  return v_specs;
end $$;

-- What to review: the team sees every shared panel, inverter and battery whose specs aren't checked yet
-- (pending or approved); a supplier sees the products it added.
drop function if exists public.datasheet_review_queue(); -- migration 53 widens its columns
create function public.datasheet_review_queue()
returns table (id uuid, type public.catalog_type, brand text, model text, status text, supplier_name text, datasheet_path text,
               specs_review text, specs jsonb, specs_reading jsonb, specs_problems jsonb, specs_source text, specs_checked_as text, specs_checked_at timestamptz,
               last_read_at timestamptz, last_read_status text, last_read_error text, last_extraction jsonb)
language sql stable security definer set search_path = public as $$
  select c.id, c.type, c.brand, c.model, c.status, s.name, c.datasheet_path, c.specs_review, c.specs, c.specs_reading, c.specs_problems,
         c.specs_source, c.specs_checked_as, c.specs_checked_at, r.created_at, r.status, r.error, r.extraction
  from catalog_items c
  left join suppliers s on s.id = c.submitted_by_supplier
  left join lateral (select * from datasheet_reads x where x.catalog_item_id = c.id order by x.created_at desc limit 1) r on true
  where c.company_id is null and c.type in ('panel', 'inverter', 'battery') and c.status <> 'rejected'
    and ((public.is_platform_admin() and (c.specs_review <> 'checked' or c.submitted_by_supplier is not null))
         or (c.submitted_by_supplier is not null and c.submitted_by_supplier = public.my_supplier_id()))
  order by (c.specs_review = 'checked'), c.created_at desc
$$;

-- ---------------------------------------------------------------- 6. panels, inverters and batteries need the datasheet
create or replace function public.submit_supplier_product(p_type public.catalog_type, p_brand text, p_model text, p_datasheet_path text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_supplier uuid := public.require_supplier();
  v_id uuid;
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
  if exists (select 1 from catalog_items where company_id is null and status <> 'rejected'
               and lower(brand) = lower(btrim(p_brand)) and lower(model) = lower(btrim(p_model))) then
    raise exception 'This product is already in the list. Search for it and add your price there.';
  end if;
  insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, submitted_by_supplier, review_note)
  values (null, p_type, btrim(p_brand), btrim(p_model), '{}'::jsonb, null, p_datasheet_path, 'pending', v_supplier, nullif(btrim(left(coalesce(p_note, ''), 300)), ''))
  returning id into v_id;
  return v_id;
end $$;

-- A new datasheet for a product the supplier added (e.g. the first one was the wrong model).
create or replace function public.replace_product_datasheet(p_item uuid, p_datasheet_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.can_review_specs(p_item) then raise exception 'Product not found'; end if;
  -- Files live in the supplier's own folder (storage policy, migration 34).
  if p_datasheet_path is null or split_part(p_datasheet_path, '/', 1) is distinct from (select submitted_by_supplier::text from catalog_items where id = p_item) then
    raise exception 'Upload the datasheet first';
  end if;
  update catalog_items set datasheet_path = p_datasheet_path, updated_at = now() where id = p_item;
end $$;

-- ---------------------------------------------------------------- 7. grants
revoke all on function public.datasheet_read_target(uuid), public.record_datasheet_read(uuid, text, text, text, jsonb, jsonb, jsonb, jsonb, text, integer, integer),
  public.save_datasheet_specs(uuid, jsonb, jsonb, jsonb, boolean), public.datasheet_review_queue(), public.replace_product_datasheet(uuid, text),
  public.spec_shape_problem(public.catalog_type, jsonb)
  from public, anon;
grant execute on function public.datasheet_read_target(uuid), public.record_datasheet_read(uuid, text, text, text, jsonb, jsonb, jsonb, jsonb, text, integer, integer),
  public.save_datasheet_specs(uuid, jsonb, jsonb, jsonb, boolean), public.datasheet_review_queue(), public.replace_product_datasheet(uuid, text)
  to authenticated;
