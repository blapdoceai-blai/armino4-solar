-- 2 Dec 2026: sales dashboard. Per company: quotes sent, proposals opened and signed, win rate,
-- signed revenue and kWp sold per month (Asia/Manila months), the pipeline by stage
-- (lead -> quoted -> signed -> permits -> installing -> commissioned, plus lost), and the
-- Good/Better/Best mix. Built only from data the app already keeps (quotes, proposals with e-sign,
-- permit steps, installation jobs). Owners and sales see it; engineers, crew and portal clients don't.
--
-- clients.is_test: test clients (like "TEST E2E") stay out of the numbers unless the user asks for them.
--
-- RE-RUNNABLE: pasting this file twice finishes cleanly. Ends with a verification select.

-- ---------------------------------------------------------------- 1. test clients
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'clients' and column_name = 'is_test') then
    alter table public.clients add column is_test boolean not null default false;
    -- First run only: mark clients named like a test ("TEST E2E", "Test client"). A re-run never
    -- re-marks a client the user has since said is real.
    update public.clients set is_test = true where name ~* '(^|[^a-z])test([^a-z]|$)';
  end if;
end $$;
comment on column public.clients.is_test is 'Test client: left out of the sales dashboard unless "Include test clients" is ticked';

-- ---------------------------------------------------------------- 2. approval date on quotes
-- "Approved" pressed in the app changes only the status (the browser may not write approved_at),
-- so stamp the time here. The proposal function already sets approved_at when the client signs.
create or replace function public.quotes_stamp_approved() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'approved' and new.approved_at is null then
    new.approved_at := now();
  end if;
  return new;
end $$;
drop trigger if exists quotes_stamp_approved on public.quotes;
create trigger quotes_stamp_approved before insert or update of status on public.quotes
  for each row execute function public.quotes_stamp_approved();

