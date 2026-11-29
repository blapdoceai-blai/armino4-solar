-- ARMINO4 Solar Edition — Phase 1 schema (doc 06 core tables, doc 07 scope)
-- Multi-tenant by company. RLS on every table. Money numeric(12,2), energy numeric(10,2).
-- Phase 2+ tables (drawings, jobs, permits, purchase orders, battery logs) are intentionally not here.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- enums
create type public.user_role      as enum ('owner', 'engineer', 'sales', 'crew', 'client');
create type public.supply_phase   as enum ('single', 'three');
create type public.surface_type   as enum ('roof', 'wall', 'carport');
create type public.catalog_type   as enum ('panel', 'inverter', 'battery', 'mounting', 'cable', 'protection', 'other');
create type public.option_label   as enum ('Good', 'Better', 'Best');
create type public.design_status  as enum ('draft', 'checked', 'quoted', 'approved', 'archived');
create type public.check_status   as enum ('pass', 'warn', 'fail');
create type public.bom_section    as enum ('panels', 'inverter', 'battery', 'mounting', 'dc', 'protection', 'ac', 'earthing', 'other');
create type public.line_source    as enum ('engine', 'manual');
create type public.quote_status   as enum ('draft', 'sent', 'approved', 'rejected', 'expired');
create type public.bill_parser    as enum ('manual', 'claude');

-- ---------------------------------------------------------------- tenants and users
create table public.companies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  brand_name  text,
  logo_path   text,
  address     text,
  contact     text,
  created_at  timestamptz not null default now()
);

-- One row per auth user. "users" in doc 06.
create table public.profiles (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  company_id  uuid not null references public.companies (id) on delete cascade,
  role        public.user_role not null default 'sales',
  full_name   text,
  prc_license text,              -- PEE / RME licence no. for engineers
  created_at  timestamptz not null default now()
);
create index on public.profiles (company_id);

-- ---------------------------------------------------------------- helper functions (security definer, stable)
create or replace function public.current_company_id() returns uuid
language sql stable security definer set search_path = public as $$
  select company_id from public.profiles where user_id = auth.uid()
$$;

create or replace function public.current_role_is(variadic roles public.user_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = any(roles) from public.profiles where user_id = auth.uid()), false)
$$;

-- Staff = any company member except the client portal role.
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select public.current_role_is('owner', 'engineer', 'sales', 'crew')
$$;

create or replace function public.can_edit() returns boolean
language sql stable security definer set search_path = public as $$
  select public.current_role_is('owner', 'engineer', 'sales')
$$;

revoke all on function public.current_company_id(), public.current_role_is(public.user_role[]), public.is_staff(), public.can_edit() from public, anon;
grant execute on function public.current_company_id(), public.current_role_is(public.user_role[]), public.is_staff(), public.can_edit() to authenticated;

