-- 8 Dec 2026: Solar Construction Expenses Tracker (module 11, doc 09 Rev C).
-- Each installation project (a client job) gets its own budget per discipline, entered by hand.
-- A scanned receipt is split into items; each item goes to a discipline and its amount is deducted
-- from that discipline's budget.
--
-- * expense_disciplines: the company's editable list (default 10: Equipment … Construction materials),
--   with keywords for auto-assignment. ensure_expense_disciplines() seeds the defaults once.
-- * expense_budgets: budget per project (client) per discipline; every change logged in
--   expense_budget_changes.
-- * expense_receipts / expense_items: the receipt (image in the private "receipt-images" bucket,
--   "<company>/<client>/...") and its items, each with a discipline and an amount.
-- * expense_learned: when someone moves an item to another discipline, the item text is remembered
--   so the next receipt with the same text goes there automatically.
-- * expense_plans: planned start/finish dates, for the cost-to-complete forecast.
-- * expense_summary(client) and expense_overview(): budget, spent, remaining.
--
-- Owner, engineer, sales: everything. Crew: scan receipts and see their own, no budgets.
-- Portal clients and other companies: nothing.
--
-- RE-RUNNABLE: pasting this file twice finishes cleanly. Ends with a verification select.

-- ---------------------------------------------------------------- 1. item key (same rule as apps/web/src/expenses.ts itemKey)
create or replace function public.expense_item_key(p text) returns text
language sql immutable set search_path = public as $$
  select btrim(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', ' ', 'g'))
$$;

-- ---------------------------------------------------------------- 2. tables
create table if not exists public.expense_disciplines (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 60),
  sort        integer not null default 0,
  keywords    text[] not null default '{}',
  subscopes   text[] not null default '{}',   -- suggested sub-scopes (free text also allowed)
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists expense_disciplines_name_uq on public.expense_disciplines (company_id, lower(btrim(name)));
comment on table public.expense_disciplines is 'Expense disciplines (categories) of a company, with keywords for auto-assigning receipt items.';

create table if not exists public.expense_budgets (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id      uuid not null references public.clients (id) on delete cascade,
  discipline_id  uuid not null references public.expense_disciplines (id) on delete restrict,
  budget_php     numeric(12,2) not null default 0 check (budget_php >= 0 and budget_php < 1e10),
  updated_by     uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at     timestamptz not null default now(),
  unique (client_id, discipline_id)
);
create index if not exists expense_budgets_company_idx on public.expense_budgets (company_id);
comment on table public.expense_budgets is 'Budget per installation project (client) per discipline. Owner/engineer/sales only.';

create table if not exists public.expense_budget_changes (
  id             bigint generated always as identity primary key,
  company_id     uuid not null references public.companies (id) on delete cascade,
  client_id      uuid not null references public.clients (id) on delete cascade,
  discipline_id  uuid not null references public.expense_disciplines (id) on delete cascade,
  old_php        numeric(12,2),
  new_php        numeric(12,2),
  changed_by     uuid references auth.users (id) on delete set null,
  changed_at     timestamptz not null default now()
);
create index if not exists expense_budget_changes_client_idx on public.expense_budget_changes (client_id);

create table if not exists public.expense_receipts (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id     uuid not null references public.clients (id) on delete cascade,
  image_path    text check (image_path is null or image_path like company_id::text || '/' || client_id::text || '/%'),
  supplier      text check (supplier is null or length(supplier) <= 160),
  supplier_tin  text check (supplier_tin is null or length(supplier_tin) <= 40),
  doc_no        text check (doc_no is null or length(doc_no) <= 60),
  doc_date      date,
  total_php     numeric(12,2) check (total_php is null or abs(total_php) < 1e10),
  vat_php       numeric(12,2) check (vat_php is null or abs(vat_php) < 1e10),
  ocr           jsonb,
  note          text check (note is null or length(note) <= 1000),
  no_receipt    boolean not null default false,   -- entered by hand to replace a lost receipt
  received_on   date,
  received_by   text check (received_by is null or length(received_by) <= 120),
  submitted_by  text check (submitted_by is null or length(submitted_by) <= 120),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists expense_receipts_client_idx on public.expense_receipts (client_id);
create index if not exists expense_receipts_company_idx on public.expense_receipts (company_id);
comment on table public.expense_receipts is 'Scanned (or hand-entered) receipts of an installation project.';

create table if not exists public.expense_items (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  receipt_id     uuid not null references public.expense_receipts (id) on delete cascade,
  client_id      uuid references public.clients (id) on delete cascade,   -- copied from the receipt
  discipline_id  uuid not null references public.expense_disciplines (id) on delete restrict,
  description    text not null check (length(btrim(description)) between 1 and 300),
  sub_scope      text check (sub_scope is null or length(sub_scope) <= 80),
  unit           text check (unit is null or length(unit) <= 20),
  qty            numeric(12,3) check (qty is null or qty > 0),
  unit_price_php numeric(12,2) check (unit_price_php is null or abs(unit_price_php) < 1e10),
  amount_php     numeric(12,2) not null check (abs(amount_php) < 1e10),     -- negative = discount line
  assigned_by    text not null default 'manual' check (assigned_by in ('learned', 'keyword', 'ai', 'fallback', 'manual')),
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists expense_items_receipt_idx on public.expense_items (receipt_id);
create index if not exists expense_items_client_idx on public.expense_items (client_id, discipline_id);
comment on table public.expense_items is 'Receipt items: amount deducted from the budget of their discipline.';

create table if not exists public.expense_learned (
  company_id     uuid not null references public.companies (id) on delete cascade,
  item_key       text not null check (length(item_key) between 1 and 300),
  discipline_id  uuid not null references public.expense_disciplines (id) on delete cascade,
  updated_at     timestamptz not null default now(),
  primary key (company_id, item_key)
);
comment on table public.expense_learned is 'Item text → discipline, remembered when a user moves an item. Written only by trigger.';

create table if not exists public.expense_plans (
  client_id    uuid primary key references public.clients (id) on delete cascade,
  company_id   uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  start_date   date,
  finish_date  date,
  updated_at   timestamptz not null default now(),
  check (finish_date is null or start_date is null or finish_date >= start_date)
);
comment on table public.expense_plans is 'Planned start and finish of an installation project, for the cost-to-complete forecast.';

-- ---------------------------------------------------------------- 3. triggers
drop trigger if exists expense_plans_client on public.expense_plans;
create trigger expense_plans_client before insert or update on public.expense_plans
  for each row execute function public.assert_same_company('clients', 'client_id');
drop trigger if exists expense_budgets_client on public.expense_budgets;
create trigger expense_budgets_client before insert or update on public.expense_budgets
  for each row execute function public.assert_same_company('clients', 'client_id');
drop trigger if exists expense_budgets_discipline on public.expense_budgets;
create trigger expense_budgets_discipline before insert or update on public.expense_budgets
  for each row execute function public.assert_same_company('expense_disciplines', 'discipline_id');
drop trigger if exists expense_receipts_client on public.expense_receipts;
create trigger expense_receipts_client before insert or update on public.expense_receipts
  for each row execute function public.assert_same_company('clients', 'client_id');
drop trigger if exists expense_items_receipt on public.expense_items;
create trigger expense_items_receipt before insert or update on public.expense_items
  for each row execute function public.assert_same_company('expense_receipts', 'receipt_id');
drop trigger if exists expense_items_discipline on public.expense_items;
create trigger expense_items_discipline before insert or update on public.expense_items
  for each row execute function public.assert_same_company('expense_disciplines', 'discipline_id');

-- Budget: stamp who/when and log the change.
create or replace function public.expense_budget_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.budget_php is not distinct from old.budget_php then
    return new;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  insert into expense_budget_changes (company_id, client_id, discipline_id, old_php, new_php, changed_by)
  values (new.company_id, new.client_id, new.discipline_id,
          case when tg_op = 'UPDATE' then old.budget_php end, new.budget_php, auth.uid());
  return new;
end $$;
drop trigger if exists expense_budgets_log on public.expense_budgets;
create trigger expense_budgets_log before insert or update on public.expense_budgets
  for each row execute function public.expense_budget_log();

-- Items: client comes from the receipt; a manual choice is remembered for next time.
create or replace function public.expense_item_prepare() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_key text;
begin
  select r.client_id into new.client_id from expense_receipts r where r.id = new.receipt_id;
  if tg_op = 'UPDATE' and new.discipline_id is distinct from old.discipline_id then
    new.assigned_by := 'manual';
  end if;
  if new.assigned_by = 'manual' then
    v_key := public.expense_item_key(new.description);
    if v_key <> '' then
      insert into expense_learned (company_id, item_key, discipline_id)
      values (new.company_id, left(v_key, 300), new.discipline_id)
      on conflict (company_id, item_key) do update set discipline_id = excluded.discipline_id, updated_at = now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists expense_items_prepare on public.expense_items;
create trigger expense_items_prepare before insert or update on public.expense_items
  for each row execute function public.expense_item_prepare();

-- ---------------------------------------------------------------- 4. access
alter table public.expense_disciplines enable row level security;
alter table public.expense_budgets enable row level security;
alter table public.expense_budget_changes enable row level security;
alter table public.expense_receipts enable row level security;
alter table public.expense_items enable row level security;
alter table public.expense_learned enable row level security;
alter table public.expense_plans enable row level security;

drop policy if exists expense_plans_editor on public.expense_plans;
create policy expense_plans_editor on public.expense_plans for all to authenticated
  using (company_id = public.current_company_id() and public.can_edit())
  with check (company_id = public.current_company_id() and public.can_edit());

drop policy if exists expense_disciplines_select on public.expense_disciplines;
drop policy if exists expense_disciplines_insert on public.expense_disciplines;
drop policy if exists expense_disciplines_update on public.expense_disciplines;
drop policy if exists expense_disciplines_delete on public.expense_disciplines;
create policy expense_disciplines_select on public.expense_disciplines for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy expense_disciplines_insert on public.expense_disciplines for insert to authenticated
  with check (company_id = public.current_company_id() and public.can_edit());
create policy expense_disciplines_update on public.expense_disciplines for update to authenticated
  using (company_id = public.current_company_id() and public.can_edit())
  with check (company_id = public.current_company_id() and public.can_edit());
create policy expense_disciplines_delete on public.expense_disciplines for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());

drop policy if exists expense_budgets_editor on public.expense_budgets;
create policy expense_budgets_editor on public.expense_budgets for all to authenticated
  using (company_id = public.current_company_id() and public.can_edit())
  with check (company_id = public.current_company_id() and public.can_edit());

drop policy if exists expense_budget_changes_select on public.expense_budget_changes;
create policy expense_budget_changes_select on public.expense_budget_changes for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit());

do $$
declare t text;
begin
  foreach t in array array['expense_receipts', 'expense_items'] loop
    execute format('drop policy if exists %1$s_select on public.%1$I', t);
    execute format('drop policy if exists %1$s_insert on public.%1$I', t);
    execute format('drop policy if exists %1$s_update on public.%1$I', t);
    execute format('drop policy if exists %1$s_delete on public.%1$I', t);
    execute format($f$create policy %1$s_select on public.%1$I for select to authenticated
                      using (company_id = public.current_company_id()
                             and (public.can_edit() or (public.is_staff() and created_by = auth.uid())))$f$, t);
    execute format($f$create policy %1$s_insert on public.%1$I for insert to authenticated
                      with check (company_id = public.current_company_id() and public.is_staff()
                                  and created_by = auth.uid())$f$, t);
    execute format($f$create policy %1$s_update on public.%1$I for update to authenticated
                      using (company_id = public.current_company_id()
                             and (public.can_edit() or (public.is_staff() and created_by = auth.uid())))
                      with check (company_id = public.current_company_id()
                             and (public.can_edit() or (public.is_staff() and created_by = auth.uid())))$f$, t);
    execute format($f$create policy %1$s_delete on public.%1$I for delete to authenticated
                      using (company_id = public.current_company_id()
                             and (public.can_edit() or (public.is_staff() and created_by = auth.uid())))$f$, t);
  end loop;
end $$;

drop policy if exists expense_learned_select on public.expense_learned;
drop policy if exists expense_learned_delete on public.expense_learned;
create policy expense_learned_select on public.expense_learned for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy expense_learned_delete on public.expense_learned for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());

