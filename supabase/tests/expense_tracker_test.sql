-- Solar Construction Expenses Tracker (migration 74): applies twice; default disciplines are seeded once;
-- each project has its own budget; receipt items are deducted from their discipline's budget; a moved
-- item is remembered; deleting a receipt gives the money back; crew scan but see no budgets and only
-- their own receipts; portal clients and other companies see nothing; receipt images stay in the
-- company's folder.
\set ON_ERROR_STOP 1

\ir ../migrations/20261208000074_expense_tracker.sql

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
select public.t_expect(true, 'migration 74 applies twice without errors');

insert into public.companies (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000004'),
  ('a0000000-0000-0000-0000-000000000009'), ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'client'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');
insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Project 1'),
  ('c0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Project 2'),
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'Other company');

-- Migration 76 caps budgets at the approved quotation: give Project 1 a typed contract amount.
insert into public.expense_plans (client_id, company_id, contract_php)
  values ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 1000000);
set role authenticated;
-- ---------------------------------------------------------------- owner A
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.ensure_expense_disciplines()) = 10, '10 default disciplines seeded');
select public.t_expect((select count(*) from public.ensure_expense_disciplines()) = 10, 'seeding again adds nothing');
select public.t_expect((select string_agg(name, ',' order by sort) from public.expense_disciplines) =
  'Equipment,Accessories,Parts,Labor cost,Scaffolding,Contingency,Miscellaneous,Tools,Office supplies,Construction materials',
  'default disciplines in Billy''s order');
select public.t_expect((select subscopes[1] from public.expense_disciplines where name = 'Parts') = 'Protection devices', 'disciplines come with sub-scopes');

insert into public.expense_budgets (client_id, discipline_id, budget_php)
select 'c0000000-0000-0000-0000-000000000001', id, case name when 'Equipment' then 500000 when 'Parts' then 60000 end
from public.expense_disciplines where name in ('Equipment', 'Parts');
select public.t_expect((select sum(budget_php) from public.expense_summary('c0000000-0000-0000-0000-000000000001')) = 560000,
  'project 1 total budget ₱560,000');
select public.t_expect((select sum(budget_php) from public.expense_summary('c0000000-0000-0000-0000-000000000002')) = 0,
  'project 2 starts with its own empty budget');

insert into public.expense_receipts (id, client_id, image_path, supplier, doc_no, total_php)
values ('e0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001',
        'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-000000000001/r1.jpg', 'Hardware', 'SI-1', 13850);
insert into public.expense_items (receipt_id, discipline_id, description, amount_php, assigned_by, sub_scope, unit)
select 'e0000000-0000-0000-0000-000000000001', d.id, x.descr, x.amt, 'keyword', d.subscopes[1], 'pcs'
from (values ('THHN 5.5mm² wire 1 box', 4500, 'Parts'), ('Circuit breaker 2P 63A', 1850, 'Parts'),
             ('Scaffolding rental 5 days', 7500, 'Scaffolding')) x(descr, amt, disc)
join public.expense_disciplines d on d.name = x.disc;

select public.t_expect((select remaining_php from public.expense_summary('c0000000-0000-0000-0000-000000000001') where name = 'Parts') = 53650,
  'Parts: ₱60,000 − ₱4,500 − ₱1,850 = ₱53,650 remaining');
select public.t_expect((select remaining_php from public.expense_summary('c0000000-0000-0000-0000-000000000001') where name = 'Scaffolding') = -7500,
  'Scaffolding with no budget shows ₱7,500 over');
select public.t_expect((select client_id from public.expense_items limit 1) = 'c0000000-0000-0000-0000-000000000001',
  'items take the project of their receipt');

insert into public.expense_plans (client_id, start_date, finish_date) values ('c0000000-0000-0000-0000-000000000001', '2026-12-01', '2026-12-31')
  on conflict (client_id) do update set start_date = excluded.start_date, finish_date = excluded.finish_date;
select public.t_expect((select count(*) from public.expense_plans) = 1, 'owner sets the planned dates');

-- Moving an item remembers its text.
update public.expense_items set discipline_id = (select id from public.expense_disciplines where name = 'Construction materials')
where description = 'Circuit breaker 2P 63A';
select public.t_expect((select assigned_by from public.expense_items where description = 'Circuit breaker 2P 63A') = 'manual',
  'a moved item is marked manual');
select public.t_expect((select d.name from public.expense_learned l join public.expense_disciplines d on d.id = l.discipline_id
                        where l.item_key = 'circuit breaker 2p 63a') = 'Construction materials',
  'the moved item text is remembered for next time');

