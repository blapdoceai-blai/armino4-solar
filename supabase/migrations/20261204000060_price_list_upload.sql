-- Migration 60 (2026-12-04): a supplier uploads its price list (PDF, photo, or Excel turned into CSV in the browser).
-- read-datasheet reads it once and match_price_list() pairs each line with a product in the list (same brand and
-- model code as the duplicate alert, migration 56; a line without a brand matches a model code only when exactly
-- one product has it). The supplier reviews the old and new prices and saves them with save_my_price().
-- Re-runnable.

-- Excel lists arrive as CSV text (converted in the browser).
update storage.buckets set allowed_mime_types = array_append(allowed_mime_types, 'text/csv')
 where id = 'supplier-files' and allowed_mime_types is not null and not ('text/csv' = any (allowed_mime_types));

create table if not exists public.price_list_reads (
  id             uuid primary key default gen_random_uuid(),
  supplier_id    uuid not null references public.suppliers (id) on delete cascade,
  file_path      text not null,
  status         text not null check (status in ('done', 'failed')),
  line_count     integer,
  error          text,
  input_tokens   integer,
  output_tokens  integer,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists price_list_reads_supplier_idx on public.price_list_reads (supplier_id, created_at desc);
alter table public.price_list_reads enable row level security;
drop policy if exists price_list_reads_select on public.price_list_reads;
create policy price_list_reads_select on public.price_list_reads for select to authenticated
  using (public.is_platform_admin() or supplier_id = public.my_supplier_id());
grant select on public.price_list_reads to authenticated;

-- Who may send this file (a supplier, from its own folder) and the daily cap; called before reading.
create or replace function public.price_list_read_check(p_path text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v_supplier uuid := public.my_supplier_id();
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v_supplier is null then raise exception 'Only suppliers upload price lists'; end if;
  if split_part(coalesce(p_path, ''), '/', 1) is distinct from v_supplier::text then raise exception 'Upload the price list first'; end if;
  if (select count(*) from price_list_reads r where r.supplier_id = v_supplier and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'You uploaded 20 price lists today. Please try again tomorrow.';
  end if;
  return v_supplier;
end $$;

create or replace function public.record_price_list_read(p_path text, p_status text, p_line_count integer, p_error text,
  p_input_tokens integer, p_output_tokens integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_supplier uuid := public.price_list_read_check(p_path);
  v_id uuid;
begin
  if p_status not in ('done', 'failed') then raise exception 'Unknown status'; end if;
  insert into price_list_reads (supplier_id, file_path, status, line_count, error, input_tokens, output_tokens)
  values (v_supplier, p_path, p_status, p_line_count, left(p_error, 500), p_input_tokens, p_output_tokens)
  returning id into v_id;
  return v_id;
end $$;

-- The product each line is for: index (from 1), product, its name and kind. Only products this supplier can
-- price: approved ones and its own waiting ones.
create or replace function public.match_price_list(p_lines jsonb)
returns table (idx integer, id uuid, type public.catalog_type, name text, status text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_supplier uuid := public.my_supplier_id();
  l jsonb;
  i integer := 0;
  v_brand text;
  v_model text;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v_supplier is null and not public.is_platform_admin() then raise exception 'Only suppliers and the ARMINO4 team'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 400 then raise exception 'At most 400 lines'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    i := i + 1;
    v_brand := btrim(coalesce(l ->> 'brand', ''));
    v_model := btrim(coalesce(l ->> 'model', ''));
    v_id := null;
    if length(public.catalog_model_key(v_brand, v_model)) >= 3 then
      if length(v_brand) >= 2 then
        select c.id into v_id from catalog_items c
         where c.company_id is null and (c.status = 'approved' or c.submitted_by_supplier = v_supplier)
           and public.catalog_brand_key(c.brand) = public.catalog_brand_key(v_brand)
           and public.catalog_model_key(c.brand, c.model) = public.catalog_model_key(v_brand, v_model)
         order by (c.status = 'approved') desc, (c.specs_review = 'checked') desc, c.created_at
         limit 1;
      end if;
      if v_id is null then
        -- No brand printed (or another spelling): the model code alone, when exactly one product has it.
        select min(c.id::text)::uuid into v_id from catalog_items c
         where c.company_id is null and (c.status = 'approved' or c.submitted_by_supplier = v_supplier)
           and public.catalog_model_key(c.brand, c.model) = public.catalog_model_key(v_brand, v_model)
        having count(*) = 1;
      end if;
    end if;
    if v_id is not null then
      return query select i, c.id, c.type, public.catalog_display_name(c.brand, c.model), c.status from catalog_items c where c.id = v_id;
    end if;
  end loop;
end $$;

revoke all on function public.price_list_read_check(text), public.record_price_list_read(text, text, integer, text, integer, integer),
  public.match_price_list(jsonb) from public, anon;
grant execute on function public.price_list_read_check(text), public.record_price_list_read(text, text, integer, text, integer, integer),
  public.match_price_list(jsonb) to authenticated;

select
  exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'price_list_reads') as price_list_reads,
  exists (select 1 from pg_proc where proname = 'match_price_list') as match_price_list,
  (select 'text/csv' = any (allowed_mime_types) from storage.buckets where id = 'supplier-files') as csv_allowed;