revoke all on public.expense_disciplines, public.expense_budgets, public.expense_budget_changes,
              public.expense_receipts, public.expense_items, public.expense_learned, public.expense_plans from anon;
grant select, insert, update, delete on public.expense_disciplines, public.expense_budgets,
      public.expense_receipts, public.expense_items, public.expense_plans to authenticated;
grant select on public.expense_budget_changes to authenticated;
grant select, delete on public.expense_learned to authenticated;
grant all on public.expense_disciplines, public.expense_budgets, public.expense_budget_changes,
      public.expense_receipts, public.expense_items, public.expense_learned, public.expense_plans to service_role;

-- ---------------------------------------------------------------- 5. default disciplines
create or replace function public.ensure_expense_disciplines()
returns setof public.expense_disciplines
language plpgsql security definer set search_path = public as $$
declare v_company uuid := public.current_company_id();
begin
  if auth.uid() is null or v_company is null or not public.is_staff() then
    raise exception 'Sign in first';
  end if;
  if not exists (select 1 from expense_disciplines d where d.company_id = v_company) then
    insert into expense_disciplines (company_id, name, sort, keywords, subscopes) values
      (v_company, 'Equipment', 1, array['panel', 'module', 'inverter', 'battery', 'lifepo4', 'smart meter', 'meter', 'ct'],
       array['PV modules', 'Inverter', 'Battery', 'Metering & monitoring']),
      (v_company, 'Accessories', 2, array['rail', 'clamp', 'l foot', 'l-foot', 'mc4', 'connector', 'dongle', 'wifi', 'label', 'end cap', 'splice'],
       array['Mounting system', 'Connectors', 'Monitoring', 'Labels & signage']),
      (v_company, 'Parts', 3, array['breaker', 'mcb', 'mccb', 'fuse', 'spd', 'surge', 'isolator', 'ats', 'enclosure', 'box', 'busbar', 'lug', 'terminal', 'wire', 'thhn', 'cable', 'pv cable', 'ground rod', 'earth'],
       array['Protection devices', 'Wires & cables', 'Earthing', 'Enclosures & panels']),
      (v_company, 'Labor cost', 4, array['labor', 'labour', 'wage', 'salary', 'manpower', 'electrician', 'helper', 'installer fee', 'payroll'],
       array['Installation crew', 'Electrician', 'Helpers', 'Subcontractor']),
      (v_company, 'Scaffolding', 5, array['scaffold', 'scaffolding', 'rental', 'rent', 'hauling', 'delivery', 'ladder'],
       array['Scaffold rental', 'Ladders & lifts', 'Hauling & delivery']),
      (v_company, 'Contingency', 6, array['contingency', 'repair', 'rework', 're-work'],
       array['Roof repair', 'Re-work', 'Unforeseen']),
      (v_company, 'Miscellaneous', 7, array['meal', 'food', 'water', 'snack', 'parking', 'toll', 'fare', 'gas', 'fuel'],
       array['Meals & water', 'Transport & fuel', 'Fees']),
      (v_company, 'Tools', 8, array['drill', 'bit', 'crimper', 'crimping', 'tester', 'multimeter', 'clamp meter', 'grinder', 'disc', 'screwdriver', 'wrench', 'pliers', 'tool'],
       array['Hand tools', 'Power tools', 'Testers & meters', 'Consumables']),
      (v_company, 'Office supplies', 9, array['bond paper', 'paper', 'ink', 'toner', 'folder', 'printing', 'photocopy', 'xerox', 'pen', 'envelope', 'notary', 'courier'],
       array['Printing & copies', 'Permit documents', 'Courier']),
      (v_company, 'Construction materials', 10, array['conduit', 'pvc', 'imc', 'emt', 'elbow', 'coupling', 'fitting', 'cement', 'sand', 'gravel', 'bolt', 'nut', 'anchor', 'screw', 'sealant', 'silicone', 'steel', 'angle bar', 'c purlin', 'paint', 'lumber', 'plywood', 'tube'],
       array['Conduit & fittings', 'Structural steel', 'Fasteners & sealant', 'Civil works'])
    on conflict do nothing;
  end if;
  return query select * from expense_disciplines d where d.company_id = v_company order by d.sort, d.name;
