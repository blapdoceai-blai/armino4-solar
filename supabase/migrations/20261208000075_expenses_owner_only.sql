-- 8 Dec 2026: Expenses tracker money views are for the company OWNER only (Billy).
-- Budgets, schedule, the budget log, the dashboard summary, everyone's receipts and the disciplines
-- editor: owner only. Engineers, sales and crew scan receipts and see only the receipts they entered.
-- Portal clients and other companies: nothing (unchanged).
--
-- RE-RUNNABLE. Ends with a verification select.

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select public.current_role_is('owner')
$$;
revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

drop policy if exists expense_plans_editor on public.expense_plans;
drop policy if exists expense_plans_owner on public.expense_plans;
create policy expense_plans_owner on public.expense_plans for all to authenticated
  using (company_id = public.current_company_id() and public.is_owner())
  with check (company_id = public.current_company_id() and public.is_owner());

drop policy if exists expense_disciplines_insert on public.expense_disciplines;
drop policy if exists expense_disciplines_update on public.expense_disciplines;
drop policy if exists expense_disciplines_delete on public.expense_disciplines;
create policy expense_disciplines_insert on public.expense_disciplines for insert to authenticated
  with check (company_id = public.current_company_id() and public.is_owner());
create policy expense_disciplines_update on public.expense_disciplines for update to authenticated
  using (company_id = public.current_company_id() and public.is_owner())
  with check (company_id = public.current_company_id() and public.is_owner());
create policy expense_disciplines_delete on public.expense_disciplines for delete to authenticated
  using (company_id = public.current_company_id() and public.is_owner());

drop policy if exists expense_budgets_editor on public.expense_budgets;
drop policy if exists expense_budgets_owner on public.expense_budgets;
create policy expense_budgets_owner on public.expense_budgets for all to authenticated
  using (company_id = public.current_company_id() and public.is_owner())
  with check (company_id = public.current_company_id() and public.is_owner());

drop policy if exists expense_budget_changes_select on public.expense_budget_changes;
create policy expense_budget_changes_select on public.expense_budget_changes for select to authenticated
  using (company_id = public.current_company_id() and public.is_owner());

do $$
declare t text;
begin
  foreach t in array array['expense_receipts', 'expense_items'] loop
    execute format('drop policy if exists %1$s_select on public.%1$I', t);
    execute format('drop policy if exists %1$s_update on public.%1$I', t);
    execute format('drop policy if exists %1$s_delete on public.%1$I', t);
    execute format($f$create policy %1$s_select on public.%1$I for select to authenticated
                      using (company_id = public.current_company_id()
                             and (public.is_owner() or (public.is_staff() and created_by = auth.uid())))$f$, t);
    execute format($f$create policy %1$s_update on public.%1$I for update to authenticated
                      using (company_id = public.current_company_id()
                             and (public.is_owner() or (public.is_staff() and created_by = auth.uid())))
                      with check (company_id = public.current_company_id()
                             and (public.is_owner() or (public.is_staff() and created_by = auth.uid())))$f$, t);
    execute format($f$create policy %1$s_delete on public.%1$I for delete to authenticated
                      using (company_id = public.current_company_id()
                             and (public.is_owner() or (public.is_staff() and created_by = auth.uid())))$f$, t);
  end loop;
end $$;

drop policy if exists expense_learned_delete on public.expense_learned;
create policy expense_learned_delete on public.expense_learned for delete to authenticated
  using (company_id = public.current_company_id() and public.is_owner());

create or replace function public.expense_summary(p_client uuid)
returns table (discipline_id uuid, name text, sort integer, active boolean,
               budget_php numeric, spent_php numeric, remaining_php numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_company uuid := public.current_company_id();
begin
  if auth.uid() is null or v_company is null or not public.is_owner() then
    raise exception 'Only the owner can see budgets';
  end if;
  if not exists (select 1 from clients c where c.id = p_client and c.company_id = v_company) then
    raise exception 'Project not found';
  end if;
  return query
    select d.id, d.name, d.sort, d.active,
           coalesce(b.budget_php, 0)::numeric,
           coalesce(s.spent, 0)::numeric,
           (coalesce(b.budget_php, 0) - coalesce(s.spent, 0))::numeric
    from expense_disciplines d
    left join expense_budgets b on b.discipline_id = d.id and b.client_id = p_client
    left join (select i.discipline_id, sum(i.amount_php) as spent
               from expense_items i where i.client_id = p_client group by i.discipline_id) s
      on s.discipline_id = d.id
    where d.company_id = v_company
      and (d.active or b.budget_php is not null or s.spent is not null)
    order by d.sort, d.name;
end $$;

create or replace function public.expense_overview()
returns table (client_id uuid, client_name text, budget_php numeric, spent_php numeric, remaining_php numeric,
               receipts integer, last_receipt_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare v_company uuid := public.current_company_id();
begin
  if auth.uid() is null or v_company is null or not public.is_owner() then
    raise exception 'Only the owner can see budgets';
  end if;
  return query
    with b as (select eb.client_id, sum(eb.budget_php) as amt from expense_budgets eb
               where eb.company_id = v_company group by eb.client_id),
         s as (select ei.client_id, sum(ei.amount_php) as amt from expense_items ei
               where ei.company_id = v_company group by ei.client_id),
         r as (select er.client_id, count(*)::int as n, max(er.created_at) as last_at from expense_receipts er
               where er.company_id = v_company group by er.client_id)
    select c.id, c.name, coalesce(b.amt, 0)::numeric, coalesce(s.amt, 0)::numeric,
           (coalesce(b.amt, 0) - coalesce(s.amt, 0))::numeric, coalesce(r.n, 0), r.last_at
    from clients c
    left join b on b.client_id = c.id
    left join s on s.client_id = c.id
    left join r on r.client_id = c.id
    where c.company_id = v_company and (b.client_id is not null or r.client_id is not null)
    order by coalesce(r.last_at, now()) desc, c.name;
end $$;

drop policy if exists "read receipt images" on storage.objects;
drop policy if exists "delete receipt images" on storage.objects;
create policy "read receipt images" on storage.objects for select to authenticated
  using (bucket_id = 'receipt-images'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and (public.is_owner() or (public.is_staff() and owner = auth.uid())));
create policy "delete receipt images" on storage.objects for delete to authenticated
  using (bucket_id = 'receipt-images'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and (public.is_owner() or (public.is_staff() and owner = auth.uid())));

-- ---------------------------------------------------------------- check
-- Paste and run: every column should read true.
select
  exists (select 1 from pg_proc where proname = 'is_owner') as owner_check,
  exists (select 1 from pg_policies where tablename = 'expense_budgets' and policyname = 'expense_budgets_owner') as budgets_owner_only,
  not exists (select 1 from pg_policies where tablename = 'expense_budgets' and policyname = 'expense_budgets_editor') as old_policy_gone,
  exists (select 1 from pg_policies where tablename = 'expense_plans' and policyname = 'expense_plans_owner') as plans_owner_only;
