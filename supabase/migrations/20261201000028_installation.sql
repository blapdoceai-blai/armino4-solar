-- 1 Dec 2026 (Phase 3, doc 01 module 10): installation tracking per client.
--
-- One installation job per client: schedule and crew, a checklist per stage (materials delivered,
-- mounting, PV strings, inverter and battery, AC tie-in, earthing, commissioning), commissioning
-- readings per string and earth resistance, photos per stage, and as-built notes.
--
-- The stages, items and pass limits live in the web app (apps/web/src/installation.ts) and the engine
-- (packages/solar-engine/src/commissioning.ts); the database keeps what the crew did and measured.
--
-- RE-RUNNABLE: every statement checks before it creates, so pasting this file twice (or after a
-- partial run) finishes cleanly. Crew can record work and upload photos; only owner, engineer and
-- sales can delete a job.

-- ---------------------------------------------------------------- types
do $$ begin
  create type public.install_status as enum ('scheduled', 'in_progress', 'on_hold', 'commissioned', 'handed_over');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.install_stage_status as enum ('not_started', 'in_progress', 'done', 'issue');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- tables
create table if not exists public.install_jobs (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id        uuid not null unique references public.clients (id) on delete cascade,
  option_label     public.option_label,                                   -- the option being installed
  status           public.install_status not null default 'scheduled',
  start_on         date,
  end_on           date,
  crew_lead        text check (crew_lead is null or length(crew_lead) <= 120),
  crew             text[] not null default '{}',
  as_built_notes   text check (as_built_notes is null or length(as_built_notes) <= 8000),
  earth_ohm        numeric(6,2) check (earth_ohm is null or (earth_ohm >= 0 and earth_ohm < 10000)),
  earth_tested_on  date,
  commissioned_on  date,
  commissioned_by  text check (commissioned_by is null or length(commissioned_by) <= 120),
  design_key       text check (design_key is null or length(design_key) <= 400),  -- design summary when work started
  updated_by       uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at       timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  check (end_on is null or start_on is null or end_on >= start_on),
  check (array_length(crew, 1) is null or array_length(crew, 1) <= 20)
);
create index if not exists install_jobs_company_idx on public.install_jobs (company_id);

create table if not exists public.install_stages (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id    uuid not null references public.clients (id) on delete cascade,
  code         text not null check (code ~ '^[a-z0-9_]{2,40}$'),       -- stage code from the app
  status       public.install_stage_status not null default 'not_started',
  done_on      date,
  checked      text[] not null default '{}',                           -- item codes ticked (materials: bom:<item id>)
  notes        text check (notes is null or length(notes) <= 4000),
  updated_by   uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at   timestamptz not null default now(),
  unique (client_id, code),
  check (array_length(checked, 1) is null or array_length(checked, 1) <= 400)
);
create index if not exists install_stages_company_idx on public.install_stages (company_id);

create table if not exists public.install_readings (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id        uuid not null references public.clients (id) on delete cascade,
  string_key       text not null check (string_key ~ '^M[0-9]{1,2}-[0-9]{1,2}[a-z]$'),   -- e.g. M1-1a
  voc_v            numeric(7,1) check (voc_v is null or (voc_v >= 0 and voc_v <= 2000)),
  isc_a            numeric(6,2) check (isc_a is null or (isc_a >= 0 and isc_a <= 100)),
  module_temp_c    numeric(4,1) check (module_temp_c is null or (module_temp_c between -10 and 100)),
  irradiance_wm2   integer check (irradiance_wm2 is null or (irradiance_wm2 between 0 and 1500)),
  riso_pos_mohm    numeric(8,2) check (riso_pos_mohm is null or riso_pos_mohm >= 0),
  riso_neg_mohm    numeric(8,2) check (riso_neg_mohm is null or riso_neg_mohm >= 0),
  polarity_ok      boolean,
  measured_on      date,
  notes            text check (notes is null or length(notes) <= 500),
  updated_by       uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at       timestamptz not null default now(),
  unique (client_id, string_key)
);
create index if not exists install_readings_company_idx on public.install_readings (company_id);

