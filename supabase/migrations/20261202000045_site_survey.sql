-- 2 Dec 2026: site survey filled in on a phone at the client's house (doc 01 module 2, roof and site).
--
-- One survey per client: each roof, wall or carport measured as a rectangle (material, facing, tilt,
-- shading), the service entrance (phase, main breaker, panel board, meter), the earthing location,
-- where the inverter and battery go, cable route lengths, access and notes; photos per section in
-- the private survey-photos bucket. The app turns the measured surfaces into the design's surfaces
-- (panels that fit, doc 02 §7) and the cable runs into the permit drawings (E-7 voltage drop).
--
-- RE-RUNNABLE: every statement checks before it creates, so pasting this file twice (or after a
-- partial run) finishes cleanly. All staff (owner, engineer, sales, crew) can fill in a survey and
-- add photos; only owner, engineer and sales can delete one. Portal clients see nothing.

-- ---------------------------------------------------------------- tables
create table if not exists public.site_surveys (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id          uuid not null unique references public.clients (id) on delete cascade,
  status             text not null default 'in_progress' check (status in ('in_progress', 'done')),
  surveyed_on        date,
  surveyed_by        text check (surveyed_by is null or length(surveyed_by) <= 120),
  -- Surfaces as measured: [{id, name, type, material, direction, tiltDeg, lengthMm, widthMm, measuredOn,
  -- clearanceMm, typhoonExposed, shading, shadeSource, condition, notes}] (shape checked in the app).
  surfaces           jsonb not null default '[]'::jsonb check (jsonb_typeof(surfaces) = 'array' and jsonb_array_length(surfaces) <= 20),
  -- Service entrance and meter
  supply_phase       public.supply_phase,
  service_voltage_v  numeric(5,1) check (service_voltage_v is null or (service_voltage_v > 0 and service_voltage_v < 1000)),
  main_breaker_a     integer check (main_breaker_a is null or (main_breaker_a > 0 and main_breaker_a <= 2000)),
  service_drop       text check (service_drop is null or service_drop in ('overhead', 'underground')),
  panel_location     text check (panel_location is null or length(panel_location) <= 300),
  spare_slots        integer check (spare_slots is null or (spare_slots >= 0 and spare_slots <= 100)),
  meter_number       text check (meter_number is null or length(meter_number) <= 60),
  meter_location     text check (meter_location is null or length(meter_location) <= 300),
  -- Earthing
  existing_earth     text check (existing_earth is null or existing_earth in ('rod', 'none', 'unknown')),
  earth_location     text check (earth_location is null or length(earth_location) <= 300),
  soil               text check (soil is null or soil in ('soil', 'clay', 'sand', 'rocky', 'paved')),
  -- Inverter and battery location
  inverter_location  text check (inverter_location is null or length(inverter_location) <= 300),
  battery_location   text check (battery_location is null or length(battery_location) <= 300),
  location_exposure  text check (location_exposure is null or location_exposure in ('indoor', 'covered', 'exposed')),
  wifi_signal        text check (wifi_signal is null or wifi_signal in ('good', 'weak', 'none')),
  -- Cable route lengths, one way, metres
  pv_run_m           numeric(6,1) check (pv_run_m is null or (pv_run_m >= 0 and pv_run_m <= 1000)),
  battery_run_m      numeric(6,1) check (battery_run_m is null or (battery_run_m >= 0 and battery_run_m <= 1000)),
  ac_run_m           numeric(6,1) check (ac_run_m is null or (ac_run_m >= 0 and ac_run_m <= 1000)),
  earth_run_m        numeric(6,1) check (earth_run_m is null or (earth_run_m >= 0 and earth_run_m <= 1000)),
  -- Access and notes
  storeys            integer check (storeys is null or (storeys between 1 and 20)),
  roof_access        text check (roof_access is null or length(roof_access) <= 500),
  notes              text check (notes is null or length(notes) <= 8000),
  updated_by         uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at         timestamptz not null default now(),
  created_at         timestamptz not null default now()
);
create index if not exists site_surveys_company_idx on public.site_surveys (company_id);

