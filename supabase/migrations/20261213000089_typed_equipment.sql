-- 13 Dec 2026 (Billy): the simplest way for an installer to add equipment that isn't listed: type the brand and
-- model, the price, the supplier's name and address. No datasheet upload needed; "the datasheet will follow".
-- Billy chose (card, 13 Dec 2:20 PM PH): match first, else type the key specs.
--
--   typed_equipment_find(type, words)   what the installer can already use: shared approved panels, inverters
--                                       and batteries (hidden-for-no-price ones too: the installer's own price
--                                       shows them for that company) and the company's own typed items. Same
--                                       word match as check_listed_equipment (migration 86).
--   add_typed_equipment(...)            one save: the supplier (the company's own list of that name, made with the
--                                       company's region if new; its address kept), the product, the price.
--                                       * a listed product (picked, or the same model code typed): only the price
--                                         is added, private to the company; the checked specs are used.
--                                       * a new model: needs the key specs typed on the form. It is the company's
--                                         own product (no other installer sees it), its specs are UNVERIFIED and
--                                         the model reads "(typed specs)", so every design shows the yellow
--                                         "Specs not checked against the datasheet" check until a datasheet comes.
--   attach_typed_datasheet(item, path)  the datasheet that follows: the file goes in supplier-files/installer-<company>/
--                                       and is linked to the typed product. The ARMINO4 team sees it in
--                                       typed_equipment_queue() to add the product to the shared list.
--   typed_equipment_list()              the company's typed products with their latest own price and supplier.
--   catalog_items_select                as migration 84, plus: a product hidden for having no price shows for a
--                                       company that typed its own price for it.
--   supplier_prices_unhide              as migration 84, but only a shared price shows a hidden product to
--                                       everyone; an installer's own price does not.
--   retired_catalog_keys()              as migration 87, with the same exception as catalog_items_select.
-- Engine and save-design are unchanged: they already use a company's own products and prices (RLS).
-- Re-runnable. Needs migrations 83 to 87 first.

-- ---------------------------------------------------------------- 1. visibility of hidden-for-no-price products
create or replace function public.company_priced(p_item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from supplier_prices p
                  where p.catalog_item_id = p_item and p.company_id = public.current_company_id()
                    and p.stock is distinct from 'out_of_stock')
$$;
revoke all on function public.company_priced(uuid) from public, anon;
grant execute on function public.company_priced(uuid) to authenticated;

drop policy if exists catalog_items_select on public.catalog_items;
create policy catalog_items_select on public.catalog_items for select to authenticated
  using ((company_id is null or company_id = public.current_company_id()) and public.is_staff() and status = 'approved'
         and (not hidden_no_price or public.company_priced(id)));

create or replace function public.supplier_prices_unhide() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- An installer's own typed price is private: it must not show the product to every other installer.
  if new.stock is distinct from 'out_of_stock' and new.company_id is null then
    update catalog_items c
       set hidden_no_price = false,
           review_note = coalesce(c.review_note || ' · ', '') || 'Priced on '
             || to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD') || ': shown again',
           updated_at = now()
     where c.id = new.catalog_item_id and c.hidden_no_price;
  end if;
  return new;
end $$;

create or replace function public.retired_catalog_keys() returns setof text
language sql stable security definer set search_path = public as $$
  with me as (select public.current_company_id() as co)
  select c.engine_key from catalog_items c, me
   where c.company_id is null and c.engine_key is not null and public.is_staff()
     and (c.status = 'retired'
          or (c.hidden_no_price and not public.company_priced(c.id))
          or (c.type in ('panel', 'inverter', 'battery')
              and exists (select 1 from supplier_prices p where p.catalog_item_id = c.id)
              and not exists (
                select 1 from (
                  select distinct on (p.supplier_id, p.for_company_id) p.supplier_id, p.price_date, p.stock, p.company_id, p.for_company_id
                    from supplier_prices p
                   where p.catalog_item_id = c.id
                   order by p.supplier_id, p.for_company_id, p.captured_at desc
                ) n
                where n.stock is distinct from 'out_of_stock'
                  and (n.company_id is null or n.company_id = me.co)
                  and (n.for_company_id is null or n.for_company_id = me.co)
                  and public.supplier_visible(n.supplier_id)
                  and public.price_is_fresh(n.price_date, me.co))))
$$;
revoke all on function public.retired_catalog_keys() from public, anon;
grant execute on function public.retired_catalog_keys() to authenticated;

-- ---------------------------------------------------------------- 2. find what is already there
create or replace function public.typed_equipment_find(p_type text, p_tokens text[])
returns table (id uuid, type text, name text, mine boolean, specs_ok boolean, specs_review text,
               my_price numeric, my_supplier text, my_price_date date, exact boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_co uuid := public.current_company_id();
  v_tokens text[];
  v_key text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v_co is null or not public.can_edit() then raise exception 'Only owners, engineers and sales add equipment'; end if;
  if p_type is not null and p_type not in ('panel', 'inverter', 'battery') then raise exception 'Only panels, inverters and batteries'; end if;
  select coalesce(array_agg(distinct t), '{}') into v_tokens
    from (select regexp_replace(lower(x), '[^a-z0-9]', '', 'g') as t from unnest(coalesce(p_tokens, '{}')) x) s
   where length(t) >= 2 or t ~ '^[0-9]+$';
  if cardinality(v_tokens) = 0 then return; end if;
  if cardinality(v_tokens) > 8 then raise exception 'Type fewer words: brand and model are enough'; end if;
  v_key := array_to_string(p_tokens, '');
  return query
    with hits as (
      select c.*,
             public.catalog_model_key(c.brand, c.model) = public.catalog_model_key(c.brand, v_key)
               or public.catalog_brand_key(c.brand) || public.catalog_model_key(c.brand, c.model) = regexp_replace(lower(v_key), '[^a-z0-9]', '', 'g')
               as is_exact
        from catalog_items c
       where c.type in ('panel', 'inverter', 'battery') and (p_type is null or c.type::text = p_type)
         and ((c.company_id is null and c.status = 'approved') or c.company_id = v_co)
         and not exists (
           select 1 from unnest(v_tokens) t
            where position(t in public.catalog_brand_key(c.brand) || '|' || regexp_replace(lower(c.model), '[^a-z0-9]', '', 'g')) = 0)
    )
    select h.id, h.type::text, public.catalog_display_name(h.brand, regexp_replace(h.model, '\s*\((specs unverified|typed specs)\)\s*$', '')),
           h.company_id is not null, public.spec_shape_problem(h.type, h.specs) is null, h.specs_review,
           p.price_php, p.supplier_name, p.price_date, h.is_exact
      from hits h
      left join lateral (
        select sp.price_php, sp.price_date, s.name as supplier_name
          from supplier_prices sp join suppliers s on s.id = sp.supplier_id
         where sp.catalog_item_id = h.id and sp.company_id = v_co
         order by sp.captured_at desc limit 1
      ) p on true
     order by h.is_exact desc, (public.spec_shape_problem(h.type, h.specs) is null) desc, (h.company_id is not null) desc,
              length(h.brand || h.model), h.brand, h.model
     limit 15;
end $$;
revoke all on function public.typed_equipment_find(text, text[]) from public, anon;
grant execute on function public.typed_equipment_find(text, text[]) to authenticated;

-- ---------------------------------------------------------------- 3. one save: supplier, product, price
create or replace function public.add_typed_equipment(p_item uuid, p_type text, p_brand text, p_model text, p_specs jsonb,
  p_price numeric, p_supplier text, p_address text)
returns table (item_id uuid, engine_key text, name text, action text)
language plpgsql security definer set search_path = public as $$
declare
  v_co uuid := public.current_company_id();
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_supplier_name text := btrim(regexp_replace(coalesce(p_supplier, ''), '\s+', ' ', 'g'));
  v_address text := nullif(btrim(regexp_replace(coalesce(p_address, ''), '\s+', ' ', 'g')), '');
  v_brand text := btrim(regexp_replace(coalesce(p_brand, ''), '\s+', ' ', 'g'));
  v_model text := btrim(regexp_replace(coalesce(p_model, ''), '\s+', ' ', 'g'));
  v_supplier uuid;
  c catalog_items%rowtype;
  v_specs jsonb;
  v_bad text;
  v_action text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v_co is null or not public.can_edit() then raise exception 'Only owners, engineers and sales add equipment'; end if;
  if p_price is null or p_price <= 0 or p_price > 5000000 then raise exception 'Type the price in pesos (more than ₱0)'; end if;
  if length(v_supplier_name) < 2 or length(v_supplier_name) > 120 then raise exception 'Type the supplier''s name'; end if;
  if v_address is null or length(v_address) < 3 then raise exception 'Type the supplier''s address (city is enough)'; end if;
  if length(v_address) > 300 then raise exception 'The address is too long'; end if;

  -- The product: picked from the list, the same model code already there, or a new typed one.
  if p_item is not null then
    select * into c from catalog_items ci
     where ci.id = p_item and ci.type in ('panel', 'inverter', 'battery')
       and ((ci.company_id is null and ci.status = 'approved') or ci.company_id = v_co);
    if not found then raise exception 'Product not found'; end if;
    v_action := case when c.company_id is null then 'listed' else 'mine' end;
  else
    if p_type not in ('panel', 'inverter', 'battery') then raise exception 'Pick panel, inverter or battery'; end if;
    if length(v_brand) < 2 or length(v_brand) > 60 then raise exception 'Type the brand'; end if;
    if length(v_model) < 2 or length(v_model) > 120 then raise exception 'Type the model'; end if;
    select * into c from catalog_items ci
     where ci.type::text = p_type and ((ci.company_id is null and ci.status = 'approved') or ci.company_id = v_co)
       and public.catalog_brand_key(ci.brand) = public.catalog_brand_key(v_brand)
       and public.catalog_model_key(ci.brand, ci.model) = public.catalog_model_key(v_brand, v_model)
     order by (ci.company_id is null) desc, (public.spec_shape_problem(ci.type, ci.specs) is null) desc
     limit 1;
    if found and c.company_id is null then
      v_action := 'listed';
    else
      if p_specs is null then raise exception 'This model is not listed yet: type its key specs'; end if;
      v_bad := public.spec_shape_problem(p_type::public.catalog_type, p_specs);
      if v_bad is not null then raise exception '%', v_bad; end if;
      if found then
        v_action := 'mine';
      else
        insert into catalog_items (company_id, type, brand, model, status, specs_review, specs_source)
        values (v_co, p_type::public.catalog_type, v_brand, v_model, 'approved', 'unverified',
                'Typed in by the installer on ' || to_char(v_today, 'YYYY-MM-DD') || ', no datasheet yet')
        returning * into c;
        v_action := 'new';
      end if;
      v_specs := public.catalog_spec(c.id, p_specs, false);
      v_specs := jsonb_set(v_specs, '{model}', to_jsonb(regexp_replace(v_specs ->> 'model', '\s*\(specs unverified\)\s*$', '') || ' (typed specs)'));
      update catalog_items ci
         set engine_key = v_specs ->> 'id', specs = v_specs, specs_review = 'unverified', specs_checked_as = null,
             specs_checked_by = null, specs_checked_at = null,
             specs_source = 'Typed in by the installer on ' || to_char(v_today, 'YYYY-MM-DD')
               || case when coalesce(ci.datasheet_path, '') = '' then ', no datasheet yet' else ', datasheet attached' end,
             updated_at = now()
       where ci.id = c.id
      returning * into c;
    end if;
  end if;

  -- The supplier: the company's own list of that name, else a new one (region from the company, trigger of migration 62).
  select s.id into v_supplier from suppliers s
   where s.company_id = v_co and lower(s.name) = lower(v_supplier_name)
   order by s.created_at limit 1;
  if v_supplier is null then
    insert into suppliers (company_id, name, address) values (v_co, v_supplier_name, v_address) returning id into v_supplier;
  elsif v_address is not null then
    update suppliers s set address = v_address where s.id = v_supplier and s.address is distinct from v_address;
  end if;

  insert into supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, description)
  values (v_co, c.id, v_supplier, round(p_price, 2), v_today, 'Typed in by the installer ' || to_char(v_today, 'YYYY-MM-DD'),
          public.catalog_display_name(c.brand, regexp_replace(c.model, '\s*\((specs unverified|typed specs)\)\s*$', '')));

  item_id := c.id;
  engine_key := c.engine_key;
  name := public.catalog_display_name(c.brand, regexp_replace(c.model, '\s*\((specs unverified|typed specs)\)\s*$', ''));
  action := v_action;
  return next;
end $$;
revoke all on function public.add_typed_equipment(uuid, text, text, text, jsonb, numeric, text, text) from public, anon;
grant execute on function public.add_typed_equipment(uuid, text, text, text, jsonb, numeric, text, text) to authenticated;

-- ---------------------------------------------------------------- 4. the company's typed products
create or replace function public.typed_equipment_list()
returns table (id uuid, type text, name text, specs_review text, has_datasheet boolean, datasheet_path text,
               price_php numeric, price_date date, supplier_name text, supplier_address text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.type::text, public.catalog_display_name(c.brand, regexp_replace(c.model, '\s*\((specs unverified|typed specs)\)\s*$', '')),
         c.specs_review, coalesce(c.datasheet_path, '') <> '', c.datasheet_path,
         p.price_php, p.price_date, p.name, p.address, c.created_at
    from catalog_items c
    left join lateral (
      select sp.price_php, sp.price_date, s.name, s.address
        from supplier_prices sp join suppliers s on s.id = sp.supplier_id
       where sp.catalog_item_id = c.id and sp.company_id = c.company_id
       order by sp.captured_at desc limit 1
    ) p on true
   where c.company_id = public.current_company_id() and public.can_edit()
     and c.type in ('panel', 'inverter', 'battery') and c.status = 'approved'
   order by c.created_at desc
$$;
revoke all on function public.typed_equipment_list() from public, anon;
grant execute on function public.typed_equipment_list() to authenticated;

-- ---------------------------------------------------------------- 5. the datasheet that follows
-- Files in supplier-files/installer-<company id>/: the company's editors upload and read them, the ARMINO4 team reads them.
drop policy if exists "installers upload typed datasheets" on storage.objects;
drop policy if exists "installers read typed datasheets" on storage.objects;
create policy "installers upload typed datasheets" on storage.objects for insert to authenticated
  with check (bucket_id = 'supplier-files' and public.can_edit()
              and (storage.foldername(name))[1] = 'installer-' || public.current_company_id()::text);
create policy "installers read typed datasheets" on storage.objects for select to authenticated
  using (bucket_id = 'supplier-files' and (storage.foldername(name))[1] like 'installer-%'
         and (public.is_platform_admin()
              or (public.can_edit() and (storage.foldername(name))[1] = 'installer-' || public.current_company_id()::text)));

create or replace function public.attach_typed_datasheet(p_item uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_co uuid := public.current_company_id();
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v_co is null or not public.can_edit() then raise exception 'Only owners, engineers and sales add equipment'; end if;
  if p_path is null or split_part(p_path, '/', 1) <> 'installer-' || v_co::text or length(p_path) > 300 then raise exception 'Upload the datasheet first'; end if;
  update catalog_items c
     set datasheet_path = p_path,
         specs_source = regexp_replace(coalesce(c.specs_source, ''), ', no datasheet yet$', '') || ', datasheet attached',
         updated_at = now()
   where c.id = p_item and c.company_id = v_co and c.type in ('panel', 'inverter', 'battery');
  if not found then raise exception 'Product not found'; end if;
end $$;
revoke all on function public.attach_typed_datasheet(uuid, text) from public, anon;
grant execute on function public.attach_typed_datasheet(uuid, text) to authenticated;

-- The ARMINO4 team: installers' typed products, newest first, to add to the shared list from their datasheets.
create or replace function public.typed_equipment_queue()
returns table (id uuid, type text, name text, company_name text, datasheet_path text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Only the ARMINO4 team'; end if;
  return query
    select c.id, c.type::text, public.catalog_display_name(c.brand, regexp_replace(c.model, '\s*\((specs unverified|typed specs)\)\s*$', '')),
           co.name, c.datasheet_path, c.created_at
      from catalog_items c join companies co on co.id = c.company_id
     where c.company_id is not null and c.type in ('panel', 'inverter', 'battery') and c.status = 'approved'
       and c.specs_review <> 'checked'
     order by (coalesce(c.datasheet_path, '') <> '') desc, c.created_at desc
     limit 200;
end $$;
revoke all on function public.typed_equipment_queue() from public, anon;
grant execute on function public.typed_equipment_queue() to authenticated;

-- Checks (all true after pasting).
select
  exists (select 1 from pg_proc where proname = 'add_typed_equipment') as add_ready,
  exists (select 1 from pg_proc where proname = 'typed_equipment_find') as find_ready,
  exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'catalog_items_select' and qual like '%company_priced%') as own_price_shows,
  exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'installers upload typed datasheets') as datasheet_upload_ready;
