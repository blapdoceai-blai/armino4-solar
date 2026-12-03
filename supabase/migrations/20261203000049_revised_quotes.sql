-- 3 Dec 2026: revised quotes. When a client says the price is too high, the installer changes the quote
-- (drop net metering, a cheaper option, a discount) and issues it again:
--   * quotes.revision          1 for a client's first quote, then 2, 3 … (create-quote sets it)
--   * quotes.replaces_quote_id the client's previous quote that this one revises
--   * proposals.superseded_by  an older open proposal link is withdrawn when a newer link is made for
--                              the same client; the old link then shows "replaced by a newer proposal"
--                              and points to the new one.
-- No data changes: existing quotes read as Rev 1, existing proposals as not superseded.

alter table public.quotes add column if not exists revision integer not null default 1 check (revision >= 1);
alter table public.quotes add column if not exists replaces_quote_id uuid references public.quotes (id) on delete set null;
comment on column public.quotes.revision is 'Revision number for this client (1 = first quote)';
comment on column public.quotes.replaces_quote_id is 'The client''s earlier quote that this one revises';

alter table public.proposals add column if not exists superseded_by uuid references public.proposals (id) on delete set null;
comment on column public.proposals.superseded_by is 'Newer proposal link for the same client that replaced this one (this one is then withdrawn)';
create index if not exists proposals_superseded_by on public.proposals (superseded_by);

-- Check (run after pasting): all true.
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quotes' and column_name = 'revision') as quotes_revision,
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quotes' and column_name = 'replaces_quote_id') as quotes_replaces,
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'proposals' and column_name = 'superseded_by') as proposals_superseded_by;
