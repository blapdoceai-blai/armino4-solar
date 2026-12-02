-- 1 Dec 2026 (Phase 2, doc 01 module 9 / doc 05): permit and Meralco tracker per client.
--
-- The checklist itself (steps, what each office asks for, legal deadlines) lives in the web app
-- (apps/web/src/permits.ts) so it can be dated and updated without a migration. The database keeps
-- what the installer did: the status and dates of each step, which requirements are ticked, and the
-- documents filed against each step.
--
-- doc 06 sketches `permits (job_id, …)`; there is no jobs table yet (installation is Phase 3), so a
-- step belongs to the client. When jobs arrive, a job_id column can be added and back-filled.

create type public.permit_status as enum ('not_started', 'preparing', 'submitted', 'approved', 'rejected', 'not_needed');

create table public.permit_steps (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id     uuid not null references public.clients (id) on delete cascade,
  code          text not null check (code ~ '^[a-z0-9_]{2,40}$'),   -- step code from the app's checklist (e.g. lgu_electrical)
  status        public.permit_status not null default 'not_started',
  submitted_on  date,
  approved_on   date,
  reference_no  text check (reference_no is null or length(reference_no) <= 120),   -- permit no., Meralco application no. …
  notes         text check (notes is null or length(notes) <= 2000),
  checked       text[] not null default '{}',                       -- requirement codes ticked by hand
  updated_by    uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at    timestamptz not null default now(),
  unique (client_id, code),
  check (approved_on is null or submitted_on is null or approved_on >= submitted_on)
);
create index on public.permit_steps (company_id);

create type public.permit_doc_kind as enum ('upload', 'drawing_set', 'quote');

create table public.permit_documents (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id     uuid not null references public.clients (id) on delete cascade,
  step_code     text not null check (step_code ~ '^[a-z0-9_]{2,40}$'),
  req_code      text check (req_code is null or req_code ~ '^[a-z0-9_]{2,40}$'),   -- the requirement this file satisfies
  kind          public.permit_doc_kind not null default 'upload',
  name          text not null check (length(name) between 1 and 200),
  bucket        text not null check (bucket in ('permit-docs', 'quote-pdfs')),
  path          text not null,
  quote_id      uuid references public.quotes (id) on delete cascade,  -- kind = quote: the PDF already stored by create-quote
  mime          text,
  size_bytes    bigint check (size_bytes is null or size_bytes >= 0),
  detail        jsonb not null default '{}'::jsonb,                     -- drawing set: option, revision, issue date
  uploaded_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  -- Files the installer uploads live under their own company and client folder; a quote points at its own PDF.
  check ((kind = 'quote' and bucket = 'quote-pdfs' and quote_id is not null)
      or (kind <> 'quote' and bucket = 'permit-docs' and quote_id is null))
);
create index on public.permit_documents (company_id);
create index on public.permit_documents (client_id);

create trigger permit_steps_company     before insert or update on public.permit_steps     for each row execute function public.assert_same_company('clients', 'client_id');
create trigger permit_documents_company before insert or update on public.permit_documents for each row execute function public.assert_same_company('clients', 'client_id');
create trigger permit_steps_touch       before update on public.permit_steps for each row execute function public.touch_updated_at();

-- A filed document must sit in this company's and this client's folder, and an attached quote must
-- be one of this client's quotes with that exact PDF. Stops pointing a row at another tenant's file.
create or replace function public.guard_permit_document() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.bucket = 'permit-docs' and new.path not like new.company_id::text || '/' || new.client_id::text || '/%' then
    raise exception 'Permit files must be stored under <company>/<client>/';
  end if;
  if new.kind = 'quote' and not exists (
    select 1 from public.quotes q join public.designs d on d.id = q.design_id
    where q.id = new.quote_id and d.client_id = new.client_id and q.company_id = new.company_id and q.pdf_path = new.path) then
    raise exception 'That quote PDF does not belong to this client';
  end if;
  return new;
end $$;
create trigger permit_documents_guard before insert or update on public.permit_documents
  for each row execute function public.guard_permit_document();

-- ---------------------------------------------------------------- RLS
alter table public.permit_steps     enable row level security;
alter table public.permit_documents enable row level security;

do $$
declare t text;
begin
  foreach t in array array['permit_steps', 'permit_documents'] loop
    execute format($f$create policy %1$s_staff_select on public.%1$I for select to authenticated
                      using (company_id = public.current_company_id() and public.is_staff())$f$, t);
    execute format($f$create policy %1$s_staff_insert on public.%1$I for insert to authenticated
                      with check (company_id = public.current_company_id() and public.can_edit())$f$, t);
    execute format($f$create policy %1$s_staff_update on public.%1$I for update to authenticated
                      using (company_id = public.current_company_id() and public.can_edit())
                      with check (company_id = public.current_company_id() and public.can_edit())$f$, t);
    execute format($f$create policy %1$s_staff_delete on public.%1$I for delete to authenticated
                      using (company_id = public.current_company_id() and public.can_edit())$f$, t);
  end loop;
end $$;

revoke all on public.permit_steps, public.permit_documents from anon;
grant select, insert, update, delete on public.permit_steps, public.permit_documents to authenticated;
grant select, insert, update, delete on public.permit_steps, public.permit_documents to service_role;

-- ---------------------------------------------------------------- storage: permit-docs (private)
-- Paths: <company_id>/<client_id>/<file>. Signed permits, receipts, CFEI, Meralco forms, scans of the
-- PEE-sealed plans, and the app's drawing set (HTML, printable to PDF).
insert into storage.buckets (id, name, public, file_size_limit)
values ('permit-docs', 'permit-docs', false, 26214400)   -- 25 MB per file
on conflict (id) do nothing;

create policy "staff read permit docs" on storage.objects for select to authenticated
  using (bucket_id = 'permit-docs'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.is_staff());
create policy "editors upload permit docs" on storage.objects for insert to authenticated
  with check (bucket_id = 'permit-docs'
              and (storage.foldername(name))[1] = public.current_company_id()::text
              and public.can_edit());
create policy "editors delete permit docs" on storage.objects for delete to authenticated
  using (bucket_id = 'permit-docs'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.can_edit());
