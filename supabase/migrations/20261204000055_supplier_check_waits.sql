-- Migration 55 (2026-12-04): a supplier's "values match the datasheet" no longer clears the "specs not checked"
-- warning on its own. The supplier's check is recorded (who, when) and the specs stay UNVERIFIED until the
-- ARMINO4 team confirms them, so a wrong value never reaches a design on the supplier's word alone.
-- Only save_datasheet_specs changes (migration 50). Re-runnable.

create or replace function public.save_datasheet_specs(p_item uuid, p_reading jsonb, p_specs jsonb, p_problems jsonb, p_checked boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c catalog_items%rowtype;
  v_specs jsonb;
  v_bad text;
  v_team boolean := public.is_platform_admin();
  v_checked boolean := coalesce(p_checked, false);
  v_who text;
  v_today text := to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD');
  v_file text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.can_review_specs(p_item) then raise exception 'Product not found'; end if;
  select * into c from catalog_items where id = p_item for update;
  v_bad := public.spec_shape_problem(c.type, p_specs);
  if v_bad is not null then raise exception '%', v_bad; end if;
  if v_checked and exists (select 1 from jsonb_array_elements(coalesce(p_problems, '[]'::jsonb)) e where e ->> 'level' in ('missing', 'error')) then
    raise exception 'Fix the values marked in red before marking the specs checked';
  end if;
  v_who := case when v_team then 'the ARMINO4 team' else coalesce((select s.name from suppliers s where s.id = c.submitted_by_supplier), 'the supplier') end;
  v_file := coalesce(regexp_replace(c.datasheet_path, '^[^/]*/', ''), 'no file');
  -- Only the team's check counts for designs.
  v_specs := public.catalog_spec(p_item, p_specs, v_checked and v_team);
  update catalog_items set engine_key = v_specs ->> 'id', specs = v_specs, specs_reading = p_reading, specs_problems = coalesce(p_problems, '[]'::jsonb),
    specs_review = case when v_checked and v_team then 'checked' else 'unverified' end,
    specs_checked_by = case when v_checked then auth.uid() end,
    specs_checked_at = case when v_checked then now() end,
    specs_checked_as = case when v_checked then case when v_team then 'armino4' else 'supplier' end end,
    specs_source = case
      when v_checked and v_team then 'Checked against the datasheet (' || v_file || ') by ' || v_who || ' on ' || v_today
      when v_checked then 'Checked against the datasheet (' || v_file || ') by ' || v_who || ' on ' || v_today || '; waiting for the ARMINO4 team to confirm'
      else 'Typed in by ' || v_who || ' on ' || v_today || '; not checked yet' end,
    updated_at = now()
    where id = p_item;
  return v_specs;
end $$;

revoke all on function public.save_datasheet_specs(uuid, jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_datasheet_specs(uuid, jsonb, jsonb, jsonb, boolean) to authenticated;

select exists (select 1 from pg_proc where proname = 'save_datasheet_specs' and prosrc like '%waiting for the ARMINO4 team%') as supplier_check_waits;
