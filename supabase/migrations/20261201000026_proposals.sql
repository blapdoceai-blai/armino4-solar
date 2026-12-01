-- 1 Dec 2026: online proposal link. The installer turns a quote into a link the client opens on a
-- phone: compare Good/Better/Best, accept one, sign on screen, and pay a deposit through the
-- installer's own PayMongo account (GCash, Maya, QR Ph, card) or by the bank details the installer typed.
--
-- The client never signs in. Every public read and write goes through the `proposal` Edge Function,
-- which finds the proposal by its unguessable token with the service role. Staff only read these
-- tables (RLS: their own company); all writes are the function's.

-- ---------------------------------------------------------------- company settings
alter table public.companies add column deposit_pct numeric(5,4) not null default 0.30
  check (deposit_pct >= 0 and deposit_pct <= 1);
alter table public.companies add column payment_instructions text
  check (payment_instructions is null or length(payment_instructions) <= 1500);
comment on column public.companies.deposit_pct is 'Default deposit asked on an online proposal (0.3 = 30% of the accepted option)';
comment on column public.companies.payment_instructions is 'Bank or GCash details shown to the client when paying the deposit outside PayMongo';

-- Each installer's own PayMongo secret key: deposits go to the installer, never to ARMINO4.
-- No policies and no grants to anon/authenticated: only the service role (Edge Functions) can read it.
create table public.company_payment_keys (
  company_id         uuid primary key references public.companies (id) on delete cascade,
  paymongo_secret    text not null check (paymongo_secret ~ '^sk_(test|live)_[A-Za-z0-9]+$'),
  key_hint           text not null,          -- last 4 characters, shown to staff
  livemode           boolean not null,
  updated_by         uuid references auth.users (id) on delete set null,
  updated_at         timestamptz not null default now()
);
alter table public.company_payment_keys enable row level security;
revoke all on public.company_payment_keys from anon, authenticated;

-- ---------------------------------------------------------------- proposals
create type public.proposal_status as enum ('open', 'accepted', 'paid', 'withdrawn');

create table public.proposals (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies (id) on delete cascade,
  quote_id           uuid not null references public.quotes (id) on delete cascade,
  client_id          uuid not null references public.clients (id) on delete cascade,
  token              text not null unique check (token ~ '^[A-Za-z0-9_-]{32,}$'),
  content            jsonb not null,        -- frozen options, prices and terms the client sees
  content_sha256     text not null,         -- hash of content, kept with the signature
  status             public.proposal_status not null default 'open',
  deposit_pct        numeric(5,4) not null check (deposit_pct >= 0 and deposit_pct <= 1),
  expires_on         date not null,         -- the quote's valid-until date
  first_viewed_at    timestamptz,
  last_viewed_at     timestamptz,
  view_count         integer not null default 0,
  accepted_option    public.option_label,
  accepted_design_id uuid references public.designs (id) on delete set null,
  accepted_total_php numeric(12,2),
  deposit_php        numeric(12,2),
  signer_name        text,
  signer_email       text,
  signature_path     text,                  -- storage: proposal-signatures/<company_id>/<proposal_id>.png
  consent_text       text,
  signed_at          timestamptz,
  signed_ip          text,
  signed_user_agent  text,
  checkout_id        text,                  -- PayMongo checkout session (cs_…)
  paid_at            timestamptz,
  paid_amount_php    numeric(12,2),
  paid_method        text,                  -- gcash, paymaya, card, qrph … or 'manual'
  paid_note          text,
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  check (status = 'open' or status = 'withdrawn' or (accepted_option is not null and signed_at is not null and signer_name is not null)),
  check (status <> 'paid' or paid_at is not null)
);
create index on public.proposals (company_id);
create index on public.proposals (client_id);
create index on public.proposals (quote_id);

create trigger proposals_company before insert or update on public.proposals
  for each row execute function public.assert_same_company('quotes', 'quote_id');

-- What the client agreed to can never change after the link is made.
create or replace function public.guard_proposal_frozen() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.content is distinct from old.content or new.content_sha256 is distinct from old.content_sha256
     or new.token is distinct from old.token or new.quote_id is distinct from old.quote_id
     or new.company_id is distinct from old.company_id or new.client_id is distinct from old.client_id then
    raise exception 'A proposal''s content and link cannot change; make a new proposal instead';
  end if;
  if old.signed_at is not null and (new.signed_at is distinct from old.signed_at or new.signer_name is distinct from old.signer_name
     or new.accepted_option is distinct from old.accepted_option or new.accepted_total_php is distinct from old.accepted_total_php
     or new.signature_path is distinct from old.signature_path) then
    raise exception 'A signed proposal cannot be changed';
  end if;
  return new;
end $$;
create trigger proposals_frozen before update on public.proposals
  for each row execute function public.guard_proposal_frozen();

-- Audit trail: views, signing, payments, withdrawals (with IP and browser for the signature).
create table public.proposal_events (
  id           bigint generated always as identity primary key,
  proposal_id  uuid not null references public.proposals (id) on delete cascade,
  company_id   uuid not null references public.companies (id) on delete cascade,
  kind         text not null check (kind in ('created','viewed','accepted','checkout','paid','marked_paid','withdrawn')),
  at           timestamptz not null default now(),
  ip           text,
  user_agent   text,
  actor        uuid references auth.users (id) on delete set null,
  detail       jsonb not null default '{}'::jsonb
);
create index on public.proposal_events (proposal_id);

alter table public.proposals       enable row level security;
alter table public.proposal_events enable row level security;

-- Staff read their company's proposals; nobody writes them except the Edge Function (service role).
create policy proposals_staff_select on public.proposals for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy proposal_events_staff_select on public.proposal_events for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
-- Client portal users (if the installer invites them) see their own proposals.
create policy proposals_portal_select on public.proposals for select to authenticated
  using (exists (select 1 from public.clients c where c.id = proposals.client_id and c.portal_user_id = auth.uid()));

revoke all on public.proposals, public.proposal_events from anon, authenticated;
grant select on public.proposals, public.proposal_events to authenticated;
grant select, insert, update, delete on public.proposals, public.proposal_events, public.company_payment_keys to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------------------------------------------------------------- signatures (private bucket)
insert into storage.buckets (id, name, public) values ('proposal-signatures', 'proposal-signatures', false)
on conflict (id) do nothing;
create policy "staff read proposal signatures" on storage.objects for select to authenticated
  using (bucket_id = 'proposal-signatures'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.is_staff());
