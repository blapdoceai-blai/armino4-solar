-- Migration 46 (2 Dec 2026): warranty claims with suppliers and brands.
--
-- A part fails at a client's site (an inverter, a battery, some panels). The installer logs the
-- failed part (serial, symptoms, error code, photos), files a claim with the supplier it bought from
-- or with the brand's service desk, and tracks it to the end: filed, under review, more info needed,
-- approved or rejected, replacement shipped, received, closed (replaced, repaired, credited ...).
--
-- * warranty_claims: one row per failed part, per client, optionally tied to a service ticket.
--   A claim number per company (WC-0001 ...). Each status stamps its date once (filed, decided,
--   shipped, received, closed). Filing sets a first follow-up 7 days later unless one is set.
-- * warranty_claim_events: the claim's log. Every status change is written by a trigger; notes and
--   follow-ups are added by either side.
-- * warranty_claim_files: photos and documents. The installer's are in the install-photos bucket
--   under <company>/<client>/claims/<claim>/; a supplier's are in supplier-files under
--   <supplier>/claims/<claim>/.
--
-- Suppliers (migration 34): a claim filed (not a draft) with a REGISTERED supplier is shared with that
-- supplier. The supplier sees only what the claim needs: installer name, product, serials, dates,
-- symptoms, photos and the log; never the client's name, address or contact. It answers through
-- supplier_update_claim (review, more info needed, approved, rejected, shipped, its case/RMA number,
-- courier and tracking, the replacement serial, a note) and can attach files. Receiving and closing
-- stay with the installer.
--
-- Staff (crew included) log and update claims; only owner, engineer and sales delete one.
-- RE-RUNNABLE: pasting this file twice finishes cleanly. Ends with a verification select.

-- ---------------------------------------------------------------- 1. tables
create table if not exists public.warranty_claims (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id          uuid not null references public.clients (id) on delete cascade,
  seq                integer not null,                                         -- WC-0001 per company
  ticket_id          uuid references public.service_tickets (id) on delete set null,
  warranty_code      text check (warranty_code is null or warranty_code ~ '^[a-z0-9_]{2,40}$'),
  part_type          text not null default 'inverter' check (part_type in ('panel', 'inverter', 'battery', 'protection', 'mounting', 'other')),
  product            text not null check (length(product) between 2 and 300),  -- brand and model
  serials            text check (serials is null or length(serials) <= 4000),  -- failed serials, one per line
  qty                integer not null default 1 check (qty between 1 and 999),
  installed_on       date,                                                     -- commissioning date, for the warranty start
  warranty_end_on    date,                                                     -- product warranty end at filing
  failed_on          date,
  error_code         text check (error_code is null or length(error_code) <= 120),
  symptoms           text check (symptoms is null or length(symptoms) <= 4000),
  checks_done        text check (checks_done is null or length(checks_done) <= 4000),  -- troubleshooting before claiming
  claim_to           text not null default 'supplier' check (claim_to in ('supplier', 'brand')),
  supplier_id        uuid references public.suppliers (id) on delete set null,
  contact            text check (contact is null or length(contact) <= 300),   -- brand service desk or supplier contact (name, email, phone)
  status             text not null default 'draft'
                       check (status in ('draft', 'filed', 'in_review', 'info_needed', 'approved', 'rejected', 'shipped', 'received', 'closed')),
  outcome            text check (outcome is null or outcome in ('replaced', 'repaired', 'credit', 'refund', 'rejected', 'withdrawn')),
  case_ref           text check (case_ref is null or length(case_ref) <= 80),  -- supplier's case / RMA number
  courier            text check (courier is null or length(courier) <= 200),   -- courier and tracking number
  new_serials        text check (new_serials is null or length(new_serials) <= 4000),
  filed_on           date,
  decided_on         date,
  shipped_on         date,
  received_on        date,
  closed_on          date,
  follow_up_on       date,
  cost_php           numeric(12,2) check (cost_php is null or cost_php >= 0),    -- what the claim cost the installer (freight, labour)
  credit_php         numeric(12,2) check (credit_php is null or credit_php >= 0),-- credit or refund received
  notes              text check (notes is null or length(notes) <= 4000),        -- internal, never shown to the supplier
  supplier_updated_at timestamptz,
  created_by         uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by         uuid default auth.uid() references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (company_id, seq),
  check (claim_to = 'brand' or supplier_id is not null or status = 'draft')
);
create index if not exists warranty_claims_client_idx on public.warranty_claims (client_id);
create index if not exists warranty_claims_company_idx on public.warranty_claims (company_id, status);
create index if not exists warranty_claims_supplier_idx on public.warranty_claims (supplier_id) where supplier_id is not null;