-- ---------------------------------------------------------------- clients, bills, sites
create table public.clients (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  name            text not null,
  contact         text,
  email           text,
  address         text,
  supply_phase    public.supply_phase not null default 'single',
  main_breaker_a  integer check (main_breaker_a > 0),
  portal_user_id  uuid references auth.users (id) on delete set null,  -- client portal login (Phase 4)
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index on public.clients (company_id);
create index on public.clients (portal_user_id);

create table public.bills (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id    uuid not null references public.clients (id) on delete cascade,
  period       date not null,                         -- first day of the billing month
  kwh          numeric(10,2) check (kwh >= 0),
  amount_php   numeric(12,2) check (amount_php >= 0),
  rate         numeric(8,4) check (rate > 0),         -- ₱/kWh on this bill
  image_path   text,                                  -- storage: bill-images/<company_id>/...
  parsed_by    public.bill_parser not null default 'manual',
  parsed_raw   jsonb,                                 -- Claude API extraction, kept for audit
  confirmed    boolean not null default false,        -- user confirmed/edited the extraction
  created_at   timestamptz not null default now(),
  constraint bills_has_value check (kwh is not null or amount_php is not null),
  unique (client_id, period)
);
create index on public.bills (company_id);
create index on public.bills (client_id);

create table public.sites (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id   uuid not null references public.clients (id) on delete cascade,
  name        text not null,
  address     text,
  created_at  timestamptz not null default now()
);
create index on public.sites (company_id);
create index on public.sites (client_id);

create table public.surfaces (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  site_id             uuid not null references public.sites (id) on delete cascade,
  name                text not null,
  type                public.surface_type not null,
  direction           text not null default 'unknown'
                      check (direction in ('N','NE','E','SE','S','SW','W','NW','flat','unknown')),
  azimuth             numeric(5,1),
  tilt                numeric(4,1),
  orientation_factor  numeric(4,3) not null default 1 check (orientation_factor > 0 and orientation_factor <= 1.2),
  usable_area_m2      numeric(8,2),                   -- Phase 1 lite
  max_panels          integer check (max_panels >= 0),-- Phase 1 lite
  polygon_mm          jsonb,                          -- Phase 2 layout
  clearance_mm        integer not null default 300,
  created_at          timestamptz not null default now()
);
create index on public.surfaces (company_id);
create index on public.surfaces (site_id);

-- ---------------------------------------------------------------- catalog, suppliers, prices, compatibility
-- company_id null = shared ARMINO4 catalog row (read-only to tenants); otherwise private to that company.
create table public.suppliers (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid default public.current_company_id() references public.companies (id) on delete cascade,
  name        text not null,
  address     text,
  contact     text,
  website     text,
  created_at  timestamptz not null default now()
);
create index on public.suppliers (company_id);

create table public.catalog_items (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid default public.current_company_id() references public.companies (id) on delete cascade,
  type            public.catalog_type not null,
  brand           text not null,
  model           text not null,
  engine_key      text,               -- id used by @armino4/solar-engine (e.g. 'tcl-615')
  specs           jsonb not null default '{}'::jsonb,   -- PanelSpec / InverterSpec / BatterySpec fields
  datasheet_path  text,               -- storage: datasheets/<company_id or shared>/...
  specs_source    text,               -- where the specs came from, with date
  tier1           boolean not null default false,
  avoid           boolean not null default false,       -- doc 03 "brands to avoid"
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index on public.catalog_items (company_id);
create index on public.catalog_items (type);
create unique index catalog_items_engine_key_uq on public.catalog_items (coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), engine_key) where engine_key is not null;

create table public.supplier_prices (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid default public.current_company_id() references public.companies (id) on delete cascade,
  catalog_item_id  uuid not null references public.catalog_items (id) on delete cascade,
  supplier_id      uuid not null references public.suppliers (id) on delete cascade,
  price_php        numeric(12,2) not null check (price_php >= 0),
  price_date       date not null,                       -- date on the supplier's list
  valid_until      date,
  source_file      text,                                -- every price carries a source
  captured_at      timestamptz not null default now(),
  constraint supplier_prices_source check (source_file is not null and length(source_file) > 0)
);
create index on public.supplier_prices (company_id);
create index on public.supplier_prices (catalog_item_id, captured_at desc);

create table public.compatibility (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid default public.current_company_id() references public.companies (id) on delete cascade,
  inverter_id    uuid not null references public.catalog_items (id) on delete cascade,
  battery_id     uuid not null references public.catalog_items (id) on delete cascade,
  max_parallel   integer,
  verified_by    text not null,        -- who confirmed in writing (e.g. GoodWe PH, Prime Tech)
  verified_on    date not null,
  document_path  text,                 -- the written confirmation
  created_at     timestamptz not null default now(),
  unique (company_id, inverter_id, battery_id)
);
create index on public.compatibility (company_id);

-- ---------------------------------------------------------------- designs
create table public.designs (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id      uuid not null references public.clients (id) on delete cascade,
  site_id        uuid references public.sites (id) on delete set null,
  option_label   public.option_label not null,
  assumptions    jsonb not null,       -- full Assumptions object: every design is reproducible
  inverter_id    uuid references public.catalog_items (id),
  battery_id     uuid references public.catalog_items (id),
  battery_count  integer not null default 0 check (battery_count >= 0),
  results        jsonb,                -- engine output snapshot (production, offset, night coverage)
  engine_version text,
  status         public.design_status not null default 'draft',
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index on public.designs (company_id);
create index on public.designs (client_id);

create table public.design_arrays (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  design_id   uuid not null references public.designs (id) on delete cascade,
  surface_id  uuid not null references public.surfaces (id) on delete restrict,
  panel_id    uuid not null references public.catalog_items (id),
  count       integer not null check (count > 0),
  layout      jsonb
);
create index on public.design_arrays (design_id);
create index on public.design_arrays (company_id);

create table public.design_strings (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  design_id     uuid not null references public.designs (id) on delete cascade,
  surface_id    uuid references public.surfaces (id) on delete set null,
  mppt          integer not null check (mppt >= 1),
  input         integer not null default 1 check (input >= 1),
  series_count  integer not null check (series_count >= 1),
  parallel_count integer not null default 1 check (parallel_count >= 1),
  voc           numeric(7,1),     -- cold string Voc, V
  isc           numeric(6,2)      -- A
);
create index on public.design_strings (design_id);
create index on public.design_strings (company_id);

create table public.design_checks (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  design_id        uuid not null references public.designs (id) on delete cascade,
  check_code       text not null,
  status           public.check_status not null,
  passed           boolean generated always as (status <> 'fail') stored,
  value            text,
  "limit"          text,
  message          text not null,
  -- A red check blocks the quote unless an engineer overrides it with a reason (doc 07 screen 5).
  overridden_by    uuid references auth.users (id),
  override_reason  text,
  overridden_at    timestamptz,
  constraint design_checks_override_reason check (overridden_by is null or (override_reason is not null and length(trim(override_reason)) >= 10)),
  unique (design_id, check_code)
);
create index on public.design_checks (company_id);

-- Only engineers (or owners) may set override columns.
create or replace function public.guard_check_override() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- A red check cannot be quietly turned green by a non-engineer (re-run the engine server-side instead).
  if old.status = 'fail' and new.status <> 'fail' and not public.current_role_is('engineer', 'owner') then
    raise exception 'Only an engineer can clear a failing safety check';
  end if;
  if (new.overridden_by is distinct from old.overridden_by
      or new.override_reason is distinct from old.override_reason) then
    if not public.current_role_is('engineer', 'owner') then
      raise exception 'Only an engineer can override a safety check';
    end if;
    if new.overridden_by is not null then
      new.overridden_by := auth.uid();
      new.overridden_at := now();
    end if;
  end if;
  return new;
end $$;
create trigger design_checks_override before update on public.design_checks
  for each row execute function public.guard_check_override();

-- ---------------------------------------------------------------- BOM and quotes
create table public.boms (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  design_id   uuid not null references public.designs (id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index on public.boms (company_id);
create index on public.boms (design_id);

create table public.bom_lines (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  bom_id           uuid not null references public.boms (id) on delete cascade,
  catalog_item_id  uuid references public.catalog_items (id),
  description      text not null,
  section          public.bom_section not null,
  qty              numeric(10,2) not null check (qty >= 0),
  unit_price       numeric(12,2),            -- null = buy elsewhere / unpriced
  supplier_id      uuid references public.suppliers (id),
  price_date       date,                     -- snapshot of the price used
  source           public.line_source not null default 'engine',
  sort_order       integer not null default 0
);
create index on public.bom_lines (bom_id);
create index on public.bom_lines (company_id);

create table public.quotes (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  design_id       uuid not null references public.designs (id) on delete cascade,
  markup_pct      numeric(5,4) not null default 0 check (markup_pct >= 0),
  labor_php       numeric(12,2) not null default 0,
  permits_php     numeric(12,2) not null default 0,
  contingency_pct numeric(5,4) not null default 0 check (contingency_pct >= 0),
  total_php       numeric(12,2),
  price_snapshot  jsonb,                 -- prices used, with dates (quotes snapshot prices)
  issued_on       date,
  valid_until     date,
  pdf_path        text,                  -- storage: quote-pdfs/<company_id>/...
  status          public.quote_status not null default 'draft',
  approved_at     timestamptz,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index on public.quotes (company_id);
create index on public.quotes (design_id);

-- A quote cannot be sent while its design has an un-overridden red check.
create or replace function public.guard_quote_send() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('sent', 'approved') and exists (
    select 1 from public.design_checks c
    where c.design_id = new.design_id and c.status = 'fail' and c.overridden_by is null
  ) then
    raise exception 'Design has failing safety checks; fix them or have an engineer override them first';
  end if;
  return new;
end $$;
create trigger quotes_guard_send before insert or update of status on public.quotes
  for each row execute function public.guard_quote_send();

-- ---------------------------------------------------------------- company consistency
-- Child rows must belong to the same company as their parent (prevents cross-tenant references).
create or replace function public.assert_same_company() returns trigger
language plpgsql security definer set search_path = public as $$
declare parent_company uuid;
begin
  execute format('select company_id from public.%I where id = $1', tg_argv[0])
    into parent_company using (to_jsonb(new) ->> tg_argv[1])::uuid;
  if parent_company is null or parent_company <> new.company_id then
    raise exception '% must belong to the same company as its %', tg_table_name, tg_argv[0];
  end if;
  return new;
end $$;

create trigger bills_company       before insert or update on public.bills          for each row execute function public.assert_same_company('clients', 'client_id');
create trigger sites_company       before insert or update on public.sites          for each row execute function public.assert_same_company('clients', 'client_id');
create trigger surfaces_company    before insert or update on public.surfaces       for each row execute function public.assert_same_company('sites', 'site_id');
create trigger designs_company     before insert or update on public.designs        for each row execute function public.assert_same_company('clients', 'client_id');
create trigger arrays_company      before insert or update on public.design_arrays  for each row execute function public.assert_same_company('designs', 'design_id');
create trigger strings_company     before insert or update on public.design_strings for each row execute function public.assert_same_company('designs', 'design_id');
create trigger checks_company      before insert or update on public.design_checks  for each row execute function public.assert_same_company('designs', 'design_id');
create trigger boms_company        before insert or update on public.boms           for each row execute function public.assert_same_company('designs', 'design_id');
create trigger bom_lines_company   before insert or update on public.bom_lines      for each row execute function public.assert_same_company('boms', 'bom_id');
create trigger quotes_company      before insert or update on public.quotes         for each row execute function public.assert_same_company('designs', 'design_id');

-- updated_at
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger clients_touch  before update on public.clients       for each row execute function public.touch_updated_at();
create trigger designs_touch  before update on public.designs       for each row execute function public.touch_updated_at();
create trigger catalog_touch  before update on public.catalog_items for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- RLS
alter table public.companies        enable row level security;
alter table public.profiles         enable row level security;
alter table public.clients          enable row level security;
alter table public.bills            enable row level security;
alter table public.sites            enable row level security;
alter table public.surfaces         enable row level security;
alter table public.suppliers        enable row level security;
alter table public.catalog_items    enable row level security;
alter table public.supplier_prices  enable row level security;
alter table public.compatibility    enable row level security;
alter table public.designs          enable row level security;
alter table public.design_arrays    enable row level security;
alter table public.design_strings   enable row level security;
alter table public.design_checks    enable row level security;
alter table public.boms             enable row level security;
alter table public.bom_lines        enable row level security;
alter table public.quotes           enable row level security;

-- companies: members read their own; owners update it.
create policy companies_select on public.companies for select to authenticated using (id = public.current_company_id());
create policy companies_update on public.companies for update to authenticated
  using (id = public.current_company_id() and public.current_role_is('owner'))
  with check (id = public.current_company_id());

-- profiles: staff see colleagues; everyone sees self; owners manage roles within the company.
create policy profiles_select on public.profiles for select to authenticated
  using (user_id = auth.uid() or (company_id = public.current_company_id() and public.is_staff()));
create policy profiles_owner_write on public.profiles for all to authenticated
  using (company_id = public.current_company_id() and public.current_role_is('owner'))
  with check (company_id = public.current_company_id() and public.current_role_is('owner'));

-- Company-scoped tables: staff read; owner/engineer/sales write.
do $$
declare t text;
begin
  foreach t in array array['clients','bills','sites','surfaces','designs','design_arrays','design_strings','design_checks','boms','bom_lines','quotes'] loop
    execute format($f$create policy %1$s_staff_select on public.%1$I for select to authenticated
                      using (company_id = public.current_company_id() and public.is_staff())$f$, t);
    execute format($f$create policy %1$s_staff_insert on public.%1$I for insert to authenticated
                      with check (company_id = public.current_company_id() and public.can_edit())$f$, t);
    execute format($f$create policy %1$s_staff_update on public.%1$I for update to authenticated
                      using (company_id = public.current_company_id() and public.can_edit())
                      with check (company_id = public.current_company_id() and public.can_edit())$f$, t);
    execute format($f$create policy %1$s_staff_delete on public.%1$I for delete to authenticated
                      using (company_id = public.current_company_id() and public.current_role_is('owner','engineer'))$f$, t);
  end loop;
end $$;

-- Client portal: a client sees only their own client row, designs and quotes (read-only).
create policy clients_portal_select on public.clients for select to authenticated
  using (portal_user_id = auth.uid());
create policy designs_portal_select on public.designs for select to authenticated
  using (exists (select 1 from public.clients c where c.id = designs.client_id and c.portal_user_id = auth.uid()));
create policy quotes_portal_select on public.quotes for select to authenticated
  using (status in ('sent','approved','rejected','expired') and exists (
    select 1 from public.designs d join public.clients c on c.id = d.client_id
    where d.id = quotes.design_id and c.portal_user_id = auth.uid()));

-- Catalog-type tables: shared rows (company_id null) readable by staff; company rows private; writes only to own rows.
do $$
declare t text;
begin
  foreach t in array array['suppliers','catalog_items','supplier_prices','compatibility'] loop
    execute format($f$create policy %1$s_select on public.%1$I for select to authenticated
                      using ((company_id is null or company_id = public.current_company_id()) and public.is_staff())$f$, t);
    execute format($f$create policy %1$s_insert on public.%1$I for insert to authenticated
                      with check (company_id = public.current_company_id() and public.can_edit())$f$, t);
    execute format($f$create policy %1$s_update on public.%1$I for update to authenticated
                      using (company_id = public.current_company_id() and public.can_edit())
                      with check (company_id = public.current_company_id() and public.can_edit())$f$, t);
    execute format($f$create policy %1$s_delete on public.%1$I for delete to authenticated
                      using (company_id = public.current_company_id() and public.current_role_is('owner','engineer'))$f$, t);
  end loop;
end $$;

-- Compatibility is an engineering sign-off: only engineers/owners write it.
drop policy compatibility_insert on public.compatibility;
drop policy compatibility_update on public.compatibility;
create policy compatibility_insert on public.compatibility for insert to authenticated
  with check (company_id = public.current_company_id() and public.current_role_is('owner','engineer'));
create policy compatibility_update on public.compatibility for update to authenticated
  using (company_id = public.current_company_id() and public.current_role_is('owner','engineer'))
  with check (company_id = public.current_company_id() and public.current_role_is('owner','engineer'));

-- Latest price per item for the BOM screen (respects caller's RLS).
create view public.latest_prices with (security_invoker = true) as
  select distinct on (sp.catalog_item_id, sp.supplier_id)
         sp.*, s.name as supplier_name
  from public.supplier_prices sp join public.suppliers s on s.id = sp.supplier_id
  order by sp.catalog_item_id, sp.supplier_id, sp.captured_at desc;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.latest_prices to authenticated;
