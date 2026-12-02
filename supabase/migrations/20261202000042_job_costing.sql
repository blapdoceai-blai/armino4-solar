-- 2 Dec 2026: job costing. Per client job, what was actually spent (materials bought, labour,
-- permits, transport, rentals, subcontractors, other) against what was quoted, and the real margin.
--
-- * job_costing: one row per client. The quoted baseline is frozen from a quote's price snapshot
--   (equipment at supplier cost, markup, labour, permits, contingency, and the priced materials
--   lines), plus the contract price (the signed online total, else the quote total).
-- * job_cost_entries: each actual cost, and each charge to the client after signing (extra work
--   billed, or a discount given).
-- * start_job_costing(client, quote): picks the baseline (signed proposal > Approved quote > latest
--   sent quote > latest quote, or the quote given) and freezes it. Pressing it again re-freezes.
-- * job_costing_dashboard(months, include_test): margins per tracked job for the Sales tab.
--
-- Costs and margins are internal: owner, engineer and sales only. Crew and portal clients see nothing.
--
-- RE-RUNNABLE: pasting this file twice finishes cleanly. Ends with a verification select.

-- ---------------------------------------------------------------- 1. tables
create table if not exists public.job_costing (
  id                      uuid primary key default gen_random_uuid(),
  company_id              uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id               uuid not null unique references public.clients (id) on delete cascade,
  quote_id                uuid references public.quotes (id) on delete set null,
  quote_no                text,
  option_label            public.option_label,
  basis                   text not null check (basis in ('signed', 'approved', 'sent', 'latest', 'chosen')),
  price_php               numeric(12,2) not null check (price_php >= 0),   -- contract price before extras/discounts
  quoted_equipment_php    numeric(12,2),   -- null: no quote holds the cost breakdown of the signed option
  quoted_markup_php       numeric(12,2),
  quoted_labor_php        numeric(12,2),
  quoted_permits_php      numeric(12,2),
  quoted_contingency_php  numeric(12,2),
  quoted_lines            jsonb not null default '[]'::jsonb check (jsonb_typeof(quoted_lines) = 'array'),
  baseline_set_at         timestamptz not null default now(),
  closed_on               date,            -- all costs in: the margin is final
  notes                   text check (notes is null or length(notes) <= 4000),
  updated_by              uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at              timestamptz not null default now(),
  created_at              timestamptz not null default now()
);
create index if not exists job_costing_company_idx on public.job_costing (company_id);
comment on table public.job_costing is 'Job costing per client: quoted baseline frozen from a quote, contract price, closed date. Owner/engineer/sales only.';

create table if not exists public.job_cost_entries (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default public.current_company_id() references public.companies (id) on delete cascade,
  client_id    uuid not null references public.clients (id) on delete cascade,
  kind         text not null default 'cost' check (kind in ('cost', 'charge')),
  category     text not null,
  description  text not null check (length(btrim(description)) between 1 and 300),
  quote_line   integer check (quote_line is null or (quote_line >= 0 and quote_line < 1000)),  -- index into job_costing.quoted_lines
  qty          numeric(12,3) check (qty is null or qty > 0),
  amount_php   numeric(12,2) not null check (amount_php >= 0 and amount_php < 1e9),
  spent_on     date not null default ((now() at time zone 'Asia/Manila')::date),
  paid_to      text check (paid_to is null or length(paid_to) <= 160),
  note         text check (note is null or length(note) <= 1000),
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  check ((kind = 'cost' and category in ('materials', 'labour', 'permits', 'transport', 'rental', 'subcontract', 'other'))
      or (kind = 'charge' and category in ('extra', 'discount'))),
  check (quote_line is null or category = 'materials')
);
create index if not exists job_cost_entries_company_idx on public.job_cost_entries (company_id);
create index if not exists job_cost_entries_client_idx on public.job_cost_entries (client_id);
comment on table public.job_cost_entries is 'Actual job costs, and extras/discounts charged to the client after signing. Owner/engineer/sales only.';

drop trigger if exists job_costing_company on public.job_costing;
create trigger job_costing_company before insert or update on public.job_costing
  for each row execute function public.assert_same_company('clients', 'client_id');
