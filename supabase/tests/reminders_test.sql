-- Daily reminders (migration 36): applies twice; the list picks maintenance due soon or overdue,
-- quotes about to expire (not signed), late permits and stale or urgent tickets, and leaves out test
-- clients and other companies; recipients, send hour, one email a day and RLS.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000036_daily_reminders.sql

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
select public.t_expect(true, 'migration 36 applies twice without errors');
select public.t_expect((select count(*) = 1 from public.reminder_cron_config where length(secret) = 64), 'cron secret made once (64 hex characters)');

select public.t_expect(public.add_working_days('2026-11-25', 3) = '2026-11-30', 'Wed + 3 working days = Mon (weekend skipped)');
select public.t_expect(public.add_working_days('2026-11-27', 7) = '2026-12-08', 'Fri + 7 working days = Tue week after');

insert into public.companies (id, name, brand_name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A Inc.', 'Sunny A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B', null),
  ('cccccccc-0000-0000-0000-000000000000', 'No owner yet', null);
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'Owner@A.ph', now()),
  ('a0000000-0000-0000-0000-000000000002', 'sales@a.ph', now()),
  ('a0000000-0000-0000-0000-000000000003', 'eng@a.ph', now()),
  ('a0000000-0000-0000-0000-000000000004', 'crew@a.ph', now()),
  ('a0000000-0000-0000-0000-000000000005', 'owner2@a.ph', null),       -- second owner, email not confirmed
  ('b0000000-0000-0000-0000-000000000001', 'owner@b.ph', now()),
  ('c0000000-0000-0000-0000-0000000000c1', 'sales@c.ph', now());
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales'),
  ('a0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'engineer'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner'),
  ('c0000000-0000-0000-0000-0000000000c1', 'cccccccc-0000-0000-0000-000000000000', 'sales');

insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Due soon'),
  ('c0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Overdue'),
  ('c0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'TEST E2E'),
  ('c0000000-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000000', 'Expires Friday'),
  ('c0000000-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000000', 'Signed online'),
  ('c0000000-0000-0000-0000-000000000013', 'aaaaaaaa-0000-0000-0000-000000000000', 'Expired last week'),
  ('c0000000-0000-0000-0000-000000000014', 'aaaaaaaa-0000-0000-0000-000000000000', 'Long expired'),
  ('c0000000-0000-0000-0000-000000000015', 'aaaaaaaa-0000-0000-0000-000000000000', 'Plenty of time'),
  ('c0000000-0000-0000-0000-000000000016', 'aaaaaaaa-0000-0000-0000-000000000000', 'Approved by hand'),
  ('c0000000-0000-0000-0000-000000000017', 'aaaaaaaa-0000-0000-0000-000000000000', 'Internal draft'),
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'Other company');
update public.clients set is_test = true where name = 'TEST E2E';

-- ---------------------------------------------------------------- maintenance
insert into public.install_jobs (company_id, client_id, status, commissioned_on) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'commissioned', '2026-09-10'),  -- review due 10 Dec
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'commissioned', '2026-06-01'),  -- review due 1 Sep, cleaning 1 Dec
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000003', 'commissioned', '2026-01-01'),  -- test client
  ('bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'commissioned', '2026-01-01');
-- "Overdue": cleaning was done on 30 Nov; inverter check switched off; electrical test every 6 months.
insert into public.aftersales_visits (company_id, client_id, task_code, done_on) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'panel_cleaning', '2026-11-30');
insert into public.aftersales_tasks (company_id, client_id, code, every_months, enabled) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'inverter_battery_check', 6, false),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'electrical_test', 6, true);