end $$;

-- ---------------------------------------------------------------- 6. budget vs spent
create or replace function public.expense_summary(p_client uuid)
returns table (discipline_id uuid, name text, sort integer, active boolean,
               budget_php numeric, spent_php numeric, remaining_php numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_company uuid := public.current_company_id();
begin
  if auth.uid() is null or v_company is null or not public.can_edit() then
    raise exception 'Only the owner, engineers and sales can see budgets';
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
  if auth.uid() is null or v_company is null or not public.can_edit() then
    raise exception 'Only the owner, engineers and sales can see budgets';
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

revoke all on function public.ensure_expense_disciplines(), public.expense_summary(uuid), public.expense_overview() from public, anon;
grant execute on function public.ensure_expense_disciplines(), public.expense_summary(uuid), public.expense_overview() to authenticated;
grant execute on function public.expense_item_key(text) to authenticated;

-- ---------------------------------------------------------------- 7. receipt images
insert into storage.buckets (id, name, public, file_size_limit)
values ('receipt-images', 'receipt-images', false, 10485760)   -- 10 MB per file
on conflict (id) do nothing;

drop policy if exists "read receipt images" on storage.objects;
drop policy if exists "upload receipt images" on storage.objects;
drop policy if exists "delete receipt images" on storage.objects;
create policy "read receipt images" on storage.objects for select to authenticated
  using (bucket_id = 'receipt-images'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and (public.can_edit() or (public.is_staff() and owner = auth.uid())));
create policy "upload receipt images" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipt-images'
              and (storage.foldername(name))[1] = public.current_company_id()::text
              and public.is_staff());
create policy "delete receipt images" on storage.objects for delete to authenticated
  using (bucket_id = 'receipt-images'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and (public.can_edit() or (public.is_staff() and owner = auth.uid())));

-- ---------------------------------------------------------------- check
-- Paste and run: every column should read true.
select
  to_regclass('public.expense_disciplines') is not null as disciplines_table,
  to_regclass('public.expense_budgets') is not null     as budgets_table,
  to_regclass('public.expense_receipts') is not null    as receipts_table,
  to_regclass('public.expense_items') is not null       as items_table,
  exists (select 1 from storage.buckets where id = 'receipt-images') as receipt_bucket,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.expense_disciplines'::regclass, 'public.expense_budgets'::regclass,
                  'public.expense_budget_changes'::regclass, 'public.expense_receipts'::regclass,
                  'public.expense_items'::regclass, 'public.expense_learned'::regclass,
                  'public.expense_plans'::regclass)) as rls_on;
