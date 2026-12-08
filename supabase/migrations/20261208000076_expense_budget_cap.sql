-- 8 Dec 2026: a project's expense budget may not exceed its approved quotation (Billy).
--
-- The cap, in this order:
--   1. the total the client signed online (latest accepted/paid proposal),
--   2. else the latest quote marked Approved,
--   3. else an approved contract amount the owner types on the Budget page (for jobs quoted outside the app).
-- With no cap, budgets can't be set above zero. The check runs at the end of the save, so moving money
-- between disciplines in one save works.
--
-- RE-RUNNABLE. Ends with a verification select.

alter table public.expense_plans add column if not exists contract_php numeric(14,2)
  check (contract_php is null or (contract_php >= 0 and contract_php < 1e11));
comment on column public.expense_plans.contract_php is 'Approved contract amount typed by the owner; used only when the project has no signed proposal or Approved quote.';

drop function if exists public.expense_cap(uuid);
drop function if exists public.expense_cap_for(uuid, uuid);

-- Cap for one project, for any company member's trigger (no role check: it returns nothing secret to the caller).
create or replace function public.expense_cap_for(p_company uuid, p_client uuid)
returns table (cap_php numeric, source text, ref text, set_at timestamptz, quote_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  select p.accepted_total_php as amt, q.quote_no, p.signed_at, q.id as qid into r
  from proposals p left join quotes q on q.id = p.quote_id
  where p.client_id = p_client and p.company_id = p_company
    and p.status in ('accepted', 'paid') and p.signed_at is not null and p.accepted_total_php is not null
  order by p.signed_at desc limit 1;
  if r.amt is not null then
    return query select r.amt::numeric, 'signed'::text, r.quote_no::text, r.signed_at, r.qid; return;
  end if;

  select q.total_php as amt, q.quote_no, coalesce(q.approved_at, q.created_at) as at, q.id as qid into r
  from quotes q join designs d on d.id = q.design_id
  where d.client_id = p_client and q.company_id = p_company and q.status = 'approved' and q.total_php is not null
  order by coalesce(q.approved_at, q.created_at) desc limit 1;
  if r.amt is not null then
    return query select r.amt::numeric, 'approved'::text, r.quote_no::text, r.at, r.qid; return;
  end if;

  select ep.contract_php as amt, ep.updated_at as at into r
  from expense_plans ep where ep.client_id = p_client and ep.company_id = p_company;
  if r.amt is not null then
    return query select r.amt::numeric, 'manual'::text, null::text, r.at, null::uuid; return;
  end if;

  return query select null::numeric, 'none'::text, null::text, null::timestamptz, null::uuid;
end $$;
revoke all on function public.expense_cap_for(uuid, uuid) from public, anon, authenticated;

-- For the Budget page (owner only).
create or replace function public.expense_cap(p_client uuid)
returns table (cap_php numeric, source text, ref text, set_at timestamptz, quote_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare v_company uuid := public.current_company_id();
begin
  if auth.uid() is null or v_company is null or not public.is_owner() then
    raise exception 'Only the owner can see budgets';
  end if;
  if not exists (select 1 from clients c where c.id = p_client and c.company_id = v_company) then
    raise exception 'Project not found';
  end if;
  return query select * from public.expense_cap_for(v_company, p_client);
end $$;
revoke all on function public.expense_cap(uuid) from public, anon;
grant execute on function public.expense_cap(uuid) to authenticated;

-- The check, at commit.
create or replace function public.expense_budget_cap_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_total numeric;
  c record;
begin
  select coalesce(sum(b.budget_php), 0) into v_total
  from expense_budgets b where b.client_id = new.client_id;
  if v_total <= 0 then return null; end if;
  select * into c from public.expense_cap_for(new.company_id, new.client_id);
  if c.cap_php is null then
    raise exception 'Set the approved quotation first: approve this project''s quote, or type the approved contract amount on the Budget page.';
  end if;
  if v_total > c.cap_php then
    raise exception 'The budget (₱%) is more than the approved quotation (₱%) by ₱%. Lower some disciplines.',
      to_char(v_total, 'FM999,999,999,990.00'), to_char(c.cap_php, 'FM999,999,999,990.00'),
      to_char(v_total - c.cap_php, 'FM999,999,999,990.00');
  end if;
  return null;
end $$;

drop trigger if exists expense_budgets_cap on public.expense_budgets;
create constraint trigger expense_budgets_cap after insert or update on public.expense_budgets
  deferrable initially deferred for each row execute function public.expense_budget_cap_check();
drop trigger if exists expense_plans_cap on public.expense_plans;
create constraint trigger expense_plans_cap after insert or update of contract_php on public.expense_plans
  deferrable initially deferred for each row execute function public.expense_budget_cap_check();

-- ---------------------------------------------------------------- check
-- Paste and run: every column should read true.
select
  exists (select 1 from information_schema.columns where table_name = 'expense_plans' and column_name = 'contract_php') as contract_column,
  exists (select 1 from pg_proc where proname = 'expense_cap') as cap_function,
  exists (select 1 from pg_trigger where tgname = 'expense_budgets_cap') as budget_cap_check,
  exists (select 1 from pg_trigger where tgname = 'expense_plans_cap') as contract_cap_check;
