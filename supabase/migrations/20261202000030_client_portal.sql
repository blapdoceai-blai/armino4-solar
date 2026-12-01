-- 2 Dec 2026 (Phase 4, doc 01 module 12): client portal.
--
-- Each client gets one private link (https://armino4-solar.pages.dev/c/<token>) to see their system,
-- warranties, maintenance due dates, the inverter monitoring app, their proposals, and to report a
-- problem with photos. The client never signs in: every public read and write goes through the
-- `portal` Edge Function, which finds the link by its unguessable token with the service role.
--
-- Staff (owner, engineer, sales) make, pause and replace the link from the After-sales tab; any staff
-- member sees it. A ticket the client reports carries source = 'portal'; photos they add carry
-- from_client = true. Both appear on the After-sales tab like any other ticket.
--
-- RE-RUNNABLE: every statement checks before it creates, so pasting this file twice finishes cleanly.
-- Needs migration 29 (after-sales) first.

-- ---------------------------------------------------------------- portal links
create table if not exists public.client_portals (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id       uuid not null unique references public.clients (id) on delete cascade,
  token           text not null unique check (token ~ '^[A-Za-z0-9_-]{32,64}$'),
  enabled         boolean not null default true,
  allow_tickets   boolean not null default true,
  -- What the installer's app worked out for this client (system line, battery, suggested warranties).
  -- Refreshed by the app whenever staff open the After-sales tab; saved warranty rows still win.
  summary         jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object' and length(summary::text) <= 20000),
  monitoring_app  text check (monitoring_app is null or length(monitoring_app) <= 80),     -- e.g. SOLARMAN Smart, SEMS Portal
  monitoring_url  text check (monitoring_url is null or (monitoring_url ~ '^https://[^\s]{4,}$' and length(monitoring_url) <= 500)),
  support_contact text check (support_contact is null or length(support_contact) <= 200), -- blank = company contact
  welcome_note    text check (welcome_note is null or length(welcome_note) <= 1000),
  first_viewed_at timestamptz,
  last_viewed_at  timestamptz,
  view_count      integer not null default 0,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_by      uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now()
);
create index if not exists client_portals_company_idx on public.client_portals (company_id);

drop trigger if exists client_portals_company on public.client_portals;
create trigger client_portals_company before insert or update on public.client_portals
  for each row execute function public.assert_same_company('clients', 'client_id');
drop trigger if exists client_portals_touch on public.client_portals;
create trigger client_portals_touch before update on public.client_portals
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- where a ticket or photo came from
alter table public.service_tickets add column if not exists source text not null default 'staff';
do $$ begin
  alter table public.service_tickets add constraint service_tickets_source_check check (source in ('staff', 'portal'));
exception when duplicate_object then null; end $$;
alter table public.service_tickets add column if not exists reporter_contact text;
do $$ begin
  alter table public.service_tickets add constraint service_tickets_reporter_contact_check check (reporter_contact is null or length(reporter_contact) <= 120);
exception when duplicate_object then null; end $$;
alter table public.service_photos add column if not exists from_client boolean not null default false;
create index if not exists service_tickets_portal_idx on public.service_tickets (client_id, created_at) where source = 'portal';

-- ---------------------------------------------------------------- RLS
-- Staff read the link (to copy it); owner, engineer and sales make, change and remove it. The client
-- reaches it only through the Edge Function (service role), never through these policies.
alter table public.client_portals enable row level security;
drop policy if exists client_portals_staff_select on public.client_portals;
drop policy if exists client_portals_editor_insert on public.client_portals;
drop policy if exists client_portals_editor_update on public.client_portals;
drop policy if exists client_portals_editor_delete on public.client_portals;
create policy client_portals_staff_select on public.client_portals for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy client_portals_editor_insert on public.client_portals for insert to authenticated
  with check (company_id = public.current_company_id() and public.can_edit());
create policy client_portals_editor_update on public.client_portals for update to authenticated
  using (company_id = public.current_company_id() and public.can_edit())
  with check (company_id = public.current_company_id() and public.can_edit());
create policy client_portals_editor_delete on public.client_portals for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());

revoke all on public.client_portals from anon;
grant select, insert, update, delete on public.client_portals to authenticated;
grant select, insert, update, delete on public.client_portals to service_role;
-- The function reads these for the portal page (migrations 26 to 29 already grant most of them).
grant select on public.companies, public.clients, public.proposals to service_role;
grant select, insert, update, delete on public.aftersales_warranties, public.aftersales_tasks, public.aftersales_visits, public.service_tickets, public.service_photos to service_role;
do $$ begin
  execute 'grant select on public.install_jobs to service_role';
exception when undefined_table then null; end $$;

-- Check: should return one row with every column true.
select to_regclass('public.client_portals') is not null as portal_table,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'client_portals') = 4 as portal_policies,
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'service_tickets' and column_name = 'source') as ticket_source_column,
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'service_photos' and column_name = 'from_client') as photo_from_client_column,
       (select relrowsecurity from pg_class where oid = 'public.client_portals'::regclass) as rls_on,
       exists (select 1 from storage.buckets where id = 'install-photos') as photo_bucket_from_migration_28;