create table if not exists public.install_photos (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id    uuid not null references public.clients (id) on delete cascade,
  stage_code   text not null check (stage_code ~ '^[a-z0-9_]{2,40}$'),
  path         text not null,
  name         text not null check (length(name) between 1 and 200),
  caption      text check (caption is null or length(caption) <= 300),
  mime         text,
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  uploaded_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists install_photos_company_idx on public.install_photos (company_id);
create index if not exists install_photos_client_idx on public.install_photos (client_id);

-- ---------------------------------------------------------------- triggers
drop trigger if exists install_jobs_company     on public.install_jobs;
drop trigger if exists install_stages_company   on public.install_stages;
drop trigger if exists install_readings_company on public.install_readings;
drop trigger if exists install_photos_company   on public.install_photos;
create trigger install_jobs_company     before insert or update on public.install_jobs     for each row execute function public.assert_same_company('clients', 'client_id');
create trigger install_stages_company   before insert or update on public.install_stages   for each row execute function public.assert_same_company('clients', 'client_id');
create trigger install_readings_company before insert or update on public.install_readings for each row execute function public.assert_same_company('clients', 'client_id');
create trigger install_photos_company   before insert or update on public.install_photos   for each row execute function public.assert_same_company('clients', 'client_id');

drop trigger if exists install_jobs_touch     on public.install_jobs;
drop trigger if exists install_stages_touch   on public.install_stages;
drop trigger if exists install_readings_touch on public.install_readings;
create trigger install_jobs_touch     before update on public.install_jobs     for each row execute function public.touch_updated_at();
create trigger install_stages_touch   before update on public.install_stages   for each row execute function public.touch_updated_at();
create trigger install_readings_touch before update on public.install_readings for each row execute function public.touch_updated_at();

-- A photo row must point into this company's and this client's folder.
create or replace function public.guard_install_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.path not like new.company_id::text || '/' || new.client_id::text || '/%' then
    raise exception 'Installation photos must be stored under <company>/<client>/';
  end if;
  return new;
end $$;
drop trigger if exists install_photos_guard on public.install_photos;
create trigger install_photos_guard before insert or update on public.install_photos
  for each row execute function public.guard_install_photo();

-- ---------------------------------------------------------------- RLS
-- Staff (owner, engineer, sales, crew) read and record; deleting a job or stage needs an editor;
-- readings can be cleared by any staff; a photo by an editor or the person who uploaded it.
alter table public.install_jobs     enable row level security;
alter table public.install_stages   enable row level security;
alter table public.install_readings enable row level security;
alter table public.install_photos   enable row level security;

do $$
declare t text;
begin
  foreach t in array array['install_jobs', 'install_stages', 'install_readings', 'install_photos'] loop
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

create policy install_jobs_staff_delete on public.install_jobs for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
create policy install_stages_staff_delete on public.install_stages for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
create policy install_readings_staff_delete on public.install_readings for delete to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy install_photos_staff_delete on public.install_photos for delete to authenticated
  using (company_id = public.current_company_id() and (public.can_edit() or (public.is_staff() and uploaded_by = auth.uid())));

revoke all on public.install_jobs, public.install_stages, public.install_readings, public.install_photos from anon;
grant select, insert, update, delete on public.install_jobs, public.install_stages, public.install_readings, public.install_photos to authenticated;
grant select, insert, update, delete on public.install_jobs, public.install_stages, public.install_readings, public.install_photos to service_role;

-- ---------------------------------------------------------------- storage: install-photos (private)
-- Paths: <company_id>/<client_id>/<stage>/<file>. Photos are shrunk in the browser before upload.
insert into storage.buckets (id, name, public, file_size_limit)
values ('install-photos', 'install-photos', false, 15728640)   -- 15 MB per file
on conflict (id) do nothing;

drop policy if exists "staff read install photos" on storage.objects;
drop policy if exists "staff upload install photos" on storage.objects;
drop policy if exists "staff delete install photos" on storage.objects;
create policy "staff read install photos" on storage.objects for select to authenticated
  using (bucket_id = 'install-photos'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.is_staff());
create policy "staff upload install photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'install-photos'
              and (storage.foldername(name))[1] = public.current_company_id()::text
              and public.is_staff());
create policy "staff delete install photos" on storage.objects for delete to authenticated
  using (bucket_id = 'install-photos'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and (public.can_edit() or (public.is_staff() and owner = auth.uid())));