-- ---------------------------------------------------------------- quotes
insert into public.designs (id, company_id, client_id, option_label, assumptions, results)
select ('d0000000-0000-0000-0000-0000000000' || right(c.id::text, 2))::uuid, c.company_id, c.id, 'Better', '{}', '{}'
from public.clients c where c.name not in ('Due soon', 'Overdue', 'TEST E2E');
insert into public.quotes (id, company_id, design_id, status, total_php, issued_on, valid_until, quote_no, price_snapshot) values
  ('f0000000-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000011', 'sent',     500000, '2026-11-19', '2026-12-04', 'Q-11', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000012', 'sent',     600000, '2026-11-19', '2026-12-03', 'Q-12', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000013', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000013', 'draft',    700000, '2026-11-13', '2026-11-28', 'Q-13', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000014', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000014', 'sent',     300000, '2026-11-05', '2026-11-20', 'Q-14', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000015', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000015', 'sent',     400000, '2026-12-01', '2026-12-20', 'Q-15', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000016', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000016', 'approved', 450000, '2026-11-19', '2026-12-03', 'Q-16', '{"draft":false}'),
  ('f0000000-0000-0000-0000-000000000017', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000017', 'sent',     100000, '2026-11-19', '2026-12-03', 'DRAFT-1', '{"draft":true}'),
  ('f0000000-0000-0000-0000-00000000001b', 'bbbbbbbb-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000000b', 'sent',     900000, '2026-11-19', '2026-12-03', 'Q-B', '{"draft":false}');
insert into public.proposals (company_id, quote_id, client_id, token, content, content_sha256, status, deposit_pct, expires_on,
                              view_count, last_viewed_at, accepted_option, signer_name, signed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-000000000012', 'c0000000-0000-0000-0000-000000000012',
   repeat('a', 43), '{}', 'x', 'accepted', 0.3, '2026-12-03', 2, now(), 'Better', 'Client', now()),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-000000000013', 'c0000000-0000-0000-0000-000000000013',
   repeat('b', 43), '{}', 'x', 'open', 0.3, '2026-11-28', 3, now(), null, null, null);

-- ---------------------------------------------------------------- permits
insert into public.permit_steps (company_id, client_id, code, status, submitted_on, approved_on, reference_no) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'lgu_electrical',       'submitted', '2026-11-25', null, 'EP-2026-1234'), -- due 30 Nov: late
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'cfei',                 'submitted', '2026-11-27', null, null),          -- due 8 Dec
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'building_permit',      'submitted', '2026-11-27', null, null),          -- due today: not late yet
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'meralco_net_metering', 'approved',  '2026-11-01', '2026-11-10', null),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000003', 'lgu_electrical',       'submitted', '2026-11-01', null, null),          -- test client
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'erc_coc',              'submitted', '2026-10-01', null, null);          -- no legal deadline

-- ---------------------------------------------------------------- tickets
insert into public.service_tickets (company_id, client_id, title, priority, status, reported_on) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'No power since this morning', 'urgent', 'open',     '2026-12-02'),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'App shows offline',           'normal', 'scheduled', '2026-11-20'),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'Low output',                  'normal', 'open',     '2026-11-30'),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Breaker trip (fixed)',        'urgent', 'resolved', '2026-11-01');

-- ---------------------------------------------------------------- the list (service role, as the Edge Function)
set role service_role;
create temporary table t_d as select public.reminder_digest('aaaaaaaa-0000-0000-0000-000000000000', '2026-12-02') as d;
select public.t_expect((select d ->> 'company' = 'Sunny A' from t_d), 'company shown by its brand name');
select public.t_expect((select string_agg((m ->> 'client') || ':' || (m ->> 'task_code') || ':' || (m ->> 'due_on') || ':' || (m ->> 'overdue'), ', ')
                        = 'Overdue:monitoring_review:2026-09-01:true, Overdue:electrical_test:2026-12-01:true, Due soon:monitoring_review:2026-12-10:false'
                        from t_d, jsonb_array_elements(d -> 'maintenance') m),
  'maintenance: overdue first, own interval wins, switched-off and just-done tasks and test client left out');
select public.t_expect((select (m ->> 'days_left')::int = 8 from t_d, jsonb_array_elements(d -> 'maintenance') m where m ->> 'client' = 'Due soon'), 'due in 8 days');
select public.t_expect((select string_agg((q ->> 'client') || ':' || (q ->> 'days_left') || ':' || coalesce(q ->> 'proposal_status', '-') || ':' || (q ->> 'proposal_views'), ', ')
                        = 'Expired last week:-4:open:3, Expires Friday:2:-:0'
                        from t_d, jsonb_array_elements(d -> 'quotes') q),
  'quotes: expiring in 2 days and expired 4 days ago (with proposal views); signed, approved, long expired, later and internal drafts left out');
select public.t_expect((select string_agg((p ->> 'client') || ':' || (p ->> 'step_code') || ':' || (p ->> 'due_on') || ':' || (p ->> 'days_late'), ', ')
                        = 'Due soon:lgu_electrical:2026-11-30:2'
                        from t_d, jsonb_array_elements(d -> 'permits') p),
  'permits: only the electrical permit is late (2 days); due today, later, approved, no-deadline and test client left out');
select public.t_expect((select string_agg(t ->> 'title', ' | ') = 'No power since this morning | App shows offline'
                        from t_d, jsonb_array_elements(d -> 'tickets') t),
  'tickets: urgent open first, then open 12 days; recent normal and resolved left out');
select public.t_expect((select (d ->> 'count')::int = 8 from t_d), 'eight items in all');
select public.t_expect((select (public.reminder_digest('bbbbbbbb-0000-0000-0000-000000000000', '2026-12-02') ->> 'count')::int = 4),
  'company B sees only its own client (3 overdue tasks since January + 1 quote expiring)');

-- Recipients: confirmed owners only by default.
select public.t_expect(public.reminder_recipients('aaaaaaaa-0000-0000-0000-000000000000') = '{owner@a.ph}', 'default: confirmed owner only, lower-cased');