drop trigger if exists job_cost_entries_company on public.job_cost_entries;
create trigger job_cost_entries_company before insert or update on public.job_cost_entries
  for each row execute function public.assert_same_company('clients', 'client_id');
drop trigger if exists job_costing_touch on public.job_costing;
create trigger job_costing_touch before update on public.job_costing
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- 2. access: owner, engineer, sales
alter table public.job_costing enable row level security;
alter table public.job_cost_entries enable row level security;

do $$
declare t text;
begin
  foreach t in array array['job_costing', 'job_cost_entries'] loop
    execute format('drop policy if exists %1$s_editor_select on public.%1$I', t);
    execute format('drop policy if exists %1$s_editor_insert on public.%1$I', t);
    execute format('drop policy if exists %1$s_editor_update on public.%1$I', t);
    execute format('drop policy if exists %1$s_editor_delete on public.%1$I', t);
    execute format($f$create policy %1$s_editor_select on public.%1$I for select to authenticated
                      using (company_id = public.current_company_id() and public.can_edit())$f$, t);
    execute format($f$create policy %1$s_editor_insert on public.%1$I for insert to authenticated
                      with check (company_id = public.current_company_id() and public.can_edit())$f$, t);
    execute format($f$create policy %1$s_editor_update on public.%1$I for update to authenticated
                      using (company_id = public.current_company_id() and public.can_edit())
                      with check (company_id = public.current_company_id() and public.can_edit())$f$, t);
    execute format($f$create policy %1$s_editor_delete on public.%1$I for delete to authenticated
                      using (company_id = public.current_company_id() and public.can_edit())$f$, t);
  end loop;
end $$;

revoke all on public.job_costing, public.job_cost_entries from anon;
grant select, insert, update, delete on public.job_costing, public.job_cost_entries to authenticated;
grant select, insert, update, delete on public.job_costing, public.job_cost_entries to service_role;

-- ---------------------------------------------------------------- 3. freeze the quoted baseline
-- The quote's price snapshot (create-quote) holds totals {equipmentPhp, markupPhp, laborPhp,
-- permitsPhp, contingencyPhp, totalPhp} and the priced materials lines of the quoted option.
create or replace function public.start_job_costing(p_client uuid, p_quote uuid default null)
returns public.job_costing
language plpgsql security definer set search_path = public as $$
declare
  v_company uuid := public.current_company_id();
  v_quote   uuid;
  v_basis   text;
  v_price   numeric;
  v_option  public.option_label;
  q         record;
  sp        record;
  v_row     public.job_costing;