create table if not exists public.warranty_claim_events (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies (id) on delete cascade,
  claim_id     uuid not null references public.warranty_claims (id) on delete cascade,
  side         text not null check (side in ('installer', 'supplier')),
  kind         text not null check (kind in ('status', 'note', 'follow_up')),
  status       text,
  body         text check (body is null or length(body) <= 2000),
  author       text check (author is null or length(author) <= 120),
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists warranty_claim_events_claim_idx on public.warranty_claim_events (claim_id, created_at);
create index if not exists warranty_claim_events_company_idx on public.warranty_claim_events (company_id);

create table if not exists public.warranty_claim_files (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies (id) on delete cascade,
  claim_id     uuid not null references public.warranty_claims (id) on delete cascade,
  side         text not null default 'installer' check (side in ('installer', 'supplier')),
  bucket       text not null check (bucket in ('install-photos', 'supplier-files')),
  path         text not null unique,
  name         text not null check (length(name) between 1 and 200),
  caption      text check (caption is null or length(caption) <= 300),
  mime         text,
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  uploaded_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists warranty_claim_files_claim_idx on public.warranty_claim_files (claim_id);
create index if not exists warranty_claim_files_company_idx on public.warranty_claim_files (company_id);

-- ---------------------------------------------------------------- 2. triggers
create or replace function public.claim_author() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select full_name from profiles where user_id = auth.uid()),
                  (select coalesce(m.full_name, s.name) from supplier_members m join suppliers s on s.id = m.supplier_id where m.user_id = auth.uid()))
$$;
revoke all on function public.claim_author() from public, anon;

-- Claim number, company checks, status dates, first follow-up.
create or replace function public.guard_warranty_claim() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('warranty_claims'), hashtext(new.company_id::text));
    new.seq := coalesce((select max(seq) from warranty_claims where company_id = new.company_id), 0) + 1;
  else
    new.seq := old.seq;
    new.company_id := old.company_id;
    new.client_id := old.client_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  if not exists (select 1 from clients c where c.id = new.client_id and c.company_id = new.company_id) then
    raise exception 'The claim''s client belongs to another company';
  end if;
  if new.ticket_id is not null and not exists (select 1 from service_tickets t where t.id = new.ticket_id and t.client_id = new.client_id) then
    raise exception 'The claim''s service ticket belongs to another client';
  end if;
  -- An installer can only file with a supplier it can see (its own, linked or listed).
  if new.supplier_id is not null and (tg_op = 'INSERT' or new.supplier_id is distinct from old.supplier_id) then
    if public.my_supplier_id() is not null then raise exception 'A supplier cannot move a claim to another supplier'; end if;
    if not exists (select 1 from suppliers s where s.id = new.supplier_id and (s.company_id = new.company_id
                     or (s.company_id is null and (s.listed or exists (select 1 from supplier_links l where l.supplier_id = s.id and l.company_id = new.company_id)))))
    then raise exception 'Pick a supplier from your Suppliers tab'; end if;
  end if;
  -- Each step stamps its date once; going back keeps the history.
  if new.status <> 'draft' and new.filed_on is null then new.filed_on := v_today; end if;
  if new.status in ('approved', 'rejected') and new.decided_on is null then new.decided_on := v_today; end if;
  if new.status = 'shipped' and new.shipped_on is null then new.shipped_on := v_today; end if;
  if new.status = 'received' and new.received_on is null then new.received_on := v_today; end if;
  if new.status = 'closed' and new.closed_on is null then new.closed_on := v_today; end if;
  if new.status = 'rejected' and new.outcome is null then new.outcome := 'rejected'; end if;
  if new.status <> 'closed' then new.closed_on := null; end if;  -- reopening clears it
  if new.status <> 'draft' and new.follow_up_on is null and (tg_op = 'INSERT' or old.status = 'draft') then
    new.follow_up_on := new.filed_on + 7;
  end if;
  if new.status in ('closed', 'rejected') then new.follow_up_on := null; end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists warranty_claims_guard on public.warranty_claims;