create table if not exists public.site_survey_photos (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id    uuid not null references public.clients (id) on delete cascade,
  section      text not null check (section ~ '^[a-z0-9_]{2,40}$'),     -- site, roof, shading, main_panel, meter, earthing, equipment, route, other
  surface_key  text check (surface_key is null or length(surface_key) <= 64), -- the surveyed surface a roof photo belongs to
  path         text not null,
  name         text not null check (length(name) between 1 and 200),
  caption      text check (caption is null or length(caption) <= 300),
  mime         text,
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  uploaded_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists site_survey_photos_company_idx on public.site_survey_photos (company_id);
create index if not exists site_survey_photos_client_idx on public.site_survey_photos (client_id);

-- ---------------------------------------------------------------- triggers
drop trigger if exists site_surveys_company       on public.site_surveys;
drop trigger if exists site_survey_photos_company on public.site_survey_photos;
create trigger site_surveys_company       before insert or update on public.site_surveys       for each row execute function public.assert_same_company('clients', 'client_id');
create trigger site_survey_photos_company before insert or update on public.site_survey_photos for each row execute function public.assert_same_company('clients', 'client_id');

drop trigger if exists site_surveys_touch on public.site_surveys;
create trigger site_surveys_touch before update on public.site_surveys for each row execute function public.touch_updated_at();

-- A photo row must point into this company's and this client's folder.
create or replace function public.guard_survey_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.path not like new.company_id::text || '/' || new.client_id::text || '/%' then
    raise exception 'Survey photos must be stored under <company>/<client>/';
  end if;
  return new;
end $$;
drop trigger if exists site_survey_photos_guard on public.site_survey_photos;
create trigger site_survey_photos_guard before insert or update on public.site_survey_photos
  for each row execute function public.guard_survey_photo();

-- ---------------------------------------------------------------- RLS
alter table public.site_surveys       enable row level security;
alter table public.site_survey_photos enable row level security;

do $$
declare t text;
begin
  foreach t in array array['site_surveys', 'site_survey_photos'] loop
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

create policy site_surveys_staff_delete on public.site_surveys for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
create policy site_survey_photos_staff_delete on public.site_survey_photos for delete to authenticated
  using (company_id = public.current_company_id() and (public.can_edit() or (public.is_staff() and uploaded_by = auth.uid())));

revoke all on public.site_surveys, public.site_survey_photos from anon;
grant select, insert, update, delete on public.site_surveys, public.site_survey_photos to authenticated;
grant select, insert, update, delete on public.site_surveys, public.site_survey_photos to service_role;

-- ---------------------------------------------------------------- storage: survey-photos (private)
-- Paths: <company_id>/<client_id>/<section>/<file>. Photos are turned upright and shrunk in the browser.
insert into storage.buckets (id, name, public, file_size_limit)
values ('survey-photos', 'survey-photos', false, 15728640)   -- 15 MB per file
on conflict (id) do nothing;

drop policy if exists "staff read survey photos" on storage.objects;
drop policy if exists "staff upload survey photos" on storage.objects;
drop policy if exists "staff delete survey photos" on storage.objects;
create policy "staff read survey photos" on storage.objects for select to authenticated
  using (bucket_id = 'survey-photos'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.is_staff());
create policy "staff upload survey photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'survey-photos'
              and (storage.foldername(name))[1] = public.current_company_id()::text
              and public.is_staff());
create policy "staff delete survey photos" on storage.objects for delete to authenticated
  using (bucket_id = 'survey-photos'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and (public.can_edit() or (public.is_staff() and owner = auth.uid())));

-- ---------------------------------------------------------------- check
-- Paste and run: every column should read true.
select
  to_regclass('public.site_surveys') is not null        as surveys_table,
  to_regclass('public.site_survey_photos') is not null  as photos_table,
  exists (select 1 from storage.buckets where id = 'survey-photos') as photo_bucket,
  (select relrowsecurity from pg_class where oid = 'public.site_surveys'::regclass) as surveys_rls,
  (select relrowsecurity from pg_class where oid = 'public.site_survey_photos'::regclass) as photos_rls;