-- ---------------------------------------------------------------- 3. dashboard
-- Definitions (also shown on the screen):
-- * Quote sent: a non-DRAFT quote marked sent / approved / rejected / expired, or one made into a
--   proposal link. Month = its issue date.
-- * Deal won: one per client, the latest of (a) a signed online proposal, (b) a quote marked Approved.
--   Value = the signed option's total; kWp = that option's design. Month = the signing/approval date.
-- * Win rate: of the clients first quoted in the period, the share who have signed since.
-- * Stage: how far a client has got (commissioned > installing > permits > signed > quoted > lead);
--   "lost" = not signed and the latest quote was rejected, expired, or is past its valid-until date.
create or replace function public.sales_dashboard(p_months integer default 12, p_include_test boolean default false)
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

  with
  cl as (
    select c.id, c.name, c.is_test
    from clients c
    where c.company_id = v_company and (p_include_test or not c.is_test)
  ),
  sent as (
    select q.id, q.quote_no, d.client_id, d.option_label::text as option_label, q.total_php,
           q.status::text as status, q.valid_until, q.created_at,
           coalesce(q.issued_on, (q.created_at at time zone 'Asia/Manila')::date) as sent_on,
           case when jsonb_typeof(d.results #> '{production,kWp}') = 'number'
                then (d.results #>> '{production,kWp}')::numeric end as kwp
    from quotes q
    join designs d on d.id = q.design_id
    join cl on cl.id = d.client_id
    where q.company_id = v_company
      and coalesce(q.price_snapshot ->> 'draft', 'false') <> 'true'
      and (q.status <> 'draft' or exists (select 1 from proposals p where p.quote_id = q.id))
  ),
  pr as (
    select p.id, p.client_id, p.quote_id, p.status::text as status, p.created_at, p.first_viewed_at,
           p.signed_at, p.paid_at, p.paid_amount_php, p.accepted_option::text as accepted_option,
           p.accepted_total_php, p.accepted_design_id
    from proposals p
    join cl on cl.id = p.client_id
    where p.company_id = v_company
  ),
  won_all as (
    select pr.client_id, pr.signed_at as won_at, pr.accepted_option as option_label,
           pr.accepted_total_php as total_php, 1 as pref,
           coalesce(pr.accepted_design_id,
                    (select d.id from designs d where d.client_id = pr.client_id and d.option_label::text = pr.accepted_option
                     order by d.created_at desc limit 1)) as design_id
    from pr
    where pr.signed_at is not null and pr.status in ('accepted', 'paid')
    union all
    select s.client_id, coalesce(q.approved_at, q.created_at), s.option_label, s.total_php, 2, q.design_id
    from sent s join quotes q on q.id = s.id
    where s.status = 'approved'
  ),
  won as (
    select distinct on (w.client_id)
           w.client_id, w.won_at, (w.won_at at time zone 'Asia/Manila')::date as won_on,
           w.option_label, w.total_php,
           case when jsonb_typeof(d.results #> '{production,kWp}') = 'number'
                then (d.results #>> '{production,kWp}')::numeric end as kwp
    from won_all w
    left join designs d on d.id = w.design_id
    order by w.client_id, w.won_at desc, w.pref
  ),
  last_q as (
    select distinct on (s.client_id) s.client_id, s.quote_no, s.option_label, s.total_php, s.status,
           s.valid_until, s.sent_on, s.kwp
    from sent s
    order by s.client_id, s.sent_on desc, s.created_at desc
  ),
  perm as (
    select ps.client_id,
           bool_or(ps.status in ('preparing', 'submitted', 'approved', 'rejected')) as active
    from permit_steps ps join cl on cl.id = ps.client_id
    group by ps.client_id
  ),
  inst as (
    select j.client_id, j.status::text as status, j.commissioned_on, j.start_on
    from install_jobs j join cl on cl.id = j.client_id
  ),
  stage as (
    select cl.id as client_id, cl.name, cl.is_test,
           case
             when i.status in ('commissioned', 'handed_over') or i.commissioned_on is not null then 'commissioned'
             when i.client_id is not null then 'installing'
             when coalesce(pm.active, false) then 'permits'
             when w.client_id is not null then 'signed'
             when lq.client_id is null then 'lead'
             when lq.status in ('rejected', 'expired') or lq.valid_until < v_today then 'lost'
             else 'quoted'
           end as stage,
           coalesce(w.total_php, lq.total_php) as value_php,
           coalesce(w.kwp, lq.kwp) as kwp,
           coalesce(w.option_label, lq.option_label) as option_label,
           w.won_on, lq.sent_on, lq.quote_no, lq.valid_until
    from cl
    left join won w on w.client_id = cl.id
    left join last_q lq on lq.client_id = cl.id
    left join perm pm on pm.client_id = cl.id
    left join inst i on i.client_id = cl.id
  ),
  months as (
    select gs::date as m
    from generate_series(v_from::timestamp, date_trunc('month', v_today::timestamp), interval '1 month') gs
  ),
  monthly as (
    select m.m,
      (select count(*) from sent s where date_trunc('month', s.sent_on)::date = m.m) as quotes_sent,
      (select count(distinct s.client_id) from sent s where date_trunc('month', s.sent_on)::date = m.m) as clients_quoted,
      (select count(*) from pr where date_trunc('month', pr.created_at at time zone 'Asia/Manila')::date = m.m) as proposals_sent,
      (select count(*) from pr where pr.first_viewed_at is not null
         and date_trunc('month', pr.first_viewed_at at time zone 'Asia/Manila')::date = m.m) as proposals_opened,
      (select count(*) from won w where date_trunc('month', w.won_on)::date = m.m) as deals_won,
      (select coalesce(sum(w.total_php), 0) from won w where date_trunc('month', w.won_on)::date = m.m) as revenue_php,
      (select coalesce(sum(w.kwp), 0) from won w where date_trunc('month', w.won_on)::date = m.m) as kwp_sold,
      (select coalesce(sum(pr.paid_amount_php), 0) from pr where pr.paid_at is not null
         and date_trunc('month', pr.paid_at at time zone 'Asia/Manila')::date = m.m) as deposits_php
    from months m
  ),
  cohort as (
    select s.client_id from sent s group by s.client_id having min(s.sent_on) >= v_from
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_today,
    'months', (select coalesce(jsonb_agg(jsonb_build_object(
                 'month', to_char(m, 'YYYY-MM'), 'quotes_sent', quotes_sent, 'clients_quoted', clients_quoted,
                 'proposals_sent', proposals_sent, 'proposals_opened', proposals_opened, 'deals_won', deals_won,
                 'revenue_php', revenue_php, 'kwp_sold', round(kwp_sold, 2), 'deposits_php', deposits_php) order by m), '[]'::jsonb)
               from monthly),
    'win_rate', jsonb_build_object(
                 'clients_quoted', (select count(*) from cohort),
                 'clients_won', (select count(*) from cohort c join won w on w.client_id = c.client_id)),
    'mix', (select coalesce(jsonb_agg(jsonb_build_object(
              'option', o.label,
              'quoted', (select count(*) from sent s where s.option_label = o.label and s.sent_on >= v_from),
              'won', (select count(*) from won w where w.option_label = o.label and w.won_on >= v_from),
              'revenue_php', (select coalesce(sum(w.total_php), 0) from won w where w.option_label = o.label and w.won_on >= v_from),
              'kwp', (select round(coalesce(sum(w.kwp), 0), 2) from won w where w.option_label = o.label and w.won_on >= v_from))
              order by o.n), '[]'::jsonb)
            from (values (1, 'Good'), (2, 'Better'), (3, 'Best')) o(n, label)),
    'pipeline', (select coalesce(jsonb_agg(jsonb_build_object(
                   'stage', st.stage, 'clients', st.n, 'value_php', st.v, 'kwp', round(st.k, 2))), '[]'::jsonb)
                 from (select stage, count(*) as n, coalesce(sum(value_php), 0) as v, coalesce(sum(kwp), 0) as k
                       from stage group by stage) st),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', client_id, 'name', name, 'stage', stage, 'option', option_label, 'value_php', value_php,
                  'kwp', round(kwp, 2), 'quote_no', quote_no, 'sent_on', sent_on, 'won_on', won_on,
                  'valid_until', valid_until, 'is_test', is_test)
                  order by coalesce(won_on, sent_on) desc nulls last, name), '[]'::jsonb)
                from (select * from stage order by coalesce(won_on, sent_on) desc nulls last, name limit 500) s),
    'test_clients', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name), '[]'::jsonb)
                     from clients c where c.company_id = v_company and c.is_test)
  ) into v_out;

  return v_out;
end $$;
revoke all on function public.sales_dashboard(integer, boolean) from public, anon;
grant execute on function public.sales_dashboard(integer, boolean) to authenticated;

-- ---------------------------------------------------------------- 4. verification
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'clients' and column_name = 'is_test') as clients_is_test,
  exists (select 1 from pg_trigger where tgname = 'quotes_stamp_approved') as approved_stamp_trigger,
  exists (select 1 from pg_proc where proname = 'sales_dashboard') as dashboard_function,
  (select count(*) from public.clients where is_test) as test_clients_marked;