create trigger warranty_claims_guard before insert or update on public.warranty_claims
  for each row execute function public.guard_warranty_claim();

-- Every status change goes in the log, from whichever side made it.
create or replace function public.log_warranty_claim_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into warranty_claim_events (company_id, claim_id, side, kind, status, author, created_by)
    values (new.company_id, new.id, case when public.my_supplier_id() is not null then 'supplier' else 'installer' end,
            'status', new.status, public.claim_author(), auth.uid());
  end if;
  return null;
end $$;
drop trigger if exists warranty_claims_log on public.warranty_claims;
create trigger warranty_claims_log after insert or update on public.warranty_claims
  for each row execute function public.log_warranty_claim_status();

-- Events and files take the claim's company; installer files sit in the claim's folder.
create or replace function public.guard_warranty_claim_child() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_claim warranty_claims%rowtype;
begin
  select * into v_claim from warranty_claims where id = new.claim_id;
  if not found then raise exception 'Claim not found'; end if;
  new.company_id := v_claim.company_id;
  if tg_table_name = 'warranty_claim_events' and auth.uid() is not null then
    new.author := coalesce(public.claim_author(), new.author);   -- the signed-in person, not a typed name
    new.created_by := auth.uid();
  end if;
  if tg_table_name = 'warranty_claim_files' then
    if new.side = 'installer' and (new.bucket <> 'install-photos'
        or new.path not like v_claim.company_id::text || '/' || v_claim.client_id::text || '/claims/' || v_claim.id::text || '/%') then
      raise exception 'Claim files must be stored under <company>/<client>/claims/<claim>/';
    end if;
    if new.side = 'supplier' and (new.bucket <> 'supplier-files' or v_claim.supplier_id is null
        or new.path not like v_claim.supplier_id::text || '/claims/' || v_claim.id::text || '/%') then
      raise exception 'Supplier claim files must be stored under <supplier>/claims/<claim>/';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists warranty_claim_events_guard on public.warranty_claim_events;
drop trigger if exists warranty_claim_files_guard on public.warranty_claim_files;
create trigger warranty_claim_events_guard before insert on public.warranty_claim_events
  for each row execute function public.guard_warranty_claim_child();
create trigger warranty_claim_files_guard before insert or update on public.warranty_claim_files
  for each row execute function public.guard_warranty_claim_child();

-- ---------------------------------------------------------------- 3. RLS (installer side)
alter table public.warranty_claims       enable row level security;
alter table public.warranty_claim_events enable row level security;
alter table public.warranty_claim_files  enable row level security;

drop policy if exists warranty_claims_staff_select on public.warranty_claims;
drop policy if exists warranty_claims_staff_insert on public.warranty_claims;
drop policy if exists warranty_claims_staff_update on public.warranty_claims;
drop policy if exists warranty_claims_staff_delete on public.warranty_claims;
create policy warranty_claims_staff_select on public.warranty_claims for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy warranty_claims_staff_insert on public.warranty_claims for insert to authenticated
  with check (company_id = public.current_company_id() and public.is_staff());
create policy warranty_claims_staff_update on public.warranty_claims for update to authenticated
  using (company_id = public.current_company_id() and public.is_staff())
  with check (company_id = public.current_company_id() and public.is_staff());
create policy warranty_claims_staff_delete on public.warranty_claims for delete to authenticated
  using (company_id = public.current_company_id() and public.can_edit());

-- The log is append-only for staff: notes are corrected by adding another note.
drop policy if exists warranty_claim_events_staff_select on public.warranty_claim_events;
drop policy if exists warranty_claim_events_staff_insert on public.warranty_claim_events;
create policy warranty_claim_events_staff_select on public.warranty_claim_events for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy warranty_claim_events_staff_insert on public.warranty_claim_events for insert to authenticated
  with check (company_id = public.current_company_id() and public.is_staff() and side = 'installer' and kind in ('note', 'follow_up'));

drop policy if exists warranty_claim_files_staff_select on public.warranty_claim_files;
drop policy if exists warranty_claim_files_staff_insert on public.warranty_claim_files;
drop policy if exists warranty_claim_files_staff_delete on public.warranty_claim_files;
create policy warranty_claim_files_staff_select on public.warranty_claim_files for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy warranty_claim_files_staff_insert on public.warranty_claim_files for insert to authenticated
  with check (company_id = public.current_company_id() and public.is_staff() and side = 'installer');