-- Budget changes are logged.
update public.expense_budgets set budget_php = 70000
where discipline_id = (select id from public.expense_disciplines where name = 'Parts');
select public.t_expect((select count(*) from public.expense_budget_changes) = 3, 'budget changes logged (2 new + 1 edit)');
select public.t_expect((select old_php from public.expense_budget_changes where new_php = 70000) = 60000, 'log keeps old → new');

select public.t_expect((select spent_php from public.expense_overview() where client_id = 'c0000000-0000-0000-0000-000000000001') = 13850,
  'overview: project 1 spent ₱13,850');

select public.t_expect_error($q$insert into public.expense_budgets (client_id, discipline_id, budget_php)
  values ('c0000000-0000-0000-0000-00000000000b', (select id from public.expense_disciplines limit 1), 1)$q$,
  'budget on another company''s project');
select public.t_expect_error($q$insert into public.expense_receipts (client_id, image_path)
  values ('c0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000/x/r.jpg')$q$,
  'receipt image outside the project folder');

-- ---------------------------------------------------------------- crew A
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect((select count(*) from public.expense_disciplines) = 10, 'crew sees the disciplines');
select public.t_expect((select count(*) from public.expense_budgets) + (select count(*) from public.expense_plans) = 0, 'crew sees no budgets or plans');
select public.t_expect((select count(*) from public.expense_receipts) = 0, 'crew does not see the owner''s receipts');
select public.t_expect_error($q$select * from public.expense_summary('c0000000-0000-0000-0000-000000000001')$q$, 'crew budget summary');
insert into public.expense_receipts (id, client_id, supplier, total_php)
values ('e0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000001', 'Gas station', 1000);
update public.expense_receipts set no_receipt = true, note = 'Lost slip', received_by = 'Crew lead' where id = 'e0000000-0000-0000-0000-000000000002';
select public.t_expect((select no_receipt from public.expense_receipts where id = 'e0000000-0000-0000-0000-000000000002'), 'crew records a no-receipt entry');
insert into public.expense_items (receipt_id, discipline_id, description, amount_php, assigned_by)
values ('e0000000-0000-0000-0000-000000000002', (select id from public.expense_disciplines where name = 'Miscellaneous'), 'Fuel', 1000, 'keyword');
select public.t_expect((select count(*) from public.expense_receipts) = 1, 'crew scans a receipt and sees their own');
update public.expense_disciplines set name = 'X' where name = 'Tools';
select public.t_expect(exists (select 1 from public.expense_disciplines where name = 'Tools'), 'crew cannot rename disciplines');
insert into storage.objects (bucket_id, name, owner)
values ('receipt-images', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-000000000001/crew.jpg', 'a0000000-0000-0000-0000-000000000004');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name, owner)
  values ('receipt-images', 'bbbbbbbb-0000-0000-0000-000000000000/c/x.jpg', 'a0000000-0000-0000-0000-000000000004')$q$,
  'crew uploads into another company''s folder');

-- ---------------------------------------------------------------- portal client A
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect((select count(*) from public.expense_receipts) + (select count(*) from public.expense_items)
                     + (select count(*) from public.expense_budgets) + (select count(*) from public.expense_disciplines) = 0,
  'portal client sees nothing');
select public.t_expect((select count(*) from storage.objects where bucket_id = 'receipt-images') = 0, 'portal client reads no receipt images');

-- ---------------------------------------------------------------- owner B
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.expense_receipts) + (select count(*) from public.expense_items)
                     + (select count(*) from public.expense_budgets) + (select count(*) from public.expense_learned) = 0,
  'other company sees nothing of company A');
select public.t_expect((select count(*) from storage.objects where bucket_id = 'receipt-images') = 0, 'other company reads no receipt images');
select public.t_expect_error($q$select * from public.expense_summary('c0000000-0000-0000-0000-000000000001')$q$, 'other company summary');

-- ---------------------------------------------------------------- owner A: delete gives the money back
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from storage.objects where bucket_id = 'receipt-images') = 1, 'owner reads crew receipt image');
delete from public.expense_receipts where id = 'e0000000-0000-0000-0000-000000000001';
select public.t_expect((select remaining_php from public.expense_summary('c0000000-0000-0000-0000-000000000001') where name = 'Parts') = 70000,
  'deleting the receipt restores the Parts budget');
select public.t_expect_error($q$delete from public.expense_disciplines where name = 'Miscellaneous'$q$, 'delete a discipline that has items');
reset role;
