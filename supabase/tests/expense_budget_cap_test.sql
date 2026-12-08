-- Expense budget cap (migration 76): applies twice; a project's total budget can't exceed the approved quotation
-- (signed proposal > Approved quote > typed contract amount); with none, budgets stay at zero.
\set ON_ERROR_STOP 1

\ir ../migrations/20261208000076_expense_budget_cap.sql

create or replace function public.t_expect_error(q text, label text) returns void language plpgsql as $$
begin
  begin
    set constraints all immediate;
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
select public.t_expect(true, 'migration 76 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A');
insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000002');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales');
insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Project with quote'),
  ('c0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Project quoted outside the app');
insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Good', '{}');
insert into public.quotes (id, company_id, design_id, status, total_php, quote_no, price_snapshot) values
  ('f0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001', 'sent', 500000, 'Q-1', '{}');

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select count(*) from public.ensure_expense_disciplines();

-- Only a sent quote: no cap yet.
select public.t_expect((select source from public.expense_cap('c0000000-0000-0000-0000-000000000001')) = 'none', 'a sent quote is not a cap');
select public.t_expect_error($q$insert into public.expense_budgets (client_id, discipline_id, budget_php)
  select 'c0000000-0000-0000-0000-000000000001', id, 1000 from public.expense_disciplines where name = 'Parts'$q$, 'budget before the quote is approved');

reset role;
update public.quotes set status = 'approved' where id = 'f0000000-0000-0000-0000-000000000001';
set role authenticated;
select public.t_expect((select cap_php from public.expense_cap('c0000000-0000-0000-0000-000000000001')) = 500000
                   and (select source from public.expense_cap('c0000000-0000-0000-0000-000000000001')) = 'approved', 'approved quote is the cap');

insert into public.expense_budgets (client_id, discipline_id, budget_php)
select 'c0000000-0000-0000-0000-000000000001', id, case name when 'Equipment' then 300000 when 'Parts' then 200000 else 0 end
from public.expense_disciplines;
select public.t_expect((select sum(budget_php) from public.expense_budgets) = 500000, 'budget equal to the quote saves');

select public.t_expect_error($q$update public.expense_budgets set budget_php = 1 where discipline_id =
  (select id from public.expense_disciplines where name = 'Tools')$q$, 'budget ₱1 over the quote');

-- Moving money between disciplines in one save works.
update public.expense_budgets b set budget_php = case d.name when 'Equipment' then 250000 when 'Tools' then 50000 else b.budget_php end
from public.expense_disciplines d where d.id = b.discipline_id and d.name in ('Equipment', 'Tools');
select public.t_expect((select sum(budget_php) from public.expense_budgets) = 500000, 'moving budget between disciplines');

-- Quoted outside the app: the typed contract amount is the cap.
select public.t_expect_error($q$insert into public.expense_budgets (client_id, discipline_id, budget_php)
  select 'c0000000-0000-0000-0000-000000000002', id, 10 from public.expense_disciplines where name = 'Parts'$q$, 'budget with no quotation at all');
insert into public.expense_plans (client_id, contract_php) values ('c0000000-0000-0000-0000-000000000002', 80000);
select public.t_expect((select source from public.expense_cap('c0000000-0000-0000-0000-000000000002')) = 'manual', 'typed contract amount is the cap');
insert into public.expense_budgets (client_id, discipline_id, budget_php)
select 'c0000000-0000-0000-0000-000000000002', id, 80000 from public.expense_disciplines where name = 'Labor cost';
select public.t_expect_error($q$update public.expense_plans set contract_php = 70000 where client_id = 'c0000000-0000-0000-0000-000000000002'$q$,
  'lowering the contract below the budget');

-- The typed amount is ignored once a quote is approved.
update public.expense_plans set contract_php = 999999 where client_id = 'c0000000-0000-0000-0000-000000000001';
select public.t_expect((select cap_php from public.expense_cap('c0000000-0000-0000-0000-000000000001')) = 500000, 'approved quote wins over a typed amount');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect_error($q$select * from public.expense_cap('c0000000-0000-0000-0000-000000000001')$q$, 'sales sees the cap');
select public.t_expect_error($q$select * from public.expense_cap_for('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001')$q$, 'calling the internal cap function');
reset role;