create policy warranty_claim_files_staff_delete on public.warranty_claim_files for delete to authenticated
  using (company_id = public.current_company_id() and side = 'installer' and (public.can_edit() or (public.is_staff() and uploaded_by = auth.uid())));

revoke all on public.warranty_claims, public.warranty_claim_events, public.warranty_claim_files from anon;
grant select, insert, update, delete on public.warranty_claims to authenticated;
grant select, insert on public.warranty_claim_events to authenticated;
grant select, insert, delete on public.warranty_claim_files to authenticated;
grant select, insert, update, delete on public.warranty_claims, public.warranty_claim_events, public.warranty_claim_files to service_role;

-- ---------------------------------------------------------------- 4. supplier side
-- A claim is shared with its supplier once filed, and only with a registered supplier account.
create or replace function public.claim_shared_with_me(p_claim uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from warranty_claims c
                 where c.id = p_claim and c.status <> 'draft' and c.claim_to = 'supplier'
                   and c.supplier_id is not null and c.supplier_id = public.my_supplier_id())
$$;
revoke all on function public.claim_shared_with_me(uuid) from public, anon;
grant execute on function public.claim_shared_with_me(uuid) to authenticated;

-- The supplier may read the installer's photos of a claim filed with it (install-photos bucket).
create or replace function public.claim_file_shared(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from warranty_claim_files f where f.path = p_path and f.bucket = 'install-photos' and public.claim_shared_with_me(f.claim_id))
$$;
revoke all on function public.claim_file_shared(text) from public, anon;
grant execute on function public.claim_file_shared(text) to authenticated;

drop policy if exists "suppliers read claim photos" on storage.objects;
create policy "suppliers read claim photos" on storage.objects for select to authenticated
  using (bucket_id = 'install-photos' and public.my_supplier_id() is not null and public.claim_file_shared(name));

-- The claims filed with the signed-in supplier. No client name, address or contact; no internal notes or costs.
create or replace function public.supplier_claims()
returns table (id uuid, claim_no text, company_name text, part_type text, product text, serials text, qty integer,
               installed_on date, warranty_end_on date, failed_on date, error_code text, symptoms text, checks_done text,
               status text, outcome text, case_ref text, courier text, new_serials text,
               filed_on date, decided_on date, shipped_on date, received_on date, closed_on date, updated_at timestamptz,
               files jsonb, events jsonb)
language sql stable security definer set search_path = public as $$
  select c.id, 'WC-' || lpad(c.seq::text, 4, '0'), coalesce(nullif(btrim(co.brand_name), ''), co.name),
         c.part_type, c.product, c.serials, c.qty, c.installed_on, c.warranty_end_on, c.failed_on, c.error_code, c.symptoms, c.checks_done,
         c.status, c.outcome, c.case_ref, c.courier, c.new_serials,
         c.filed_on, c.decided_on, c.shipped_on, c.received_on, c.closed_on, c.updated_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'side', f.side, 'bucket', f.bucket, 'path', f.path, 'name', f.name,
                                                       'caption', f.caption, 'mime', f.mime, 'created_at', f.created_at) order by f.created_at)
                   from warranty_claim_files f where f.claim_id = c.id), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('side', e.side, 'kind', e.kind, 'status', e.status, 'body', e.body,
                                                       'author', e.author, 'created_at', e.created_at) order by e.created_at)
                   from warranty_claim_events e where e.claim_id = c.id and e.kind <> 'follow_up'), '[]'::jsonb)
  from warranty_claims c join companies co on co.id = c.company_id
  where c.supplier_id = public.my_supplier_id() and c.status <> 'draft' and c.claim_to = 'supplier'
  order by (c.status in ('closed', 'rejected')), c.filed_on desc, c.seq desc
$$;
revoke all on function public.supplier_claims() from public, anon;
grant execute on function public.supplier_claims() to authenticated;

