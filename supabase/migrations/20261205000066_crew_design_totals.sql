-- Migration 66 (5 Dec 2026): crew never get pesos from saved designs (Billy's call, 5 Dec 2026).
--
-- Migration 44 locked quotes, purchasing lists, supplier prices and proposals to owner/engineer/sales.
-- designs.results was left readable by every staff role, crew included, and it holds money:
--   bomTotalPhp, bomSectionTotals          what the company pays for the equipment
--   savings.monthlySavingPhp, paybackYears, exportCreditMonthlyPhp, selfUseSavingPhp
--   consumption.monthlyPhp                 the client's bill
--   inputs.bom_edits, inputs.bom_extra     typed unit prices and suppliers on the purchasing list
-- The old designs_portal_select also let a portal client read their design rows, cost totals included.
--
-- From now on:
--   * the designs table is read directly only by owner, engineer and sales (can_edit());
--   * everyone on staff reads saved designs through public.client_designs(client_id): owner/engineer/sales get
--     results as saved, crew get results with every peso amount taken out (public.design_results_no_money);
--   * portal clients read no design rows (their portal page and proposal link are served by Edge Functions).
-- Crew keep the saved equipment, strings, arrays and safety checks (design_arrays, design_strings,
-- design_checks are unchanged), the kWh/kWp numbers and the assumptions (Meralco rate included: a public tariff).
-- Edge Functions using the service role are unchanged. RE-RUNNABLE. Ends with a verification select.

-- ---------------------------------------------------------------- 1. results without money
-- Drops every key whose name contains "php" (any case) at any depth, plus the money keys that don't say so.
create or replace function public.design_results_no_money(r jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case
    when r is null then null
    when jsonb_typeof(r) = 'object' then coalesce((
      select jsonb_object_agg(k, public.design_results_no_money(v))
        from jsonb_each(r) e(k, v)
       where k !~* 'php'
         and k not in ('bomSectionTotals', 'paybackYears', 'bom_edits', 'bom_extra', 'price', 'prices', 'unitPrice', 'markup', 'markupPct')
    ), '{}'::jsonb)
    when jsonb_typeof(r) = 'array' then coalesce((
      select jsonb_agg(public.design_results_no_money(v) order by i) from jsonb_array_elements(r) with ordinality a(v, i)
    ), '[]'::jsonb)
    else r
  end
$$;

-- ---------------------------------------------------------------- 2. the read every staff role uses
create or replace function public.client_designs(p_client_id uuid)
returns table (
  id uuid, client_id uuid, site_id uuid, option_label public.option_label, status public.design_status,
  assumptions jsonb, results jsonb, inverter_id uuid, battery_id uuid, battery_count integer,
  engine_version text, created_at timestamptz, updated_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select d.id, d.client_id, d.site_id, d.option_label, d.status,
         d.assumptions,
         case when public.can_edit() then d.results else public.design_results_no_money(d.results) end,
         d.inverter_id, d.battery_id, d.battery_count, d.engine_version, d.created_at, d.updated_at
    from public.designs d
   where d.client_id = p_client_id
     and d.company_id = public.current_company_id()
     and public.is_staff()
$$;
revoke all on function public.client_designs(uuid) from public, anon;
grant execute on function public.client_designs(uuid) to authenticated;

-- ---------------------------------------------------------------- 3. direct reads: owner/engineer/sales only
drop policy if exists designs_staff_select on public.designs;
drop policy if exists designs_editor_select on public.designs;
create policy designs_editor_select on public.designs for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
drop policy if exists designs_portal_select on public.designs;

-- ---------------------------------------------------------------- 4. verification (all true)
select
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'designs'
              and policyname in ('designs_staff_select', 'designs_portal_select')) as designs_locked,
  exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'designs_editor_select') as editor_read_kept,
  exists (select 1 from pg_proc where proname = 'client_designs' and prosecdef) as client_designs_ready,
  public.design_results_no_money(
    '{"bomTotalPhp": 1, "bomSectionTotals": {"a": 1}, "offset": 0.9,
      "savings": {"monthlySavingPhp": 1, "paybackYears": 5, "shiftedKwhPerDay": 3},
      "consumption": {"monthlyPhp": 1, "monthlyKwh": 500},
      "inputs": {"panel_id": "ja-630", "bom_edits": {}, "bom_extra": {}}}'::jsonb)
    = '{"offset": 0.9, "savings": {"shiftedKwhPerDay": 3}, "consumption": {"monthlyKwh": 500}, "inputs": {"panel_id": "ja-630"}}'::jsonb
    as money_taken_out;
