-- Expenses owner only (migration 75): applies twice; only the owner sees budgets, schedule, the summary and
-- everyone's receipts, and edits disciplines; engineers and sales scan and see only their own receipts.
\set ON_ERROR_STOP 1

\ir ../migrations/20261208000075_expenses_owner_only.sql

create or replace function public.t_expect_error(q text, label text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    raise notice 'ok   (blocked) %: %', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL %: expected an error but the statement succeeded', label;
end $$;
create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
grant execute on function public.t_expect_error(text, text), public.t_expect(boolean, text) to authenticated, anon, service_role;
select public.t_expect(true, 'migration 75 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A');
insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000002'), ('a0000000-0000-0000-0000-000000000003');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales'),
  ('a0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'engineer');
insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Project 1');

-- Migration 76 caps budgets at the approved quotation: give Project 1 a typed contract amount.
insert into public.expense_plans (client_id, company_id, contract_php)
  values ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 1000000);
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select count(*) from public.ensure_expense_disciplines();
insert into public.expense_budgets (client_id, discipline_id, budget_php)
select 'c0000000-0000-0000-0000-000000000001', id, 1000 from public.expense_disciplines where name = 'Parts';
insert into public.expense_plans (client_id, start_date, finish_date) values ('c0000000-0000-0000-0000-000000000001', '2026-12-01', '2026-12-31')
  on conflict (client_id) do update set start_date = excluded.start_date, finish_date = excluded.finish_date;
insert into public.expense_receipts (id, client_id, supplier) values ('e0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Owner shop');
select public.t_expect((select count(*) from public.expense_summary('c0000000-0000-0000-0000-000000000001')) = 10, 'owner sees the budget summary');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect((select count(*) from public.expense_budgets) + (select count(*) from public.expense_plans)
                     + (select count(*) from public.expense_budget_changes) = 0, 'sales sees no budgets, schedule or log');
select public.t_expect_error($q$select * from public.expense_summary('c0000000-0000-0000-0000-000000000001')$q$, 'sales budget summary');
select public.t_expect_error($q$select * from public.expense_overview()$q$, 'sales overview');
select public.t_expect((select count(*) from public.expense_receipts) = 0, 'sales does not see the owner''s receipts');
insert into public.expense_receipts (client_id, supplier) values ('c0000000-0000-0000-0000-000000000001', 'Sales shop');
select public.t_expect((select count(*) from public.expense_receipts) = 1, 'sales scans and sees their own receipt');
select public.t_expect_error($q$insert into public.expense_budgets (client_id, discipline_id, budget_php)
  select 'c0000000-0000-0000-0000-000000000001', id, 5 from public.expense_disciplines where name = 'Tools'$q$, 'sales sets a budget');
update public.expense_disciplines set name = 'X' where name = 'Tools';
select public.t_expect(exists (select 1 from public.expense_disciplines where name = 'Tools'), 'sales cannot rename disciplines');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
select public.t_expect((select count(*) from public.expense_budgets) + (select count(*) from public.expense_receipts) = 0, 'engineer sees no budgets and no one else''s receipts');
select public.t_expect_error($q$select * from public.expense_summary('c0000000-0000-0000-0000-000000000001')$q$, 'engineer budget summary');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.expense_receipts) = 2, 'owner sees everyone''s receipts');
reset role;
