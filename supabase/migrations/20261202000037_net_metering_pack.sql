-- 2 Dec 2026: Meralco net-metering paperwork pack (doc 01 module 9, doc 05 "Meralco").
--
-- One row per client with what Meralco's June 2026 Net Metering Application Form asks for that the
-- design does not know: Customer Account Number (CAN), Service ID Number, applicant type, contact,
-- installation dates, REC meter choice, and the authorized representative. The equipment, kWp and
-- inverter rating come from the saved design when the pack is printed (packages/solar-engine
-- src/net-metering-pack.ts).
--
-- The printed pack is filed with the Permits tab like the drawing set: a permit_documents row of
-- kind 'net_metering_pack' in the private permit-docs bucket.
--
-- RE-RUNNABLE: pasting this file twice finishes cleanly. Ends with a verification select.

-- ---------------------------------------------------------------- 1. filed pack kind
alter type public.permit_doc_kind add value if not exists 'net_metering_pack';

-- ---------------------------------------------------------------- 2. per-client form data
create table if not exists public.net_metering_forms (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id   uuid not null unique references public.clients (id) on delete cascade,
  can         text check (can is null or length(can) <= 40),          -- Customer Account Number on the bill
  service_id  text check (service_id is null or length(service_id) <= 40),
  -- Everything else on the form (applicant type, contact, dates, REC meter, representative,
  -- transformer kVA). Kept as JSON so a new Meralco form version needs no migration.
  form        jsonb not null default '{}'::jsonb check (jsonb_typeof(form) = 'object' and pg_column_size(form) <= 16384),
  updated_by  uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index if not exists net_metering_forms_company_idx on public.net_metering_forms (company_id);
comment on table public.net_metering_forms is 'Meralco net-metering application data per client (CAN, Service ID, representative…); equipment comes from the design';

drop trigger if exists net_metering_forms_company on public.net_metering_forms;
create trigger net_metering_forms_company before insert or update on public.net_metering_forms
  for each row execute function public.assert_same_company('clients', 'client_id');
drop trigger if exists net_metering_forms_touch on public.net_metering_forms;
create trigger net_metering_forms_touch before update on public.net_metering_forms
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- 3. RLS (same as permit_steps)
alter table public.net_metering_forms enable row level security;

drop policy if exists net_metering_forms_staff_select on public.net_metering_forms;
drop policy if exists net_metering_forms_staff_insert on public.net_metering_forms;
drop policy if exists net_metering_forms_staff_update on public.net_metering_forms;
drop policy if exists net_metering_forms_staff_delete on public.net_metering_forms;
create policy net_metering_forms_staff_select on public.net_metering_forms for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy net_metering_forms_staff_insert on public.net_metering_forms for insert to authenticated
  with check (company_id = public.current_company_id() and public.can_edit());
create policy net_metering_forms_staff_update on public.net_metering_forms for update to authenticated
  using (company_id = public.current_company_id() and public.can_edit())
  with check (company_id = public.current_company_id() and public.can_edit());
create policy net_metering_forms_staff_delete on public.net_metering_forms for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());

revoke all on public.net_metering_forms from anon;
grant select, insert, update, delete on public.net_metering_forms to authenticated;
grant select, insert, update, delete on public.net_metering_forms to service_role;

-- ---------------------------------------------------------------- 4. verification (all true)
select
  exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
          where t.typname = 'permit_doc_kind' and e.enumlabel = 'net_metering_pack')          as pack_kind_added,
  exists (select 1 from information_schema.tables
          where table_schema = 'public' and table_name = 'net_metering_forms')                 as forms_table,
  (select relrowsecurity from pg_class where oid = 'public.net_metering_forms'::regclass)      as rls_on,
  (select count(*) = 4 from pg_policies where tablename = 'net_metering_forms')                as four_policies;
