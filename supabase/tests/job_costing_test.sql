-- Job costing (migration 42): applies twice; the quoted baseline is frozen from the right quote
-- (signed online > Approved > sent > latest, or the one chosen); costs and charges stay inside the
-- company and away from crew and portal clients; the Sales tab margins add up and are owner/sales only.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000042_job_costing.sql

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
select public.t_expect(true, 'migration 42 applies twice without errors');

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

insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Signed online'),
  ('c0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Approved by hand'),
  ('c0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'No quote yet'),
  ('c0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'Signed other option'),
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'Other company');
update public.clients set portal_user_id = 'a0000000-0000-0000-0000-000000000009' where id = 'c0000000-0000-0000-0000-000000000001';

insert into public.designs (id, company_id, client_id, option_label, assumptions, results) values
  ('d0000000-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Better', '{}', '{}'),
  ('d0000000-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Best',   '{}', '{}'),
  ('d0000000-0000-0000-0000-000000000021', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'Good',   '{}', '{}'),
  ('d0000000-0000-0000-0000-000000000041', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000004', 'Good',   '{}', '{}'),
  ('d0000000-0000-0000-0000-000000000042', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000004', 'Best',   '{}', '{}'),
  ('d0000000-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'Good',   '{}', '{}');

-- Price snapshots as create-quote writes them (totals + priced lines of the quoted option).
insert into public.quotes (id, company_id, design_id, status, total_php, quote_no, price_snapshot) values
  ('f0000000-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000011', 'sent', 800000, 'Q-11',
   '{"draft":false,"totals":{"equipmentPhp":500000,"markupPhp":100000,"laborPhp":120000,"permitsPhp":30000,"contingencyPhp":50000,"totalPhp":800000},
     "lines":[{"description":"Panel","section":"panels","qty":20,"unitPricePhp":7000,"supplier":"S1","priceDate":"2026-12-01"}]}'),
  ('f0000000-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000012', 'draft', 950000, 'Q-12',
   '{"draft":false,"totals":{"equipmentPhp":600000,"markupPhp":120000,"laborPhp":140000,"permitsPhp":40000,"contingencyPhp":50000,"totalPhp":950000},
     "lines":[{"description":"Panel","section":"panels","qty":24,"unitPricePhp":7000,"supplier":"S1","priceDate":"2026-12-01"},
              {"description":"Inverter","section":"inverter","qty":1,"unitPricePhp":150000,"supplier":"S2","priceDate":"2026-12-01"},
              {"description":"Mounting","section":"mounting","qty":1,"unitPricePhp":null,"supplier":null,"priceDate":null}]}'),
  ('f0000000-0000-0000-0000-000000000021', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000021', 'sent', 400000, 'Q-21',
   '{"draft":false,"totals":{"equipmentPhp":250000,"markupPhp":50000,"laborPhp":60000,"permitsPhp":20000,"contingencyPhp":20000,"totalPhp":400000},"lines":[]}'),
  ('f0000000-0000-0000-0000-000000000022', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000021', 'approved', 420000, 'Q-22',
   '{"draft":false,"totals":{"equipmentPhp":260000,"markupPhp":52000,"laborPhp":60000,"permitsPhp":20000,"contingencyPhp":28000,"totalPhp":420000},"lines":[]}'),
  ('f0000000-0000-0000-0000-000000000041', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000041', 'sent', 300000, 'Q-41',
   '{"draft":false,"totals":{"equipmentPhp":200000,"markupPhp":40000,"laborPhp":40000,"permitsPhp":10000,"contingencyPhp":10000,"totalPhp":300000},"lines":[]}'),
  ('f0000000-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-0000000000b1', 'approved', 9000000, 'Q-B',
   '{"draft":false,"totals":{"equipmentPhp":1,"markupPhp":0,"laborPhp":0,"permitsPhp":0,"contingencyPhp":0,"totalPhp":9000000},"lines":[]}');

-- Client 1 signs Best online from quote Q-11 (Better); Best has its own quote Q-12.
-- Client 4 signs Best, but only Good was ever quoted.
insert into public.proposals (id, company_id, quote_id, client_id, token, content, content_sha256, status, deposit_pct, expires_on,
                              accepted_option, accepted_design_id, accepted_total_php, signer_name, signed_at) values
  ('e0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-000000000011',
   'c0000000-0000-0000-0000-000000000001', repeat('a', 43), '{}', 'x', 'accepted', 0.3, current_date + 30,
   'Best', 'd0000000-0000-0000-0000-000000000012', 950000, 'Client One', now()),
  ('e0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-000000000041',
   'c0000000-0000-0000-0000-000000000004', repeat('d', 43), '{}', 'x', 'accepted', 0.3, current_date + 30,
   'Best', 'd0000000-0000-0000-0000-000000000042', 500000, 'Client Four', now());

-- ---------------------------------------------------------------- engineer starts the jobs
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);

select public.start_job_costing('c0000000-0000-0000-0000-000000000001');
select public.t_expect((select basis = 'signed' and quote_no = 'Q-12' and option_label = 'Best' and price_php = 950000
                               and quoted_equipment_php = 600000 and quoted_labor_php = 140000 and quoted_permits_php = 40000
                               and jsonb_array_length(quoted_lines) = 3 and quoted_lines -> 1 ->> 'description' = 'Inverter'
                        from public.job_costing where client_id = 'c0000000-0000-0000-0000-000000000001'),
  'signed online: signed price, costs from the quote of the signed option (not the proposal''s Better quote)');

select public.start_job_costing('c0000000-0000-0000-0000-000000000002');
select public.t_expect((select basis = 'approved' and quote_no = 'Q-22' and price_php = 420000 and quoted_equipment_php = 260000
                        from public.job_costing where client_id = 'c0000000-0000-0000-0000-000000000002'),
  'approved by hand: the Approved quote, not the older sent one');

select public.start_job_costing('c0000000-0000-0000-0000-000000000004');
select public.t_expect((select basis = 'signed' and quote_id is null and price_php = 500000 and quoted_equipment_php is null
                        from public.job_costing where client_id = 'c0000000-0000-0000-0000-000000000004'),
  'signed an option never quoted: signed price kept, no quoted costs');

select public.t_expect_error($q$select public.start_job_costing('c0000000-0000-0000-0000-000000000003')$q$, 'no quote yet: asks for a quote first');
select public.t_expect_error($q$select public.start_job_costing('c0000000-0000-0000-0000-00000000000b')$q$, 'another company''s client');
select public.t_expect_error($q$select public.start_job_costing('c0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000011')$q$,
  'a quote of another client cannot be the baseline');

-- Actual costs and charges.
insert into public.job_cost_entries (client_id, kind, category, description, quote_line, qty, amount_php, paid_to) values
  ('c0000000-0000-0000-0000-000000000001', 'cost', 'materials', 'Panels', 0, 24, 160000, 'S1'),
  ('c0000000-0000-0000-0000-000000000001', 'cost', 'materials', 'Inverter', 1, 1, 155000, 'S2'),
  ('c0000000-0000-0000-0000-000000000001', 'cost', 'materials', 'Mounting rails', 2, null, 30000, 'Hardware'),
  ('c0000000-0000-0000-0000-000000000001', 'cost', 'materials', 'Battery', null, 1, 250000, 'S3'),
  ('c0000000-0000-0000-0000-000000000001', 'cost', 'labour', 'Crew 4 days', null, null, 130000, null),
  ('c0000000-0000-0000-0000-000000000001', 'cost', 'permits', 'LGU + Meralco', null, null, 35000, null),
  ('c0000000-0000-0000-0000-000000000001', 'cost', 'transport', 'Truck', null, null, 8000, null),
  ('c0000000-0000-0000-0000-000000000001', 'charge', 'extra', 'Extra 20 m conduit', null, null, 12000, null),
  ('c0000000-0000-0000-0000-000000000001', 'charge', 'discount', 'Cash discount', null, null, 5000, null);
select public.t_expect((select company_id = 'aaaaaaaa-0000-0000-0000-000000000000' from public.job_cost_entries limit 1), 'entries take the company');
select public.t_expect_error($q$insert into public.job_cost_entries (client_id, kind, category, description, amount_php)
                               values ('c0000000-0000-0000-0000-000000000001', 'cost', 'extra', 'x', 1)$q$, 'a cost cannot be an extra charge');
select public.t_expect_error($q$insert into public.job_cost_entries (client_id, kind, category, description, amount_php)
                               values ('c0000000-0000-0000-0000-000000000001', 'cost', 'labour', 'x', -1)$q$, 'no negative amounts');
select public.t_expect_error($q$insert into public.job_cost_entries (client_id, kind, category, description, amount_php)
                               values ('c0000000-0000-0000-0000-00000000000b', 'cost', 'labour', 'x', 1)$q$, 'cannot record costs on another company''s client');

-- ---------------------------------------------------------------- crew and portal see nothing
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect((select count(*) = 0 from public.job_costing), 'crew cannot read job costing');
select public.t_expect((select count(*) = 0 from public.job_cost_entries), 'crew cannot read job costs');
select public.t_expect_error($q$insert into public.job_cost_entries (client_id, category, description, amount_php)
                               values ('c0000000-0000-0000-0000-000000000001', 'labour', 'x', 1)$q$, 'crew cannot record costs');
select public.t_expect_error($q$select public.start_job_costing('c0000000-0000-0000-0000-000000000001')$q$, 'crew cannot start job costing');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect((select count(*) = 0 from public.job_costing) and (select count(*) = 0 from public.job_cost_entries), 'portal client sees no costs');
select public.t_expect_error($q$select public.job_costing_dashboard()$q$, 'portal client cannot see margins');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 0 from public.job_costing) and (select count(*) = 0 from public.job_cost_entries), 'another company sees none of it');
select public.t_expect((select jsonb_array_length(public.job_costing_dashboard() -> 'jobs') = 0), 'another company''s dashboard is empty');

-- ---------------------------------------------------------------- owner: margins
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
create temporary table t_j as
  select j from jsonb_array_elements(public.job_costing_dashboard(12, false) -> 'jobs') j;
select public.t_expect((select count(*) = 3 from t_j), 'three tracked jobs');
select public.t_expect((select (j ->> 'price_php')::numeric = 950000 and (j ->> 'extras_php')::numeric = 12000
                               and (j ->> 'discounts_php')::numeric = 5000 and (j ->> 'quoted_cost_php')::numeric = 780000
                               and (j ->> 'actual_cost_php')::numeric = 768000
                               and (j -> 'actual_by_category' ->> 'materials')::numeric = 595000
                               and (j -> 'actual_by_category' ->> 'other')::numeric = 8000
                        from t_j where j ->> 'name' = 'Signed online'), 'signed job: price, extras, discount, quoted and actual cost add up');
select public.t_expect((select (j ->> 'has_quoted_costs')::boolean = false from t_j where j ->> 'name' = 'Signed other option'),
  'job without a quote of the signed option is marked');

-- Close a job last year: it drops out of a 3-month view.
update public.job_costing set closed_on = current_date - 400 where client_id = 'c0000000-0000-0000-0000-000000000002';
select public.t_expect((select jsonb_array_length(public.job_costing_dashboard(3, false) -> 'jobs') = 2), 'jobs closed before the period drop out');

-- Choosing another quote re-freezes the baseline; a materials entry past the new list is unlinked.
select public.start_job_costing('c0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000011');
select public.t_expect((select basis = 'chosen' and quote_no = 'Q-11' and price_php = 800000 and jsonb_array_length(quoted_lines) = 1
                        from public.job_costing where client_id = 'c0000000-0000-0000-0000-000000000001'), 'chosen quote becomes the baseline');
select public.t_expect((select count(*) = 1 from public.job_cost_entries where quote_line is not null), 'entries past the new quoted list are unlinked, kept');
select public.t_expect((select count(*) = 9 from public.job_cost_entries), 'no entry was lost');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect((select jsonb_array_length(public.job_costing_dashboard(24, false) -> 'jobs') = 3), 'sales sees the margins (24 months includes the job closed 400 days ago)');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
select public.t_expect_error($q$select public.job_costing_dashboard()$q$, 'engineer cannot see the sales tab margins (records costs per job only)');
delete from public.job_cost_entries where description = 'Truck';
select public.t_expect((select count(*) = 8 from public.job_cost_entries), 'engineer can delete a wrong entry');
reset role;
set role anon;
select public.t_expect_error($q$select public.start_job_costing('c0000000-0000-0000-0000-000000000001')$q$, 'signed-out visitors cannot call it');
select public.t_expect_error($q$select * from public.job_costing$q$, 'signed-out visitors cannot read job costing');
reset role;
