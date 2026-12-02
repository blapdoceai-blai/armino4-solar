-- Migration 34: supplier accounts (Billy 2026-12-02: "we send a link to the supplier to let their
-- company register to our app").
--
-- An installer makes a link (/supplier/<token>) and sends it to a supplier. The supplier signs up,
-- registers its company and keeps its own price list current: price (VAT in or out), minimum order,
-- stock, price date and valid-until, plus datasheets for products the app does not know yet.
--
-- Who sees what:
--   * A supplier sees only its own company, its own prices and the names of the installers linked to
--     it. Suppliers have no profile, so every installer table (clients, designs, quotes ...) stays closed.
--   * Public prices (for_company_id null) are seen by the installers linked to the supplier (the ones
--     who invited it) and, once the app team lists the supplier (suppliers.listed), by every installer.
--   * Dealer prices (for_company_id set) are seen only by that one installer, and only a linked
--     installer can get one.
--   * Products a supplier adds wait for the app team's review (catalog_items.status = 'pending') and are
--     not shown to installers or used in designs until approved; designs still need datasheet specs.
--   * Out-of-stock prices are left out of latest_prices, so designs do not pick them.
-- Re-runnable.

-- ---------------------------------------------------------------- 1. app team (platform admins)
create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
drop policy if exists platform_admins_self on public.platform_admins;
create policy platform_admins_self on public.platform_admins for select to authenticated using (user_id = auth.uid());
revoke all on public.platform_admins from anon, authenticated;
grant select on public.platform_admins to authenticated;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
$$;
revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

-- ---------------------------------------------------------------- 2. suppliers, members, links, invites
alter table public.suppliers add column if not exists email text;
alter table public.suppliers add column if not exists phone text;
alter table public.suppliers add column if not exists tin text;
alter table public.suppliers add column if not exists registered_at timestamptz;
alter table public.suppliers add column if not exists listed boolean not null default true;
alter table public.suppliers add column if not exists prices_updated_at timestamptz;
alter table public.suppliers drop constraint if exists suppliers_text_lengths;
alter table public.suppliers add constraint suppliers_text_lengths check (
  length(name) between 2 and 120 and coalesce(length(address), 0) <= 300 and coalesce(length(contact), 0) <= 200
  and coalesce(length(email), 0) <= 200 and coalesce(length(phone), 0) <= 60 and coalesce(length(tin), 0) <= 30
  and coalesce(length(website), 0) <= 200) not valid;

create table if not exists public.supplier_members (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  full_name   text check (full_name is null or length(full_name) <= 100),
  created_at  timestamptz not null default now()
);
create index if not exists supplier_members_supplier_idx on public.supplier_members (supplier_id);

create table if not exists public.supplier_links (
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  company_id  uuid not null references public.companies (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (supplier_id, company_id)
);
create index if not exists supplier_links_company_idx on public.supplier_links (company_id);

create table if not exists public.supplier_invites (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  token       text not null unique check (token ~ '^[A-Za-z0-9_-]{32,64}$'),
  note        text check (note is null or length(note) <= 120),
  invited_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '30 days',
  accepted_at timestamptz,
  accepted_supplier_id uuid references public.suppliers (id) on delete set null,
  revoked_at  timestamptz
);
create index if not exists supplier_invites_company_idx on public.supplier_invites (company_id);

-- Prices a supplier posts: what they typed (VAT in or out), stock, and for whom.
alter table public.supplier_prices add column if not exists for_company_id uuid references public.companies (id) on delete cascade;
alter table public.supplier_prices add column if not exists posted_by uuid references auth.users (id) on delete set null;
alter table public.supplier_prices add column if not exists entered_price numeric(12,2);
alter table public.supplier_prices add column if not exists vat_included boolean;
alter table public.supplier_prices add column if not exists stock text;
alter table public.supplier_prices drop constraint if exists supplier_prices_stock_check;
alter table public.supplier_prices add constraint supplier_prices_stock_check check (stock is null or stock in ('in_stock', 'low', 'out_of_stock', 'on_order'));
create index if not exists supplier_prices_supplier_idx on public.supplier_prices (supplier_id, catalog_item_id, captured_at desc);

-- Products suppliers add: pending until the app team reviews them.
alter table public.catalog_items add column if not exists status text not null default 'approved';
alter table public.catalog_items drop constraint if exists catalog_items_status_check;
alter table public.catalog_items add constraint catalog_items_status_check check (status in ('approved', 'pending', 'rejected'));
alter table public.catalog_items add column if not exists submitted_by_supplier uuid references public.suppliers (id) on delete set null;
alter table public.catalog_items add column if not exists review_note text;

-- ---------------------------------------------------------------- 3. helpers
create or replace function public.my_supplier_id() returns uuid
language sql stable security definer set search_path = public as $$
  select supplier_id from supplier_members where user_id = auth.uid()
$$;

-- An installer sees a supplier when it is its own, listed for everyone, or linked to the installer.
create or replace function public.supplier_visible(p_supplier uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from suppliers s
    where s.id = p_supplier
      and (s.company_id = public.current_company_id()
           or (s.company_id is null and (s.listed or exists (select 1 from supplier_links l where l.supplier_id = s.id and l.company_id = public.current_company_id()))))
  )
$$;

create or replace function public.require_supplier() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid := public.my_supplier_id();
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v is null then raise exception 'This account is not a supplier account'; end if;
  return v;
end $$;

create or replace function public.require_platform_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Only the ARMINO4 team can do this'; end if;
end $$;

revoke all on function public.my_supplier_id(), public.supplier_visible(uuid), public.require_supplier(), public.require_platform_admin() from public, anon;
grant execute on function public.my_supplier_id(), public.supplier_visible(uuid) to authenticated;

-- ---------------------------------------------------------------- 4. row-level security
alter table public.supplier_members enable row level security;
alter table public.supplier_links enable row level security;
alter table public.supplier_invites enable row level security;

drop policy if exists supplier_members_self on public.supplier_members;
create policy supplier_members_self on public.supplier_members for select to authenticated using (user_id = auth.uid());
drop policy if exists supplier_links_select on public.supplier_links;
create policy supplier_links_select on public.supplier_links for select to authenticated
  using ((company_id = public.current_company_id() and public.is_staff()) or supplier_id = public.my_supplier_id());
drop policy if exists supplier_invites_select on public.supplier_invites;
create policy supplier_invites_select on public.supplier_invites for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
revoke all on public.supplier_members, public.supplier_links, public.supplier_invites from anon, authenticated;
grant select on public.supplier_members, public.supplier_links, public.supplier_invites to authenticated;
grant select on public.supplier_members, public.supplier_links, public.supplier_invites to service_role;

-- Suppliers: installers see their own, listed and linked suppliers; a supplier sees itself.
drop policy if exists suppliers_select on public.suppliers;
create policy suppliers_select on public.suppliers for select to authenticated
  using ((public.is_staff() and public.supplier_visible(id)) or id = public.my_supplier_id());

-- Prices: dealer prices only for their installer; a supplier reads all of its own rows.
drop policy if exists supplier_prices_select on public.supplier_prices;
create policy supplier_prices_select on public.supplier_prices for select to authenticated
  using (
    (public.is_staff()
      and (company_id is null or company_id = public.current_company_id())
      and (for_company_id is null or for_company_id = public.current_company_id())
      and public.supplier_visible(supplier_id))
    or supplier_id = public.my_supplier_id());
-- Installers keep writing only their own company rows (unchanged); a company row never carries a dealer target.
drop policy if exists supplier_prices_insert on public.supplier_prices;
create policy supplier_prices_insert on public.supplier_prices for insert to authenticated
  with check (company_id = public.current_company_id() and for_company_id is null and public.can_edit());
drop policy if exists supplier_prices_update on public.supplier_prices;
create policy supplier_prices_update on public.supplier_prices for update to authenticated
  using (company_id = public.current_company_id() and public.can_edit())
  with check (company_id = public.current_company_id() and for_company_id is null and public.can_edit());

-- Catalog: installers see approved items only (pending supplier products stay with the app team).
drop policy if exists catalog_items_select on public.catalog_items;
create policy catalog_items_select on public.catalog_items for select to authenticated
  using ((company_id is null or company_id = public.current_company_id()) and public.is_staff() and status = 'approved');

-- Latest price per item, supplier and audience; out-of-stock prices are not offered.
drop view if exists public.latest_prices;
create view public.latest_prices with (security_invoker = true) as
  select * from (
    select distinct on (sp.catalog_item_id, sp.supplier_id, sp.for_company_id)
           sp.*, s.name as supplier_name
    from public.supplier_prices sp join public.suppliers s on s.id = sp.supplier_id
    order by sp.catalog_item_id, sp.supplier_id, sp.for_company_id, sp.captured_at desc
  ) x
  where x.stock is distinct from 'out_of_stock';
grant select on public.latest_prices to authenticated;
grant select on public.latest_prices to service_role;

-- ---------------------------------------------------------------- 5. supplier files (datasheets)
-- Private bucket, path <supplier_id>/<file>. The supplier writes its own folder; installers who can
-- see the supplier and the app team read.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('supplier-files', 'supplier-files', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.supplier_folder_visible(p_folder text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if p_folder is null or p_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return p_folder::uuid = public.my_supplier_id() or public.is_platform_admin() or (public.is_staff() and public.supplier_visible(p_folder::uuid));
end $$;
revoke all on function public.supplier_folder_visible(text) from public, anon;
grant execute on function public.supplier_folder_visible(text) to authenticated;

drop policy if exists "suppliers upload own files" on storage.objects;
drop policy if exists "suppliers delete own files" on storage.objects;
drop policy if exists "read supplier files" on storage.objects;
create policy "suppliers upload own files" on storage.objects for insert to authenticated
  with check (bucket_id = 'supplier-files' and (storage.foldername(name))[1] = public.my_supplier_id()::text);
create policy "suppliers delete own files" on storage.objects for delete to authenticated
  using (bucket_id = 'supplier-files' and (storage.foldername(name))[1] = public.my_supplier_id()::text);
create policy "read supplier files" on storage.objects for select to authenticated
  using (bucket_id = 'supplier-files' and public.supplier_folder_visible((storage.foldername(name))[1]));

-- ---------------------------------------------------------------- 6. installer functions
create or replace function public.invite_supplier(p_note text default null)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_company uuid := public.current_company_id();
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null or v_company is null or not public.can_edit() then raise exception 'Only owners, engineers and sales can invite suppliers'; end if;
  if (select count(*) from supplier_invites i where i.company_id = v_company and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()) >= 20 then
    raise exception 'You have 20 open supplier links. Cancel some first.';
  end if;
  return query
    insert into supplier_invites as i (company_id, token, note, invited_by)
    values (v_company, v_token, nullif(btrim(left(coalesce(p_note, ''), 120)), ''), auth.uid())
    returning i.id, i.token, i.expires_at;
end $$;

create or replace function public.revoke_supplier_invite(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit() then raise exception 'Only owners, engineers and sales can cancel supplier links'; end if;
  update supplier_invites set revoked_at = now()
    where id = p_id and company_id = public.current_company_id() and accepted_at is null and revoked_at is null;
  if not found then raise exception 'Link not found'; end if;
end $$;

-- The installer's supplier list: own, linked and listed suppliers with a summary of their prices.
create or replace function public.installer_suppliers()
returns table (id uuid, name text, address text, contact text, phone text, email text, website text,
               registered boolean, listed boolean, linked boolean, own boolean,
               price_count integer, dealer_count integer, latest_price_date date, expired_count integer, prices_updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  with me as (select public.current_company_id() as cid)
  select s.id, s.name, s.address, s.contact, s.phone, s.email, s.website,
         s.registered_at is not null, s.listed,
         exists (select 1 from supplier_links l where l.supplier_id = s.id and l.company_id = me.cid),
         s.company_id is not null,
         (select count(*) from latest_prices lp where lp.supplier_id = s.id and lp.for_company_id is null
             and (lp.company_id is null or lp.company_id = me.cid))::integer,
         (select count(*) from latest_prices lp where lp.supplier_id = s.id and lp.for_company_id = me.cid)::integer,
         (select max(lp.price_date) from latest_prices lp where lp.supplier_id = s.id
             and (lp.company_id is null or lp.company_id = me.cid) and (lp.for_company_id is null or lp.for_company_id = me.cid)),
         (select count(*) from latest_prices lp where lp.supplier_id = s.id and lp.valid_until < (now() at time zone 'Asia/Manila')::date
             and (lp.company_id is null or lp.company_id = me.cid) and (lp.for_company_id is null or lp.for_company_id = me.cid))::integer,
         s.prices_updated_at
  from suppliers s, me
  where public.is_staff() and public.supplier_visible(s.id)
  order by (s.registered_at is not null) desc, s.name
$$;

-- ---------------------------------------------------------------- 7. supplier functions
-- Anyone with the link (signed in or not) may see who invited them; nothing else.
create or replace function public.supplier_invite_info(p_token text)
returns table (company_name text, status text, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(c.brand_name), ''), c.name),
         case when i.revoked_at is not null then 'cancelled'
              when i.accepted_at is not null then 'used'
              when i.expires_at <= now() then 'expired'
              else 'open' end,
         i.expires_at
  from supplier_invites i join companies c on c.id = i.company_id
  where i.token = p_token
$$;

-- Takes an open link for the signed-in user; returns the inviting company.
create or replace function public.take_supplier_invite(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_inv supplier_invites%rowtype;
begin
  select * into v_inv from supplier_invites where token = p_token for update;
  if not found then raise exception 'This supplier link is not valid. Ask the installer for a new one.'; end if;
  if v_inv.revoked_at is not null then raise exception 'This supplier link was cancelled. Ask the installer for a new one.'; end if;
  if v_inv.accepted_at is not null then raise exception 'This supplier link was already used. Ask the installer for a new one.'; end if;
  if v_inv.expires_at <= now() then raise exception 'This supplier link expired. Ask the installer for a new one.'; end if;
  return v_inv.company_id;
end $$;
revoke all on function public.take_supplier_invite(text) from public, anon, authenticated;

create or replace function public.register_supplier(p_token text, p_name text, p_full_name text, p_address text default null,
  p_contact text default null, p_phone text default null, p_email text default null, p_tin text default null, p_website text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_company uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_supplier uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from profiles where user_id = auth.uid()) then
    raise exception 'This account belongs to an installer company. Sign up with another email for your supplier account.';
  end if;
  if exists (select 1 from supplier_members where user_id = auth.uid()) then
    raise exception 'This account already has a supplier company';
  end if;
  if length(v_name) < 2 then raise exception 'Company name is required'; end if;
  if length(btrim(coalesce(p_full_name, ''))) < 2 then raise exception 'Type your name'; end if;
  v_company := public.take_supplier_invite(p_token);
  if exists (select 1 from suppliers where company_id is null and registered_at is not null and lower(name) = lower(v_name)) then
    raise exception 'A supplier named % is already registered. Ask a colleague there to share access, or use your branch name.', v_name;
  end if;
  -- A price list we typed in earlier from photos or PDFs keeps its prices under a new name, so the
  -- two never mix; the app team hides it once the registered supplier is listed.
  update suppliers set name = left(name || ' (old price list)', 120)
    where company_id is null and registered_at is null and lower(name) = lower(v_name);
  insert into suppliers (company_id, name, address, contact, phone, email, tin, website, registered_at, listed)
  values (null, v_name, nullif(btrim(p_address), ''), nullif(btrim(p_contact), ''), nullif(btrim(p_phone), ''),
          nullif(lower(btrim(p_email)), ''), nullif(btrim(p_tin), ''), nullif(btrim(p_website), ''), now(), false)
  returning id into v_supplier;
  insert into supplier_members (user_id, supplier_id, full_name) values (auth.uid(), v_supplier, btrim(p_full_name));
  insert into supplier_links (supplier_id, company_id) values (v_supplier, v_company) on conflict do nothing;
  update supplier_invites set accepted_at = now(), accepted_supplier_id = v_supplier where token = p_token;
  return v_supplier;
end $$;

-- A registered supplier opening another installer's link: link that installer too.
create or replace function public.accept_supplier_link(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_supplier uuid := public.require_supplier();
  v_company uuid := public.take_supplier_invite(p_token);
begin
  insert into supplier_links (supplier_id, company_id) values (v_supplier, v_company) on conflict do nothing;
  update supplier_invites set accepted_at = now(), accepted_supplier_id = v_supplier where token = p_token;
  return v_company;
end $$;

create or replace function public.my_supplier()
returns table (id uuid, name text, address text, contact text, phone text, email text, tin text, website text,
               listed boolean, registered_at timestamptz, prices_updated_at timestamptz, full_name text, linked jsonb)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.address, s.contact, s.phone, s.email, s.tin, s.website, s.listed, s.registered_at, s.prices_updated_at, m.full_name,
         coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(nullif(btrim(c.brand_name), ''), c.name)) order by l.created_at)
                   from supplier_links l join companies c on c.id = l.company_id where l.supplier_id = s.id), '[]'::jsonb)
  from supplier_members m join suppliers s on s.id = m.supplier_id
  where m.user_id = auth.uid()
$$;

create or replace function public.update_my_supplier(p_name text, p_address text, p_contact text, p_phone text, p_email text, p_tin text, p_website text, p_full_name text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_supplier uuid := public.require_supplier();
  v_name text := btrim(coalesce(p_name, ''));
begin
  if length(v_name) < 2 then raise exception 'Company name is required'; end if;
  if exists (select 1 from suppliers where company_id is null and id <> v_supplier and lower(name) = lower(v_name)) then
    raise exception 'Another supplier already uses the name %', v_name;
  end if;
  update suppliers set name = v_name, address = nullif(btrim(p_address), ''), contact = nullif(btrim(p_contact), ''),
    phone = nullif(btrim(p_phone), ''), email = nullif(lower(btrim(p_email)), ''), tin = nullif(btrim(p_tin), ''), website = nullif(btrim(p_website), '')
    where id = v_supplier;
  if length(btrim(coalesce(p_full_name, ''))) >= 2 then
    update supplier_members set full_name = left(btrim(p_full_name), 100) where user_id = auth.uid();
  end if;
end $$;

-- What a supplier can price: the approved catalog, plus its own products waiting for review.
create or replace function public.supplier_catalog()
returns table (id uuid, type public.catalog_type, brand text, model text, status text, review_note text, has_specs boolean, datasheet_path text)
language sql stable security definer set search_path = public as $$
  select c.id, c.type, c.brand, c.model, c.status, c.review_note, c.specs <> '{}'::jsonb, c.datasheet_path
  from catalog_items c
  where public.my_supplier_id() is not null and c.company_id is null
    and (c.status = 'approved' or c.submitted_by_supplier = public.my_supplier_id())
  order by c.type, c.brand, c.model
$$;

-- The supplier's current prices (latest per item and audience, out of stock included).
create or replace function public.my_supplier_prices()
returns table (catalog_item_id uuid, for_company_id uuid, price_php numeric, entered_price numeric, vat_included boolean, min_qty integer,
               stock text, price_date date, valid_until date, description text, captured_at timestamptz)
language sql stable security definer set search_path = public as $$
  select distinct on (sp.catalog_item_id, sp.for_company_id)
         sp.catalog_item_id, sp.for_company_id, sp.price_php, sp.entered_price, sp.vat_included, sp.min_qty, sp.stock,
         sp.price_date, sp.valid_until, sp.description, sp.captured_at
  from supplier_prices sp
  where sp.supplier_id = public.my_supplier_id() and sp.company_id is null
  order by sp.catalog_item_id, sp.for_company_id, sp.captured_at desc
$$;

create or replace function public.save_my_price(p_item uuid, p_for_company uuid, p_price numeric, p_vat_included boolean,
  p_min_qty integer default null, p_stock text default 'in_stock', p_price_date date default null, p_valid_until date default null,
  p_description text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_supplier uuid := public.require_supplier();
  v_name text;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_date date := coalesce(p_price_date, (now() at time zone 'Asia/Manila')::date);
  v_php numeric(12,2);
  v_desc text := nullif(btrim(left(coalesce(p_description, ''), 200)), '');
begin
  if p_price is null or p_price <= 0 or p_price > 10000000 then raise exception 'Enter a price above zero'; end if;
  if p_vat_included is null then raise exception 'Say whether the price includes VAT'; end if;
  if p_min_qty is not null and p_min_qty < 1 then raise exception 'Minimum order must be 1 or more'; end if;
  if p_stock is not null and p_stock not in ('in_stock', 'low', 'out_of_stock', 'on_order') then raise exception 'Unknown stock status'; end if;
  if v_date > v_today + 1 then raise exception 'The price date cannot be in the future'; end if;
  if p_valid_until is not null and p_valid_until < v_date then raise exception 'Valid-until must be on or after the price date'; end if;
  if not exists (select 1 from catalog_items c where c.id = p_item and c.company_id is null
                   and (c.status = 'approved' or c.submitted_by_supplier = v_supplier)) then
    raise exception 'Product not found';
  end if;
  if p_for_company is not null and not exists (select 1 from supplier_links where supplier_id = v_supplier and company_id = p_for_company) then
    raise exception 'You can give dealer prices only to installers linked to you';
  end if;
  select name into v_name from suppliers where id = v_supplier;
  -- Quotes use VAT-inclusive prices (Billy 2026-11-30: cheapest per item, VAT-adjusted).
  v_php := round(case when p_vat_included then p_price else p_price * 1.12 end, 2);
  if not p_vat_included then
    v_desc := coalesce(v_desc, (select model from catalog_items where id = p_item)) || ' (₱' || trim(to_char(p_price, 'FM999,999,990.00')) || ' + 12% VAT)';
  end if;
  insert into supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, valid_until, source_file, description,
                               min_qty, for_company_id, posted_by, entered_price, vat_included, stock)
  values (null, p_item, v_supplier, v_php, v_date, p_valid_until,
          v_name || ' price list, posted in ARMINO4 on ' || to_char(v_today, 'YYYY-MM-DD'), v_desc,
          p_min_qty, p_for_company, auth.uid(), p_price, p_vat_included, coalesce(p_stock, 'in_stock'));
  update suppliers set prices_updated_at = now() where id = v_supplier;
end $$;

-- Removing a price removes its history for that audience, so the old price is not offered again.
create or replace function public.remove_my_price(p_item uuid, p_for_company uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_supplier uuid := public.require_supplier();
begin
  delete from supplier_prices
    where supplier_id = v_supplier and company_id is null and catalog_item_id = p_item and for_company_id is not distinct from p_for_company;
  update suppliers set prices_updated_at = now() where id = v_supplier;
end $$;

-- A product the app does not know yet: waits for review; unknown brands stay flagged by the checks.
create or replace function public.submit_supplier_product(p_type public.catalog_type, p_brand text, p_model text, p_datasheet_path text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_supplier uuid := public.require_supplier();
  v_id uuid;
begin
  if length(btrim(coalesce(p_brand, ''))) < 2 or length(btrim(coalesce(p_model, ''))) < 2 then raise exception 'Type the brand and model'; end if;
  if length(p_brand) > 60 or length(p_model) > 120 then raise exception 'Brand or model is too long'; end if;
  if p_datasheet_path is not null and split_part(p_datasheet_path, '/', 1) <> v_supplier::text then raise exception 'Upload the datasheet first'; end if;
  if (select count(*) from catalog_items where submitted_by_supplier = v_supplier and status = 'pending') >= 30 then
    raise exception 'You have 30 products waiting for review. Please wait for the ARMINO4 team.';
  end if;
  if exists (select 1 from catalog_items where company_id is null and status <> 'rejected'
               and lower(brand) = lower(btrim(p_brand)) and lower(model) = lower(btrim(p_model))) then
    raise exception 'This product is already in the list. Search for it and add your price there.';
  end if;
  insert into catalog_items (company_id, type, brand, model, specs, specs_source, datasheet_path, status, submitted_by_supplier, review_note)
  values (null, p_type, btrim(p_brand), btrim(p_model), '{}'::jsonb, null, p_datasheet_path, 'pending', v_supplier, nullif(btrim(left(coalesce(p_note, ''), 300)), ''))
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- 8. app team review
create or replace function public.admin_suppliers()
returns table (id uuid, name text, address text, contact text, phone text, email text, tin text, registered_at timestamptz, listed boolean,
               linked_companies integer, price_count integer, prices_updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.address, s.contact, s.phone, s.email, s.tin, s.registered_at, s.listed,
         (select count(*) from supplier_links l where l.supplier_id = s.id)::integer,
         (select count(*) from latest_prices lp where lp.supplier_id = s.id and lp.for_company_id is null and lp.company_id is null)::integer,
         s.prices_updated_at
  from suppliers s
  where public.is_platform_admin() and s.company_id is null
  order by (s.registered_at is not null and not s.listed) desc, s.registered_at desc nulls last, s.name
$$;

create or replace function public.admin_set_supplier_listed(p_supplier uuid, p_listed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_platform_admin();
  update suppliers set listed = coalesce(p_listed, false) where id = p_supplier and company_id is null;
  if not found then raise exception 'Supplier not found'; end if;
end $$;

create or replace function public.admin_pending_products()
returns table (id uuid, type public.catalog_type, brand text, model text, supplier_name text, datasheet_path text, review_note text, created_at timestamptz, known_brand boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.type, c.brand, c.model, s.name, c.datasheet_path, c.review_note, c.created_at,
         exists (select 1 from catalog_items k where k.company_id is null and k.status = 'approved' and lower(k.brand) = lower(c.brand))
  from catalog_items c left join suppliers s on s.id = c.submitted_by_supplier
  where public.is_platform_admin() and c.status = 'pending'
  order by c.created_at
$$;

create or replace function public.admin_review_product(p_item uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_platform_admin();
  update catalog_items set status = case when p_approve then 'approved' else 'rejected' end,
    review_note = coalesce(nullif(btrim(left(coalesce(p_note, ''), 300)), ''), review_note), updated_at = now()
    where id = p_item and status = 'pending';
  if not found then raise exception 'Product not found or already reviewed'; end if;
end $$;

-- ---------------------------------------------------------------- 9. installers and suppliers stay apart
create or replace function public.start_company(p_name text, p_full_name text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_company uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from profiles where user_id = auth.uid()) then
    raise exception 'You already belong to a company';
  end if;
  if exists (select 1 from supplier_members where user_id = auth.uid()) then
    raise exception 'This is a supplier account. Sign up with another email to start an installer company.';
  end if;
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'Company name is required'; end if;
  insert into companies (name) values (trim(p_name)) returning id into v_company;
  insert into profiles (user_id, company_id, role, full_name) values (auth.uid(), v_company, 'owner', nullif(trim(p_full_name), ''));
  return v_company;
end $$;

create or replace function public.supplier_members_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from supplier_members where user_id = new.user_id) then
    raise exception 'This is a supplier account. Sign up with another email to join an installer company.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_not_supplier on public.profiles;
create trigger profiles_not_supplier before insert on public.profiles for each row execute function public.supplier_members_guard();

-- ---------------------------------------------------------------- 10. grants
revoke all on function public.invite_supplier(text), public.revoke_supplier_invite(uuid), public.installer_suppliers(),
  public.supplier_invite_info(text), public.register_supplier(text, text, text, text, text, text, text, text, text),
  public.accept_supplier_link(text), public.my_supplier(), public.update_my_supplier(text, text, text, text, text, text, text, text),
  public.supplier_catalog(), public.my_supplier_prices(),
  public.save_my_price(uuid, uuid, numeric, boolean, integer, text, date, date, text), public.remove_my_price(uuid, uuid),
  public.submit_supplier_product(public.catalog_type, text, text, text, text),
  public.admin_suppliers(), public.admin_set_supplier_listed(uuid, boolean), public.admin_pending_products(), public.admin_review_product(uuid, boolean, text),
  public.supplier_members_guard()
  from public, anon;
grant execute on function public.invite_supplier(text), public.revoke_supplier_invite(uuid), public.installer_suppliers(),
  public.supplier_invite_info(text), public.register_supplier(text, text, text, text, text, text, text, text, text),
  public.accept_supplier_link(text), public.my_supplier(), public.update_my_supplier(text, text, text, text, text, text, text, text),
  public.supplier_catalog(), public.my_supplier_prices(),
  public.save_my_price(uuid, uuid, numeric, boolean, integer, text, date, date, text), public.remove_my_price(uuid, uuid),
  public.submit_supplier_product(public.catalog_type, text, text, text, text),
  public.admin_suppliers(), public.admin_set_supplier_listed(uuid, boolean), public.admin_pending_products(), public.admin_review_product(uuid, boolean, text)
  to authenticated;
-- The invite page opens before sign-up.
grant execute on function public.supplier_invite_info(text) to anon;
grant execute on function public.start_company(text, text) to authenticated;
