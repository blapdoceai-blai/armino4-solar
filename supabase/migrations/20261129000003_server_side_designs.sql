-- Designs, their arrays, strings and safety checks are written only by the server
-- (the save-design Edge Function runs the engine and calls save_design_bundle).
-- The browser keeps read access, and engineers can still record an override on a check.

-- 1. Lock engine output tables against direct writes from the browser.
do $$
declare t text;
begin
  foreach t in array array['designs', 'design_arrays', 'design_strings', 'design_checks', 'boms'] loop
    execute format('drop policy if exists %1$s_staff_insert on public.%1$I', t);
    execute format('drop policy if exists %1$s_staff_delete on public.%1$I', t);
    execute format('revoke insert, delete on public.%1$I from authenticated', t);
  end loop;
  foreach t in array array['design_arrays', 'design_strings', 'boms'] loop
    execute format('drop policy if exists %1$s_staff_update on public.%1$I', t);
    execute format('revoke update on public.%1$I from authenticated', t);
  end loop;
end $$;

-- Checks: only the override columns can be changed from the browser (guarded by guard_check_override).
revoke update on public.design_checks from authenticated;
grant update (overridden_by, override_reason, overridden_at) on public.design_checks to authenticated;

-- Designs: the browser may move status along (draft → quoted …); inputs and results stay server-written.
revoke update on public.designs from authenticated;
grant update (status) on public.designs to authenticated;

