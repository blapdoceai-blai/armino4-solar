-- Migration 54 (2026-12-04): one product per model from a series datasheet.
-- A datasheet often covers a whole series in one table (Deye "SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3": five power
-- classes, each with its own currents, power and MPPT layout). When a product was added under the series name,
-- read-datasheet finds the models on the sheet and calls split_series_product(): every model becomes its own
-- product with the same datasheet (or an existing one is reused), and the series entry leaves the list.
-- Each new product is then read from its own column and stays UNVERIFIED until checked. Re-runnable.

-- Model code for matching: no brand, "(specs unverified)", trailing "12 kW", spaces or punctuation.
-- Same as modelKey() in supabase/functions/read-datasheet/logic.ts.
create or replace function public.catalog_model_key(p_brand text, p_model text) returns text
language plpgsql immutable set search_path = public as $$
declare
  b text := regexp_replace(lower(coalesce(p_brand, '')), '[^a-z0-9]', '', 'g');
  k text := lower(coalesce(p_model, ''));
begin
  k := regexp_replace(k, '\s*\(specs unverified\)\s*$', '');
  k := regexp_replace(k, '\s+\d+(\.\d+)?\s*k?w$', '');
  k := regexp_replace(k, '[^a-z0-9]', '', 'g');
  if b <> '' and left(k, length(b)) = b and length(k) > length(b) then k := substr(k, length(b) + 1); end if;
  return k;
end $$;

-- action: 'created' (new product, read it), 'read' (already listed, not checked: read it),
-- 'kept' (already listed with checked specs: datasheet linked if it had none, values kept),
-- 'other' (already listed but belongs to someone else: left alone).
create or replace function public.split_series_product(p_item uuid, p_models text[])
returns table (id uuid, model text, action text)
language plpgsql security definer set search_path = public as $$
declare
  s catalog_items%rowtype;
  m text;
  v_key text;
  v_keys text[] := '{}';
  v_models text[] := '{}';
  e catalog_items%rowtype;
  v_id uuid;
  v_today text := to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.can_review_specs(p_item) then raise exception 'Product not found'; end if;
  select * into s from catalog_items c where c.id = p_item for update;
  if s.status = 'rejected' then raise exception 'This series was already split'; end if;
  if s.datasheet_path is null then raise exception 'Upload the datasheet first'; end if;

  foreach m in array coalesce(p_models, '{}') loop
    m := btrim(regexp_replace(coalesce(m, ''), '\s+', ' ', 'g'));
    v_key := public.catalog_model_key(s.brand, m);
    if length(m) between 3 and 120 and length(v_key) >= 3 and not v_key = any (v_keys)
       and v_key <> public.catalog_model_key(s.brand, s.model) then
      v_keys := v_keys || v_key;
      v_models := v_models || m;
    end if;
  end loop;
  if cardinality(v_models) < 2 then raise exception 'The sheet needs at least two models to split'; end if;
  if cardinality(v_models) > 12 then raise exception 'More than 12 models on one sheet. Add them one by one.'; end if;

  for i in 1 .. cardinality(v_models) loop
    m := v_models[i];
    select * into e from catalog_items c
     where c.company_id is null and c.status <> 'rejected' and c.type = s.type and c.id <> s.id
       and lower(c.brand) = lower(s.brand) and public.catalog_model_key(c.brand, c.model) = v_keys[i]
     order by (c.specs_review = 'checked') desc, c.created_at
     limit 1;
    if found then
      if not public.can_review_specs(e.id) then
        id := e.id; model := e.model; action := 'other'; return next; continue;
      end if;
      if e.datasheet_path is null then
        update catalog_items c set datasheet_path = s.datasheet_path, updated_at = now() where c.id = e.id;
      end if;
      id := e.id; model := e.model;
      action := case when e.specs_review = 'checked' then 'kept' else 'read' end;
      return next;
    else
      insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, submitted_by_supplier,
                                 source_supplier, specs_review, tier1)
      values (null, s.type, s.brand, m, '{}'::jsonb, 'From the ' || s.model || ' datasheet on ' || v_today || '; not read yet', s.datasheet_path,
              s.status, s.submitted_by_supplier, s.source_supplier, 'none', s.tier1)
      returning catalog_items.id into v_id;
      id := v_id; model := m; action := 'created';
      return next;
    end if;
  end loop;

  -- The series name itself is not a product a design can use: it leaves the list (kept for its read history).
  update catalog_items c set status = 'rejected', updated_at = now(),
    review_note = left('Split into one product per model on ' || v_today || ': ' || array_to_string(v_models, ', '), 300)
   where c.id = s.id;
end $$;

revoke all on function public.catalog_model_key(text, text), public.split_series_product(uuid, text[]) from public, anon;
grant execute on function public.split_series_product(uuid, text[]) to authenticated;

select
  exists (select 1 from pg_proc where proname = 'split_series_product') as split_series_product,
  public.catalog_model_key('Deye', 'Deye SUN-12K-SG06LP1-EU-CM3 12 kW (specs unverified)') = public.catalog_model_key('Deye', 'SUN-12K-SG06 LP1-EU-CM3') as keys_match;