-- Send hour and one email a day.
select public.t_expect((select count(*) = 0 from public.reminder_companies_due('2026-12-01 22:30+00')), '6:30 AM Manila: nobody yet');
select public.t_expect((select string_agg(company_id::text, ',' order by company_id) = 'aaaaaaaa-0000-0000-0000-000000000000,bbbbbbbb-0000-0000-0000-000000000000'
                        from public.reminder_companies_due('2026-12-01 23:05+00')), '7:05 AM Manila: both companies with an owner');
select public.t_expect((select bool_and(day = '2026-12-02') from public.reminder_companies_due('2026-12-01 23:05+00')), 'Manila date used');
create temporary table t_claim as select public.claim_reminder('aaaaaaaa-0000-0000-0000-000000000000', '2026-12-02') as id;
select public.t_expect((select id is not null from t_claim), 'first run claims today');
select public.t_expect(public.claim_reminder('aaaaaaaa-0000-0000-0000-000000000000', '2026-12-02') is null, 'a second run at the same time does not');
update public.reminder_log set status = 'failed' where id = (select id from t_claim);
select public.t_expect(public.claim_reminder('aaaaaaaa-0000-0000-0000-000000000000', '2026-12-02') = (select id from t_claim), 'a failed send is retried');
update public.reminder_log set status = 'sent' where id = (select id from t_claim);
select public.t_expect(public.claim_reminder('aaaaaaaa-0000-0000-0000-000000000000', '2026-12-02') is null, 'a sent email is not sent again');
select public.t_expect((select string_agg(company_id::text, ',') = 'bbbbbbbb-0000-0000-0000-000000000000'
                        from public.reminder_companies_due('2026-12-01 23:30+00')), 'after sending, only company B is still due');
reset role;

-- ---------------------------------------------------------------- settings and RLS
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect_error($q$insert into public.reminder_settings (enabled) values (false)$q$, 'sales cannot change reminder settings');
select public.t_expect((select (public.my_reminder_digest() ->> 'company') = 'Sunny A'), 'sales can preview the list');
select public.t_expect_error($q$select public.reminder_digest('bbbbbbbb-0000-0000-0000-000000000000', '2026-12-02')$q$, 'the raw list is for the server only');
select public.t_expect_error($q$select public.reminder_recipients('aaaaaaaa-0000-0000-0000-000000000000')$q$, 'recipients are for the server only');
select public.t_expect_error($q$select * from public.reminder_cron_config$q$, 'the cron secret is hidden from users');
select public.t_expect((select count(*) = 1 from public.reminder_log), 'sales sees the send log');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect_error($q$select public.my_reminder_digest()$q$, 'crew cannot preview quotes and prices');
select public.t_expect((select count(*) = 0 from public.reminder_log), 'crew does not see the send log');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$insert into public.reminder_settings (extra_emails) values ('{not-an-email}')$q$, 'extra addresses must be emails');
select public.t_expect_error($q$insert into public.reminder_settings (webhook_url) values ('http://example.com/hook')$q$, 'webhook must be https');
select public.t_expect_error($q$insert into public.reminder_settings (roles) values ('{owner,client}')$q$, 'portal clients cannot be recipients');
insert into public.reminder_settings (send_hour, roles, extra_emails, quote_days, include_tickets, webhook_url)
values (8, '{owner,sales}', '{ Office@Sunny.ph ,office@sunny.ph}', 20, false, 'https://n8n.example.ph/webhook/reminders');
select public.t_expect((select extra_emails = '{office@sunny.ph}' from public.reminder_settings), 'extra addresses trimmed, lower-cased, no duplicates');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 0 from public.reminder_settings), 'company B cannot see company A''s settings');
update public.reminder_settings set enabled = false;
reset role;
select public.t_expect((select enabled from public.reminder_settings where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'company B cannot switch off company A''s reminders');

set role service_role;
select public.t_expect(public.reminder_recipients('aaaaaaaa-0000-0000-0000-000000000000') = '{office@sunny.ph,owner@a.ph,sales@a.ph}', 'owner + sales + extra address');
create temporary table t_d2 as select public.reminder_digest('aaaaaaaa-0000-0000-0000-000000000000', '2026-12-02') as d;
select public.t_expect((select jsonb_array_length(d -> 'tickets') = 0 from t_d2), 'tickets switched off');
select public.t_expect((select jsonb_array_length(d -> 'quotes') = 3 from t_d2), 'a 20-day window adds the quote valid until 20 Dec');
select public.t_expect((select count(*) = 0 from public.reminder_companies_due('2026-12-02 23:30+00') where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'), '7:30 AM next day: company A now waits for 8 AM');
select public.t_expect((select count(*) = 1 from public.reminder_companies_due('2026-12-03 00:05+00') where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'), '8:05 AM: company A is due');
reset role;
