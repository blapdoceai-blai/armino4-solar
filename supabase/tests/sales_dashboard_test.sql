-- Sales dashboard (migration 35): applies twice; owners and sales see only their own company's
-- numbers; engineers, crew and portal clients are refused; test clients stay out unless asked for;
-- quotes sent, proposals opened, deals won, revenue, kWp, deposits, win rate, mix and stages add up.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000035_sales_dashboard.sql

create or replace function public.t_expect_error(q text, label text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    raise notice 'ok   (blocked) %: %', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL %: expected an error but the statement succeeded', label;
end $$;
create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
grant execute on function public.t_expect_error(text, text), public.t_expect(boolean, text) to authenticated, anon, service_role;
select public.t_expect(true, 'migration 35 applies twice without errors');

insert into public.companies (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000003'), ('a0000000-0000-0000-0000-000000000004'),
  ('a0000000-0000-0000-0000-000000000009'), ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales'),
  ('a0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'engineer'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'client'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');

-- Clients made after the migration: is_test defaults to false; mark the test one by hand.
insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Signed online'),     -- proposal signed + deposit, installing
  ('c0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Approved by hand'),  -- quote marked Approved, permits
  ('c0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'Waiting'),           -- quote sent, proposal opened
  ('c0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'Said no'),           -- quote rejected
  ('c0000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000000', 'New lead'),          -- only a draft quote
  ('c0000000-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-000000000000', 'TEST E2E'),          -- test client, commissioned
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'Other company');
update public.clients set is_test = true where name = 'TEST E2E';

insert into public.designs (id, company_id, client_id, option_label, assumptions, results) values
  ('d0000000-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Better', '{}', '{"production":{"kWp":12.6}}'),
  ('d0000000-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Best',   '{}', '{"production":{"kWp":15.12}}'),
  ('d0000000-0000-0000-0000-000000000021', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'Good',   '{}', '{"production":{"kWp":6.3}}'),
  ('d0000000-0000-0000-0000-000000000031', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000003', 'Better', '{}', '{"production":{"kWp":8.82}}'),
  ('d0000000-0000-0000-0000-000000000041', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000004', 'Good',   '{}', '{"production":{"kWp":5.04}}'),
  ('d0000000-0000-0000-0000-000000000051', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000005', 'Better', '{}', '{"production":{"kWp":7.56}}'),
  ('d0000000-0000-0000-0000-000000000061', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000006', 'Best',   '{}', '{"production":{"kWp":20}}'),
  ('d0000000-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'Good',   '{}', '{"production":{"kWp":99}}');

-- Dates in this month (Manila), so every number lands in the last month of the series.
create temporary table t_now as select (now() at time zone 'Asia/Manila')::date as today;
grant select on t_now to authenticated;

insert into public.quotes (id, company_id, design_id, status, total_php, issued_on, valid_until, quote_no, price_snapshot) values
  ('f0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000011', 'sent',     800000, (select today from t_now), (select today + 30 from t_now), 'Q-1', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000021', 'sent',     400000, (select today from t_now), (select today + 30 from t_now), 'Q-2', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000031', 'draft',    600000, (select today from t_now), (select today + 30 from t_now), 'Q-3', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000041', 'rejected', 300000, (select today from t_now), (select today + 30 from t_now), 'Q-4', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000051', 'draft',    500000, (select today from t_now), (select today + 30 from t_now), 'Q-5', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000061', 'approved', 1500000, (select today from t_now), (select today + 30 from t_now), 'Q-6', '{"draft":false}'),
  ('f0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-0000000000b1', 'approved', 9000000, (select today from t_now), (select today + 30 from t_now), 'Q-B', '{"draft":false}');

-- Client 1 signs the Best option online (the quote's own option was Better) and pays the deposit.
insert into public.proposals (id, company_id, quote_id, client_id, token, content, content_sha256, status, deposit_pct, expires_on,
                              first_viewed_at, accepted_option, accepted_design_id, accepted_total_php, signer_name, signed_at,
                              paid_at, paid_amount_php, deposit_php) values
  ('e0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000001', repeat('a', 43), '{}', 'x', 'paid', 0.3, (select today + 30 from t_now),
   now(), 'Best', 'd0000000-0000-0000-0000-000000000012', 950000, 'Client One', now(), now(), 285000, 285000),
-- Client 3: quote still "draft" in the list, but a proposal link was made and opened, so it counts as sent.
  ('e0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-000000000003',
   'c0000000-0000-0000-0000-000000000003', repeat('c', 43), '{}', 'x', 'open', 0.3, (select today + 30 from t_now),
   now(), null, null, null, null, null, null, null, null);

-- Client 2: approved by hand (status only, like the browser). The approval date is stamped.
update public.quotes set status = 'approved' where id = 'f0000000-0000-0000-0000-000000000002';
select public.t_expect((select approved_at is not null from public.quotes where id = 'f0000000-0000-0000-0000-000000000002'),
  'pressing Approved stamps the approval time');

insert into public.permit_steps (company_id, client_id, code, status) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'lgu_electrical', 'submitted');
insert into public.install_jobs (company_id, client_id, option_label, status) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Best', 'in_progress'),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000006', 'Best', 'commissioned');

-- ---------------------------------------------------------------- owner A
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
create temporary table t_d as select public.sales_dashboard(12, false) as d;
select public.t_expect((select jsonb_array_length(d -> 'months') = 12 from t_d), 'twelve months in the series');
select public.t_expect((select (d -> 'months' -> 11 ->> 'month') = to_char((select today from t_now), 'YYYY-MM') from t_d), 'last month is this Manila month');
select public.t_expect((select (d -> 'months' -> 11 ->> 'quotes_sent')::int = 4 from t_d), 'quotes sent: 2 sent + rejected + proposal link (not the draft, not test, not company B)');
select public.t_expect((select (d -> 'months' -> 11 ->> 'proposals_opened')::int = 2 from t_d), 'two proposals opened');
select public.t_expect((select (d -> 'months' -> 11 ->> 'deals_won')::int = 2 from t_d), 'two deals won (online signature, approved by hand)');
select public.t_expect((select (d -> 'months' -> 11 ->> 'revenue_php')::numeric = 1350000 from t_d), 'revenue = signed Best 950k + approved Good 400k');
select public.t_expect((select (d -> 'months' -> 11 ->> 'kwp_sold')::numeric = 21.42 from t_d), 'kWp sold uses the signed option (15.12 + 6.3)');
select public.t_expect((select (d -> 'months' -> 11 ->> 'deposits_php')::numeric = 285000 from t_d), 'deposits collected');
select public.t_expect((select (d -> 'win_rate' ->> 'clients_quoted')::int = 4 and (d -> 'win_rate' ->> 'clients_won')::int = 2 from t_d), 'win rate 2 of 4 clients quoted');
select public.t_expect((select (m ->> 'won')::int = 1 and (m ->> 'revenue_php')::numeric = 950000
                        from t_d, jsonb_array_elements(d -> 'mix') m where m ->> 'option' = 'Best'), 'mix: Best won once, ₱950k');
select public.t_expect((select (m ->> 'quoted')::int = 2 from t_d, jsonb_array_elements(d -> 'mix') m where m ->> 'option' = 'Good'), 'mix: Good quoted twice');
select public.t_expect((select string_agg(c ->> 'name' || '=' || (c ->> 'stage'), ',' order by c ->> 'name')
                        = 'Approved by hand=permits,New lead=lead,Said no=lost,Signed online=installing,Waiting=quoted'
                        from t_d, jsonb_array_elements(d -> 'clients') c), 'stages per client');
select public.t_expect((select (p ->> 'value_php')::numeric = 950000 from t_d, jsonb_array_elements(d -> 'pipeline') p where p ->> 'stage' = 'installing'), 'pipeline value at installing');
select public.t_expect((select d -> 'test_clients' -> 0 ->> 'name' = 'TEST E2E' from t_d), 'test clients are listed so they can be put back');

create temporary table t_dt as select public.sales_dashboard(3, true) as d;
select public.t_expect((select jsonb_array_length(d -> 'months') = 3 from t_dt), 'three-month view');
select public.t_expect((select (d -> 'months' -> 2 ->> 'revenue_php')::numeric = 2850000 from t_dt), 'including test clients adds TEST E2E');
select public.t_expect((select count(*) = 1 from t_dt, jsonb_array_elements(d -> 'clients') c where c ->> 'stage' = 'commissioned'), 'TEST E2E is commissioned');

update public.clients set is_test = false where name = 'TEST E2E';
select public.t_expect((select (public.sales_dashboard(12, false) -> 'win_rate' ->> 'clients_won')::int = 3), 'owner can mark a test client as real');
update public.clients set is_test = true where name = 'TEST E2E';

-- ---------------------------------------------------------------- other roles
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect((select (public.sales_dashboard() -> 'months' -> 11 ->> 'deals_won')::int = 2), 'sales sees the dashboard');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
select public.t_expect_error($q$select public.sales_dashboard()$q$, 'engineer cannot see the sales dashboard');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect_error($q$select public.sales_dashboard()$q$, 'crew cannot see the sales dashboard');
update public.clients set is_test = false where name = 'TEST E2E';
select public.t_expect((select is_test from public.clients where name = 'TEST E2E'), 'crew cannot change a test flag');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect_error($q$select public.sales_dashboard()$q$, 'portal client cannot see the sales dashboard');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select (public.sales_dashboard() -> 'months' -> 11 ->> 'revenue_php')::numeric = 9000000), 'company B sees only its own revenue');
select public.t_expect((select jsonb_array_length(public.sales_dashboard() -> 'clients') = 1), 'company B sees only its own client');
reset role;
set role anon;
select public.t_expect_error($q$select public.sales_dashboard()$q$, 'signed-out visitors cannot call it');
reset role;
