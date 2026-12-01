-- 2 Dec 2026 (Phase 3, doc 01 module 11): after-sales per client.
--
-- Warranties (panels, inverter, battery, workmanship, others) with serial numbers and years, starting
-- on the commissioning date from the Installation tab; maintenance tasks with how often they repeat and
-- a log of each visit; service tickets with status, photos and the resolution.
--
-- Default warranty years (from datasheets) and the maintenance plan live in the web app
-- (apps/web/src/aftersales.ts); the database keeps what the installer confirmed and did.
--
-- RE-RUNNABLE: every statement checks before it creates, so pasting this file twice (or after a
-- partial run) finishes cleanly. Staff (crew included) record visits, tickets and photos; only owner,
-- engineer and sales delete a warranty, task or ticket. Photos go in the install-photos bucket from
-- migration 28, under <company>/<client>/service/.

-- ---------------------------------------------------------------- types
do $$ begin
  create type public.ticket_status as enum ('open', 'scheduled', 'in_progress', 'waiting_parts', 'resolved', 'closed');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.ticket_priority as enum ('low', 'normal', 'urgent');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- tables
create table if not exists public.aftersales_warranties (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id          uuid not null references public.clients (id) on delete cascade,
  code               text not null check (code ~ '^[a-z0-9_]{2,40}$'),       -- panels, inverter, battery, workmanship, other_<n>
  label              text not null check (length(label) between 1 and 120),
  product            text check (product is null or length(product) <= 300),   -- brand and model
  serials            text check (serials is null or length(serials) <= 4000),  -- one per line
  start_on           date,                                                     -- blank = commissioning date
  product_years      numeric(4,1) check (product_years is null or (product_years >= 0 and product_years <= 50)),
  performance_years  numeric(4,1) check (performance_years is null or (performance_years >= 0 and performance_years <= 50)),
  registered_on      date,                                                     -- registered with the maker
  notes              text check (notes is null or length(notes) <= 2000),
  updated_by         uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at         timestamptz not null default now(),
  unique (client_id, code)
);
create index if not exists aftersales_warranties_company_idx on public.aftersales_warranties (company_id);

create table if not exists public.aftersales_tasks (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id     uuid not null references public.clients (id) on delete cascade,
  code          text not null check (code ~ '^[a-z0-9_]{2,40}$'),            -- task code from the app
  every_months  integer not null check (every_months between 1 and 60),
  enabled       boolean not null default true,
  notes         text check (notes is null or length(notes) <= 1000),
  updated_by    uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at    timestamptz not null default now(),
  unique (client_id, code)
);
create index if not exists aftersales_tasks_company_idx on public.aftersales_tasks (company_id);