begin
  if auth.uid() is null or v_company is null then
    raise exception 'Sign in first';
  end if;
  if not public.can_edit() then
    raise exception 'Only the owner, engineers and sales can see job costs';
  end if;
  if not exists (select 1 from clients c where c.id = p_client and c.company_id = v_company) then
    raise exception 'Client not found';
  end if;

  if p_quote is not null then
    select q2.id, q2.total_php, d.option_label into q
    from quotes q2 join designs d on d.id = q2.design_id
    where q2.id = p_quote and q2.company_id = v_company and d.client_id = p_client;
    if q.id is null then
      raise exception 'That quote is not one of this client''s quotes';
    end if;
    v_quote := q.id; v_basis := 'chosen'; v_price := q.total_php; v_option := q.option_label;
  else
    -- 1. Signed online: the price the client signed, costs from the latest quote of that option's design.
    select p.accepted_total_php, p.accepted_option, p.quote_id,
           coalesce(p.accepted_design_id,
                    (select d.id from designs d where d.client_id = p.client_id and d.option_label = p.accepted_option
                     order by d.created_at desc limit 1)) as design_id
      into sp
    from proposals p
    where p.client_id = p_client and p.company_id = v_company
      and p.status in ('accepted', 'paid') and p.signed_at is not null
    order by p.signed_at desc limit 1;
    if sp.accepted_total_php is not null then
      v_basis := 'signed'; v_price := sp.accepted_total_php; v_option := sp.accepted_option;
      select q2.id into v_quote
      from quotes q2
      where q2.design_id = sp.design_id and q2.company_id = v_company
        and coalesce(q2.price_snapshot ->> 'draft', 'false') <> 'true'
      order by coalesce(q2.id = sp.quote_id, false) desc, q2.created_at desc limit 1;
    else
      -- 2. Approved by hand, 3. latest sent, 4. latest quote of any kind.
      select q2.id, q2.total_php, d.option_label,
             case when q2.status = 'approved' then 'approved'
                  when q2.status in ('sent', 'rejected', 'expired') then 'sent'
                  else 'latest' end as basis
        into q
      from quotes q2 join designs d on d.id = q2.design_id
      where d.client_id = p_client and q2.company_id = v_company
      order by (q2.status = 'approved') desc,
               (q2.status in ('sent', 'rejected', 'expired') and coalesce(q2.price_snapshot ->> 'draft', 'false') <> 'true') desc,
               q2.created_at desc
      limit 1;
      if q.id is null then
        raise exception 'Make a quote for this client first: job costs are compared with the quoted costs';
      end if;
      v_quote := q.id; v_basis := q.basis; v_price := q.total_php; v_option := q.option_label;
    end if;
  end if;

  select q2.quote_no,
         nullif(q2.price_snapshot #>> '{totals,equipmentPhp}', '')::numeric as eq,
         nullif(q2.price_snapshot #>> '{totals,markupPhp}', '')::numeric as mk,
         nullif(q2.price_snapshot #>> '{totals,laborPhp}', '')::numeric as lab,
         nullif(q2.price_snapshot #>> '{totals,permitsPhp}', '')::numeric as per,
         nullif(q2.price_snapshot #>> '{totals,contingencyPhp}', '')::numeric as con,
         case when jsonb_typeof(q2.price_snapshot -> 'lines') = 'array' then
           (select coalesce(jsonb_agg(jsonb_build_object(
                     'description', l ->> 'description', 'section', l ->> 'section',
                     'qty', l -> 'qty', 'unitPricePhp', l -> 'unitPricePhp', 'supplier', l ->> 'supplier') order by n), '[]'::jsonb)
            from jsonb_array_elements(q2.price_snapshot -> 'lines') with ordinality as x(l, n))
         else '[]'::jsonb end as lines
    into q
  from quotes q2 where q2.id = v_quote;

  insert into job_costing as j (company_id, client_id, quote_id, quote_no, option_label, basis, price_php,
                                quoted_equipment_php, quoted_markup_php, quoted_labor_php, quoted_permits_php,
                                quoted_contingency_php, quoted_lines, baseline_set_at, updated_by)
  values (v_company, p_client, v_quote, q.quote_no, v_option, v_basis, coalesce(v_price, 0),
          q.eq, q.mk, q.lab, q.per, q.con, coalesce(q.lines, '[]'::jsonb), now(), auth.uid())
  on conflict (client_id) do update set
    quote_id = excluded.quote_id, quote_no = excluded.quote_no, option_label = excluded.option_label,
    basis = excluded.basis, price_php = excluded.price_php,
    quoted_equipment_php = excluded.quoted_equipment_php, quoted_markup_php = excluded.quoted_markup_php,
    quoted_labor_php = excluded.quoted_labor_php, quoted_permits_php = excluded.quoted_permits_php,
    quoted_contingency_php = excluded.quoted_contingency_php, quoted_lines = excluded.quoted_lines,
    baseline_set_at = now(), updated_by = auth.uid()
  returning * into v_row;

  -- Materials entries that pointed at lines of the old baseline no longer match: keep them, unlinked.
  update job_cost_entries e set quote_line = null
  where e.client_id = p_client and e.quote_line is not null
    and e.quote_line >= jsonb_array_length(v_row.quoted_lines);

  return v_row;
end $$;
revoke all on function public.start_job_costing(uuid, uuid) from public, anon;
grant execute on function public.start_job_costing(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- 4. margins for the Sales tab
-- Per tracked job: contract price (+ extras − discounts), quoted cost (equipment at supplier cost +
-- labour + permits), actual cost by category, and both margins. A job counts in the period when it
-- was closed in it, or is still open. Owners and sales only (same as the sales dashboard).
create or replace function public.job_costing_dashboard(p_months integer default 12, p_include_test boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_company uuid := public.current_company_id();
  v_months  integer := least(greatest(coalesce(p_months, 12), 1), 36);
  v_today   date := (now() at time zone 'Asia/Manila')::date;
  v_from    date;
  v_out     jsonb;
begin
  if auth.uid() is null or v_company is null then
    raise exception 'Sign in first';
  end if;
  if not public.current_role_is('owner', 'sales') then
    raise exception 'Only the owner and sales can see the sales dashboard';
  end if;
  v_from := (date_trunc('month', v_today) - make_interval(months => v_months - 1))::date;

  with jobs as (
    select j.client_id, c.name, c.is_test, j.option_label::text as option_label, j.quote_no, j.basis,
           j.price_php, j.closed_on,
           j.quoted_equipment_php is not null as has_quoted_costs,
           coalesce(j.quoted_equipment_php, 0) + coalesce(j.quoted_labor_php, 0) + coalesce(j.quoted_permits_php, 0) as quoted_cost_php,
           coalesce(sum(e.amount_php) filter (where e.kind = 'cost'), 0) as actual_cost_php,
           coalesce(sum(e.amount_php) filter (where e.kind = 'charge' and e.category = 'extra'), 0) as extras_php,
           coalesce(sum(e.amount_php) filter (where e.kind = 'charge' and e.category = 'discount'), 0) as discounts_php,
           count(e.id) filter (where e.kind = 'cost') as cost_entries,
           jsonb_build_object(
             'materials',   coalesce(sum(e.amount_php) filter (where e.kind = 'cost' and e.category = 'materials'), 0),
             'labour',      coalesce(sum(e.amount_php) filter (where e.kind = 'cost' and e.category = 'labour'), 0),
             'permits',     coalesce(sum(e.amount_php) filter (where e.kind = 'cost' and e.category = 'permits'), 0),
             'other',       coalesce(sum(e.amount_php) filter (where e.kind = 'cost' and e.category not in ('materials', 'labour', 'permits')), 0)
           ) as actual_by_category
    from job_costing j
    join clients c on c.id = j.client_id
    left join job_cost_entries e on e.client_id = j.client_id
    where j.company_id = v_company
      and (p_include_test or not c.is_test)
      and (j.closed_on is null or j.closed_on >= v_from)
    group by j.client_id, c.name, c.is_test, j.option_label, j.quote_no, j.basis, j.price_php, j.closed_on,
             j.quoted_equipment_php, j.quoted_labor_php, j.quoted_permits_php
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_today,
    'jobs', coalesce(jsonb_agg(jsonb_build_object(
              'client_id', client_id, 'name', name, 'is_test', is_test, 'option', option_label, 'quote_no', quote_no,
              'basis', basis, 'price_php', price_php, 'extras_php', extras_php, 'discounts_php', discounts_php,
              'quoted_cost_php', quoted_cost_php, 'has_quoted_costs', has_quoted_costs,
              'actual_cost_php', actual_cost_php, 'cost_entries', cost_entries,
              'actual_by_category', actual_by_category, 'closed_on', closed_on)
            order by closed_on desc nulls first, name), '[]'::jsonb)
  ) into v_out
  from jobs;
  return v_out;
end $$;
revoke all on function public.job_costing_dashboard(integer, boolean) from public, anon;
grant execute on function public.job_costing_dashboard(integer, boolean) to authenticated;

-- ---------------------------------------------------------------- 5. verification
select
  exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'job_costing') as job_costing_table,
  exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'job_cost_entries') as job_cost_entries_table,
  (select count(*) from pg_policies where schemaname = 'public' and tablename in ('job_costing', 'job_cost_entries')) = 8 as policies,
  exists (select 1 from pg_proc where proname = 'start_job_costing') as start_function,
  exists (select 1 from pg_proc where proname = 'job_costing_dashboard') as dashboard_function;
