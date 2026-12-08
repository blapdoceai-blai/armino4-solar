-- 8 Dec 2026 (Billy): Solo counts a client the same way as the free trial. A client uses 1 of the month's 30 when
-- its purchasing list is first opened OR its quote is made, whichever comes first, never twice (the second is a
-- free re-issue within 90 days). Past the 30, with no ₱150 extra quote, a new client stays closed: no shared
-- supplier prices, purchasing list or quote, and the app shows only its system size.
--
-- How: migration 77's has_active_plan() opened everything for any running plan. It now means a plan with no
-- monthly cap (Team, Enterprise). Solo goes through open_price_list -> claim_quote like the trial, where the
-- 30-a-month cap of migration 79 applies. Supplier price RLS, client_prices, boms / bom_lines / quotes and
-- create-quote all use these helpers, so nothing else changes.
-- Clients a Solo company already quoted keep their quote_usage row, so they stay open.
--
-- RE-RUNNABLE. Ends with a verification select (all true).

create or replace function public.has_active_plan(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  -- Unlimited plans only (Team, Enterprise). Solo is counted per client (migration 80).
  select coalesce((select b.plan in ('team', 'enterprise')
                      and (b.plan_until is null and b.plan = 'enterprise' or b.plan_until > now())
                     from company_billing b where b.company_id = p_company), false)
$$;
comment on function public.has_active_plan(uuid) is 'A plan with no quote cap is running (Team, Enterprise): every price and list is open. Solo and the trial open per client.';

-- Billy 8 Dec 2026: no quote amount of a locked client anywhere. Quotes, purchasing lists and supplier prices of a
-- client that was never opened are already unreadable (migration 77 RLS); the sales dashboard and reminders only
-- use sent quotes, which were counted. Job costing could still start from an old DRAFT quote: it now needs the
-- client opened too (same function as migration 42, plus that check).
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
  -- Migration 80: quote amounts only for a client whose purchasing list was opened (or with Team / Enterprise).
  if not public.price_list_ever_open(v_company, p_client) then
    raise exception 'Open the purchasing list for this client first: its quote amounts are locked until then';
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

-- Check: all true.
select
  (select prosrc like '%''team'', ''enterprise''%' from pg_proc where proname = 'has_active_plan') as solo_counts_per_client,
  exists (select 1 from pg_proc where proname = 'open_price_list') and exists (select 1 from pg_proc where proname = 'plan_quotes_this_month') as needs_77_and_79,
  (select prosrc like '%price_list_ever_open%' from pg_proc where proname = 'start_job_costing') as job_costing_locked;