create table if not exists public.aftersales_visits (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id    uuid not null references public.clients (id) on delete cascade,
  task_code    text not null check (task_code ~ '^[a-z0-9_]{2,40}$'),
  done_on      date not null,
  done_by      text check (done_by is null or length(done_by) <= 120),
  notes        text check (notes is null or length(notes) <= 2000),
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists aftersales_visits_company_idx on public.aftersales_visits (company_id);
create index if not exists aftersales_visits_client_idx on public.aftersales_visits (client_id, task_code, done_on desc);

create table if not exists public.service_tickets (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id       uuid not null references public.clients (id) on delete cascade,
  title           text not null check (length(title) between 2 and 200),
  category        text not null default 'other' check (category ~ '^[a-z_]{2,30}$'),
  priority        public.ticket_priority not null default 'normal',
  status          public.ticket_status not null default 'open',
  description     text check (description is null or length(description) <= 4000),
  reported_on     date not null default current_date,
  reported_by     text check (reported_by is null or length(reported_by) <= 120),
  visit_on        date,
  assigned_to     text check (assigned_to is null or length(assigned_to) <= 120),
  warranty_code   text check (warranty_code is null or warranty_code ~ '^[a-z0-9_]{2,40}$'),  -- warranty claimed
  resolution      text check (resolution is null or length(resolution) <= 4000),
  resolved_on     date,
  cost_php        numeric(12,2) check (cost_php is null or cost_php >= 0),
  chargeable      boolean not null default false,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by      uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  check (resolved_on is null or resolved_on >= reported_on)
);
create index if not exists service_tickets_company_idx on public.service_tickets (company_id, status);
create index if not exists service_tickets_client_idx on public.service_tickets (client_id);

create table if not exists public.service_photos (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id    uuid not null references public.clients (id) on delete cascade,
  ticket_id    uuid not null references public.service_tickets (id) on delete cascade,
  path         text not null,
  name         text not null check (length(name) between 1 and 200),
  caption      text check (caption is null or length(caption) <= 300),
  mime         text,
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  uploaded_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists service_photos_company_idx on public.service_photos (company_id);
create index if not exists service_photos_ticket_idx on public.service_photos (ticket_id);

-- ---------------------------------------------------------------- triggers
drop trigger if exists aftersales_warranties_company on public.aftersales_warranties;
drop trigger if exists aftersales_tasks_company      on public.aftersales_tasks;
drop trigger if exists aftersales_visits_company     on public.aftersales_visits;
drop trigger if exists service_tickets_company       on public.service_tickets;
drop trigger if exists service_photos_company        on public.service_photos;
create trigger aftersales_warranties_company before insert or update on public.aftersales_warranties for each row execute function public.assert_same_company('clients', 'client_id');
create trigger aftersales_tasks_company      before insert or update on public.aftersales_tasks      for each row execute function public.assert_same_company('clients', 'client_id');
create trigger aftersales_visits_company     before insert or update on public.aftersales_visits     for each row execute function public.assert_same_company('clients', 'client_id');
create trigger service_tickets_company       before insert or update on public.service_tickets       for each row execute function public.assert_same_company('clients', 'client_id');
create trigger service_photos_company        before insert or update on public.service_photos        for each row execute function public.assert_same_company('clients', 'client_id');

drop trigger if exists aftersales_warranties_touch on public.aftersales_warranties;
drop trigger if exists aftersales_tasks_touch      on public.aftersales_tasks;
drop trigger if exists service_tickets_touch       on public.service_tickets;
create trigger aftersales_warranties_touch before update on public.aftersales_warranties for each row execute function public.touch_updated_at();
create trigger aftersales_tasks_touch      before update on public.aftersales_tasks      for each row execute function public.touch_updated_at();
create trigger service_tickets_touch       before update on public.service_tickets       for each row execute function public.touch_updated_at();

-- A ticket photo belongs to a ticket of the same client, and sits in this company's and client's folder.
create or replace function public.guard_service_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.service_tickets t where t.id = new.ticket_id and t.client_id = new.client_id and t.company_id = new.company_id) then
    raise exception 'The photo''s ticket belongs to another client';
  end if;
  if new.path not like new.company_id::text || '/' || new.client_id::text || '/service/%' then
    raise exception 'Service photos must be stored under <company>/<client>/service/';
  end if;
  return new;
end $$;
drop trigger if exists service_photos_guard on public.service_photos;
create trigger service_photos_guard before insert or update on public.service_photos
  for each row execute function public.guard_service_photo();

-- ---------------------------------------------------------------- RLS
-- Staff (owner, engineer, sales, crew) read and record. Deleting a warranty, task or ticket needs an
-- editor; a visit can be removed by an editor or the person who logged it; a photo by an editor or
-- the person who uploaded it.
alter table public.aftersales_warranties enable row level security;
alter table public.aftersales_tasks      enable row level security;
alter table public.aftersales_visits     enable row level security;
alter table public.service_tickets       enable row level security;
alter table public.service_photos        enable row level security;

do $$
declare t text;
begin
  foreach t in array array['aftersales_warranties', 'aftersales_tasks', 'aftersales_visits', 'service_tickets', 'service_photos'] loop
    execute format('drop policy if exists %1$s_staff_select on public.%1$I', t);
    execute format('drop policy if exists %1$s_staff_insert on public.%1$I', t);
    execute format('drop policy if exists %1$s_staff_update on public.%1$I', t);
    execute format('drop policy if exists %1$s_staff_delete on public.%1$I', t);
    execute format($f$create policy %1$s_staff_select on public.%1$I for select to authenticated
                      using (company_id = public.current_company_id() and public.is_staff())$f$, t);
    execute format($f$create policy %1$s_staff_insert on public.%1$I for insert to authenticated
                      with check (company_id = public.current_company_id() and public.is_staff())$f$, t);
    execute format($f$create policy %1$s_staff_update on public.%1$I for update to authenticated
                      using (company_id = public.current_company_id() and public.is_staff())
                      with check (company_id = public.current_company_id() and public.is_staff())$f$, t);
  end loop;
end $$;

create policy aftersales_warranties_staff_delete on public.aftersales_warranties for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
create policy aftersales_tasks_staff_delete on public.aftersales_tasks for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
create policy aftersales_visits_staff_delete on public.aftersales_visits for delete to authenticated
  using (company_id = public.current_company_id() and (public.can_edit() or (public.is_staff() and created_by = auth.uid())));
create policy service_tickets_staff_delete on public.service_tickets for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
create policy service_photos_staff_delete on public.service_photos for delete to authenticated
  using (company_id = public.current_company_id() and (public.can_edit() or (public.is_staff() and uploaded_by = auth.uid())));

revoke all on public.aftersales_warranties, public.aftersales_tasks, public.aftersales_visits, public.service_tickets, public.service_photos from anon;
grant select, insert, update, delete on public.aftersales_warranties, public.aftersales_tasks, public.aftersales_visits, public.service_tickets, public.service_photos to authenticated;
grant select, insert, update, delete on public.aftersales_warranties, public.aftersales_tasks, public.aftersales_visits, public.service_tickets, public.service_photos to service_role;

-- Check: should return one row with every column true.
select to_regclass('public.aftersales_warranties') is not null as warranties_table,
       to_regclass('public.aftersales_tasks') is not null as tasks_table,
       to_regclass('public.aftersales_visits') is not null as visits_table,
       to_regclass('public.service_tickets') is not null as tickets_table,
       to_regclass('public.service_photos') is not null as photos_table,
       (select count(*) from pg_policies where schemaname = 'public'
          and tablename in ('aftersales_warranties', 'aftersales_tasks', 'aftersales_visits', 'service_tickets', 'service_photos')) = 20 as policies,
       exists (select 1 from storage.buckets where id = 'install-photos') as photo_bucket_from_migration_28;