-- The supplier's answer. Blank fields keep what is there; the status moves only along the supplier's steps.
create or replace function public.supplier_update_claim(p_claim uuid, p_status text default null, p_case_ref text default null,
  p_courier text default null, p_new_serials text default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_supplier uuid := public.require_supplier();
  v_claim warranty_claims%rowtype;
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 2000)), '');
begin
  select * into v_claim from warranty_claims where id = p_claim for update;
  if not found or not public.claim_shared_with_me(p_claim) then raise exception 'Claim not found'; end if;
  if v_claim.status = 'closed' then raise exception 'The installer closed this claim'; end if;
  if p_status is not null and p_status not in ('in_review', 'info_needed', 'approved', 'rejected', 'shipped') then
    raise exception 'A supplier can set: in review, more info needed, approved, rejected or shipped';
  end if;
  if p_status = 'rejected' and v_note is null then raise exception 'Say why the claim is rejected'; end if;
  if p_status = 'info_needed' and v_note is null then raise exception 'Say what information you need'; end if;
  update warranty_claims set
    status = coalesce(p_status, status),
    case_ref = coalesce(nullif(btrim(left(p_case_ref, 80)), ''), case_ref),
    courier = coalesce(nullif(btrim(left(p_courier, 200)), ''), courier),
    new_serials = coalesce(nullif(btrim(left(p_new_serials, 4000)), ''), new_serials),
    supplier_updated_at = now(),
    -- The installer follows up on the supplier's answer the next day.
    follow_up_on = case when coalesce(p_status, status) in ('rejected', 'closed') then null
                        when p_status is not null or v_note is not null then (now() at time zone 'Asia/Manila')::date + 1
                        else follow_up_on end
  where id = p_claim;
  if v_note is not null then
    insert into warranty_claim_events (company_id, claim_id, side, kind, body, author, created_by)
    values (v_claim.company_id, p_claim, 'supplier', 'note', v_note, public.claim_author(), auth.uid());
  end if;
end $$;
revoke all on function public.supplier_update_claim(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.supplier_update_claim(uuid, text, text, text, text, text) to authenticated;

-- A file the supplier uploaded to supplier-files/<supplier>/claims/<claim>/ (RMA form, shipping slip, test report).
create or replace function public.supplier_add_claim_file(p_claim uuid, p_path text, p_name text, p_mime text default null,
  p_size bigint default null, p_caption text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_supplier uuid := public.require_supplier();
  v_id uuid;
begin
  if not public.claim_shared_with_me(p_claim) then raise exception 'Claim not found'; end if;
  if (select count(*) from warranty_claim_files where claim_id = p_claim and side = 'supplier') >= 20 then
    raise exception 'A claim takes up to 20 supplier files';
  end if;
  insert into warranty_claim_files (company_id, claim_id, side, bucket, path, name, caption, mime, size_bytes)
  select c.company_id, c.id, 'supplier', 'supplier-files', p_path, left(btrim(p_name), 200), nullif(btrim(left(coalesce(p_caption, ''), 300)), ''), p_mime, p_size
  from warranty_claims c where c.id = p_claim
  returning id into v_id;
  update warranty_claims set supplier_updated_at = now() where id = p_claim;
  return v_id;
end $$;
revoke all on function public.supplier_add_claim_file(uuid, text, text, text, bigint, text) from public, anon;
grant execute on function public.supplier_add_claim_file(uuid, text, text, text, bigint, text) to authenticated;

-- Count for the supplier's tab badge: open claims waiting on the supplier.
create or replace function public.supplier_open_claims() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from warranty_claims c
  where c.supplier_id = public.my_supplier_id() and c.claim_to = 'supplier' and c.status in ('filed', 'in_review', 'approved')
$$;
revoke all on function public.supplier_open_claims() from public, anon;
grant execute on function public.supplier_open_claims() to authenticated;

-- ---------------------------------------------------------------- 5. verification
select
  to_regclass('public.warranty_claims') is not null as claims_table,
  to_regclass('public.warranty_claim_events') is not null as events_table,
  to_regclass('public.warranty_claim_files') is not null as files_table,
  (select count(*) from pg_policies where schemaname = 'public'
     and tablename in ('warranty_claims', 'warranty_claim_events', 'warranty_claim_files')) = 9 as policies,
  exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'suppliers read claim photos') as supplier_photo_policy,
  exists (select 1 from pg_proc where proname = 'supplier_update_claim') as supplier_functions,
  exists (select 1 from storage.buckets where id = 'install-photos') and exists (select 1 from storage.buckets where id = 'supplier-files') as buckets_from_28_and_34;