-- 2. Save a whole Good/Better/Best set in one transaction. Called by the Edge Function with the
--    service role after it has checked the caller's company and role. Previous drafts for the same
--    client and site are replaced; designs that already have a quote are archived instead.
--    An engineer override carries over when the same check fails again with the same value.
create or replace function public.save_design_bundle(p_company_id uuid, p_user_id uuid, p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_client uuid := (p->>'client_id')::uuid;
  v_site   uuid := (p->>'site_id')::uuid;
  d jsonb; x jsonb;
  v_design uuid; v_bom uuid;
  v_ids jsonb := '{}'::jsonb;
  v_old uuid[];
  v_item uuid;
  v_missing text;
begin
  if not exists (select 1 from clients where id = v_client and company_id = p_company_id) then
    raise exception 'client % not found in this company', v_client;
  end if;
  if not exists (select 1 from sites where id = v_site and client_id = v_client and company_id = p_company_id) then
    raise exception 'site % not found for this client', v_site;
  end if;

  -- Every engine catalog id must resolve (shared rows or this company's own rows).
  select string_agg(k, ', ') into v_missing from (
    select distinct k from (
      select d2->>'inverter_key' as k from jsonb_array_elements(p->'designs') d2
      union all select d2->>'battery_key' from jsonb_array_elements(p->'designs') d2
      union all select a->>'panel_key' from jsonb_array_elements(p->'designs') d2, jsonb_array_elements(d2->'arrays') a
    ) keys
    where k is not null and not exists (
      select 1 from catalog_items c where c.engine_key = keys.k and (c.company_id is null or c.company_id = p_company_id))
  ) m;
  if v_missing is not null then
    raise exception 'catalog items missing for engine ids: %', v_missing;
  end if;

  -- Surfaces must belong to the site.
  if exists (
    select 1 from jsonb_array_elements(p->'designs') d2, jsonb_array_elements(d2->'arrays') a
    where not exists (select 1 from surfaces s where s.id = (a->>'surface_id')::uuid and s.site_id = v_site)
  ) then
    raise exception 'design uses a surface that is not on this site';
  end if;

  -- Keep the overrides of the drafts being replaced.
  create temp table if not exists _prev_overrides (option_label option_label, check_code text, value text,
    overridden_by uuid, override_reason text, overridden_at timestamptz) on commit drop;
  delete from _prev_overrides where true;  -- Supabase's safeupdate refuses DELETE without WHERE
  select array_agg(id) into v_old from designs
    where client_id = v_client and site_id = v_site and company_id = p_company_id and status in ('draft', 'checked');
  insert into _prev_overrides
    select dz.option_label, c.check_code, c.value, c.overridden_by, c.override_reason, c.overridden_at
    from design_checks c join designs dz on dz.id = c.design_id
    where c.design_id = any(coalesce(v_old, '{}')) and c.overridden_by is not null;

  update designs set status = 'archived'
    where id = any(coalesce(v_old, '{}')) and exists (select 1 from quotes q where q.design_id = designs.id);
  delete from designs
    where id = any(coalesce(v_old, '{}')) and not exists (select 1 from quotes q where q.design_id = designs.id);

  for d in select * from jsonb_array_elements(p->'designs') loop
    insert into designs (company_id, client_id, site_id, option_label, assumptions, inverter_id, battery_id,
                         battery_count, results, engine_version, status, created_by)
    values (p_company_id, v_client, v_site, (d->>'option_label')::option_label, d->'assumptions',
            (select id from catalog_items where engine_key = d->>'inverter_key' and (company_id is null or company_id = p_company_id)
               order by company_id nulls last limit 1),
            (select id from catalog_items where engine_key = d->>'battery_key' and (company_id is null or company_id = p_company_id)
               order by company_id nulls last limit 1),
            (d->>'battery_count')::int, d->'results', p->>'engine_version',
            case when exists (select 1 from jsonb_array_elements(d->'checks') c where c->>'status' = 'fail') then 'draft' else 'checked' end::design_status,
            p_user_id)
    returning id into v_design;
    v_ids := v_ids || jsonb_build_object(d->>'option_label', v_design);

    for x in select * from jsonb_array_elements(d->'arrays') loop
      insert into design_arrays (company_id, design_id, surface_id, panel_id, count)
      values (p_company_id, v_design, (x->>'surface_id')::uuid,
              (select id from catalog_items where engine_key = x->>'panel_key' and (company_id is null or company_id = p_company_id)
                 order by company_id nulls last limit 1),
              (x->>'count')::int);
    end loop;

    for x in select * from jsonb_array_elements(d->'strings') loop
      insert into design_strings (company_id, design_id, surface_id, mppt, input, series_count, parallel_count, voc, isc)
      values (p_company_id, v_design, (x->>'surface_id')::uuid, (x->>'mppt')::int, (x->>'input')::int,
              (x->>'series_count')::int, (x->>'parallel_count')::int, (x->>'voc')::numeric, (x->>'isc')::numeric);
    end loop;

    for x in select * from jsonb_array_elements(d->'checks') loop
      insert into design_checks (company_id, design_id, check_code, status, value, "limit", message,
                                 overridden_by, override_reason, overridden_at)
      select p_company_id, v_design, x->>'check_code', (x->>'status')::check_status, x->>'value', x->>'limit', x->>'message',
             po.overridden_by, po.override_reason, po.overridden_at
      from (select 1) one
      left join _prev_overrides po
        on (x->>'status') = 'fail' and po.option_label = (d->>'option_label')::option_label
       and po.check_code = x->>'check_code' and po.value is not distinct from x->>'value';
    end loop;

    insert into boms (company_id, design_id) values (p_company_id, v_design) returning id into v_bom;
    for x in select * from jsonb_array_elements(d->'bom_lines') loop
      v_item := (select id from catalog_items where engine_key = x->>'item_key' and (company_id is null or company_id = p_company_id)
                   order by company_id nulls last limit 1);
      insert into bom_lines (company_id, bom_id, catalog_item_id, description, section, qty, unit_price, supplier_id,
                             price_date, source, sort_order)
      values (p_company_id, v_bom, v_item, x->>'description', (x->>'section')::bom_section, (x->>'qty')::numeric,
              (x->>'unit_price')::numeric,
              (select id from suppliers where name = x->>'supplier_name' and (company_id is null or company_id = p_company_id)
                 order by company_id nulls last limit 1),
              (x->>'price_date')::date, (x->>'source')::line_source, (x->>'sort_order')::int);
    end loop;
  end loop;

  return v_ids;
end $$;

revoke all on function public.save_design_bundle(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_design_bundle(uuid, uuid, jsonb) to service_role;

-- 3. Phase 1 lite layout: how many panels fit in one mounting row on this surface (drives the mounting BOM).
alter table public.surfaces add column panels_per_row integer not null default 7 check (panels_per_row > 0);

-- 4. First sign-in: a user with no company starts one and becomes its owner.
--    (Adding colleagues to an existing company stays with the owner, via profiles.)
create or replace function public.start_company(p_name text, p_full_name text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_company uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from profiles where user_id = auth.uid()) then
    raise exception 'You already belong to a company';
  end if;
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'Company name is required'; end if;
  insert into companies (name) values (trim(p_name)) returning id into v_company;
  insert into profiles (user_id, company_id, role, full_name) values (auth.uid(), v_company, 'owner', nullif(trim(p_full_name), ''));
  return v_company;
end $$;
revoke all on function public.start_company(text, text) from public, anon;
grant execute on function public.start_company(text, text) to authenticated;
