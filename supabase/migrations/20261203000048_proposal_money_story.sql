-- 3 Dec 2026, doc 08 (client proposal page): the money story, the 24-hour day, service terms, and the
-- client's "Save proposal" and "Book site visit" buttons.
--
-- Reconciled with doc 08 §6 instead of new tables where the app already has them:
-- - `proposals` (migration 26) stays the proposal table. Doc 08's design_id, version, status, share_token,
--   valid_until and price are its quote_id/accepted_design_id, content.version, status, token, expires_on and
--   the per-option totals. The doc 08 settings (escalation, export credit, wait, fixed charges, financing) and
--   the hourly results are frozen inside `content` with each option (content.options[].story), so the page always
--   shows the numbers the client was sent. No separate hourly_results table.
-- - `proposal_events` (migration 26/40) takes doc 08's opened / saved / book_visit events.
-- New here: company proposal defaults and service terms, and proposal_requests (what the client sent).

-- ---------------------------------------------------------------- company settings
alter table public.companies add column if not exists proposal_defaults jsonb not null default '{}'::jsonb
  check (jsonb_typeof(proposal_defaults) = 'object');
alter table public.companies add column if not exists service_terms jsonb not null default '{}'::jsonb
  check (jsonb_typeof(service_terms) = 'object');
comment on column public.companies.proposal_defaults is
  'Doc 08 §2 defaults for new proposal links: escalation, netMeteringWaitMonths, fixedChargesPhp, degradation, netMetering, exportCreditPhpPerKwh, loadProfile, financing {downPct, months, annualRate}, batteryReplacementYear, omPhpPerYear. Checked by the proposal function (engine parseProposalSettings).';
comment on column public.companies.service_terms is
  'Doc 08 §10 shown to clients: workmanship_yr, response_hr, onsite_hr, monitoring (bool), coverage (text)';

-- ---------------------------------------------------------------- events
alter table public.proposal_events drop constraint if exists proposal_events_kind_check;
alter table public.proposal_events add constraint proposal_events_kind_check
  check (kind in ('created','viewed','opened','saved','book_visit','accepted','checkout','paid','marked_paid','withdrawn','payment_mismatch'));

-- ---------------------------------------------------------------- what the client sends from the page
create table if not exists public.proposal_requests (
  id              uuid primary key default gen_random_uuid(),
  proposal_id     uuid not null references public.proposals (id) on delete cascade,
  company_id      uuid not null references public.companies (id) on delete cascade,
  kind            text not null check (kind in ('save', 'visit')),
  name            text check (name is null or length(name) between 2 and 120),
  mobile          text check (mobile is null or mobile ~ '^\+?[0-9 ()-]{7,20}$'),
  email           text check (email is null or (length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  preferred_date  date,
  preferred_time  text check (preferred_time is null or preferred_time in ('morning', 'afternoon', 'any')),
  note            text check (note is null or length(note) <= 500),
  status          text not null default 'new' check (status in ('new', 'done', 'cancelled')),
  handled_by      uuid references auth.users (id) on delete set null,
  handled_at      timestamptz,
  created_at      timestamptz not null default now(),
  check (mobile is not null or email is not null),
  check (kind <> 'visit' or preferred_date is not null)
);
create index if not exists proposal_requests_company on public.proposal_requests (company_id, status, created_at desc);
create index if not exists proposal_requests_proposal on public.proposal_requests (proposal_id);

drop trigger if exists proposal_requests_company on public.proposal_requests;
create trigger proposal_requests_company before insert or update on public.proposal_requests
  for each row execute function public.assert_same_company('proposals', 'proposal_id');

alter table public.proposal_requests enable row level security;
-- Owner, engineer and sales (can_edit, like proposals since migration 44; not crew) see them and mark them done.
-- Only the proposal function (service role) creates them.
drop policy if exists proposal_requests_staff_select on public.proposal_requests;
create policy proposal_requests_staff_select on public.proposal_requests for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
drop policy if exists proposal_requests_staff_update on public.proposal_requests;
create policy proposal_requests_staff_update on public.proposal_requests for update to authenticated
  using (company_id = public.current_company_id() and public.can_edit())
  with check (company_id = public.current_company_id() and public.can_edit());

-- Staff may change only the status and who handled it.
create or replace function public.guard_proposal_request() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and (
       new.proposal_id is distinct from old.proposal_id or new.company_id is distinct from old.company_id
    or new.kind is distinct from old.kind or new.name is distinct from old.name or new.mobile is distinct from old.mobile
    or new.email is distinct from old.email or new.preferred_date is distinct from old.preferred_date
    or new.preferred_time is distinct from old.preferred_time or new.note is distinct from old.note
    or new.created_at is distinct from old.created_at) then
    raise exception 'Only the status of a client request can change';
  end if;
  if new.status is distinct from old.status then
    new.handled_by := auth.uid();
    new.handled_at := now();
  end if;
  return new;
end $$;
drop trigger if exists proposal_requests_guard on public.proposal_requests;
create trigger proposal_requests_guard before update on public.proposal_requests
  for each row execute function public.guard_proposal_request();

revoke all on public.proposal_requests from anon, authenticated;
grant select, update on public.proposal_requests to authenticated;
grant select, insert, update, delete on public.proposal_requests to service_role;
