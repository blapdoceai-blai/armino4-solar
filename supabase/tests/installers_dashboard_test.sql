-- Installers tab (migrations 72, 73): ARMINO4 team sees counts per company, installers see nothing, no client details.
\set ON_ERROR_STOP 1
\ir ../migrations/20261207000073_last_active.sql
insert into auth.users (id, email, last_sign_in_at) values
  ('c0000000-0000-0000-0000-000000000001', 'owner@sun.test', '2026-12-05 10:00+08'),
  ('c0000000-0000-0000-0000-000000000002', 'sales@sun.test', '2026-12-06 09:00+08'),
  ('d0000000-0000-0000-0000-000000000001', 'owner@test.test', null),
  ('ad000000-0000-0000-0000-000000000001', 'team@armino4.test', null);
insert into public.companies (id, name) values ('c1000000-0000-0000-0000-000000000000', 'Sun Co'), ('d1000000-0000-0000-0000-000000000000', 'TEST Solar');
-- The migration marks names like "TEST Solar" only on its first run; this one was added later, so mark it by hand below.
insert into public.profiles (user_id, company_id, role) values
  ('c0000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000000', 'owner'),
  ('c0000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000000', 'sales'),
  ('d0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000000', 'owner');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');
insert into public.clients (id, company_id, name) values
  ('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000000', 'Juan Cruz'),
  ('e1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000000', 'TEST E2E');
update public.clients set is_test = true where name = 'TEST E2E';
update public.company_billing set quote_credits = 4, trial_used = 1 where company_id = 'c1000000-0000-0000-0000-000000000000';
insert into public.billing_payments (company_id, product_code, amount_php, status, paid_at, checkout_id) values
  ('c1000000-0000-0000-0000-000000000000', 'quote_1', 250, 'paid', now(), 'cs_1'),
  ('c1000000-0000-0000-0000-000000000000', 'quote_1', 250, 'failed', null, 'cs_2');
insert into public.quote_usage (company_id, client_id, counted_as) values ('c1000000-0000-0000-0000-000000000000', 'e1000000-0000-0000-0000-000000000001', 'trial');

set role authenticated;
-- An installer owner cannot list installers or mark a company as test.
set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000001';
do $$ begin
  perform * from public.list_installers();
  raise exception 'FAIL installer listed companies';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform public.set_company_test('d1000000-0000-0000-0000-000000000000', true);
  raise exception 'FAIL installer marked a test company';
exception when insufficient_privilege then raise notice 'ok   installers cannot see the Installers list'; end $$;

-- Opening the app stamps last_seen_at once per 10 minutes.
select public.touch_last_seen();
do $$ begin
  if (select last_seen_at from public.profiles where user_id = 'c0000000-0000-0000-0000-000000000001') is null then raise exception 'FAIL not stamped'; end if;
end $$;
reset role;
update public.profiles set last_seen_at = now() - interval '5 minutes' where user_id = 'c0000000-0000-0000-0000-000000000001';
set role authenticated;
select public.touch_last_seen();
do $$ begin
  if (select last_seen_at from public.profiles where user_id = 'c0000000-0000-0000-0000-000000000001') > now() - interval '4 minutes' then raise exception 'FAIL stamped again within 10 minutes'; end if;
  raise notice 'ok   app use stamps last seen, at most every 10 minutes';
end $$;
reset role;
update public.profiles set last_seen_at = '2026-12-07 08:00+08' where user_id = 'c0000000-0000-0000-0000-000000000001';
set role authenticated;

set request.jwt.claim.sub = 'ad000000-0000-0000-0000-000000000001';
select public.set_company_test('d1000000-0000-0000-0000-000000000000', true);
do $$
declare r record;
begin
  if (select count(*) from public.list_installers()) <> 1 then raise exception 'FAIL test company hidden'; end if;
  if (select count(*) from public.list_installers(true)) <> 2 then raise exception 'FAIL test company shown on request'; end if;
  select * into r from public.list_installers() limit 1;
  if r.company_name <> 'Sun Co' or r.owner_email <> 'owner@sun.test' then raise exception 'FAIL company/owner: %', r; end if;
  if r.users <> 2 or r.last_active <> '2026-12-07 08:00+08'::timestamptz then raise exception 'FAIL users/last active: %', r; end if;
  if r.clients <> 1 then raise exception 'FAIL test client counted: %', r.clients; end if;
  if r.quote_credits <> 4 or r.trial_quotes_left <> 2 or r.plan <> 'trial' or r.trial_until is null then raise exception 'FAIL billing: %', r; end if;
  if r.payments <> 1 or r.paid_php <> 250 or r.paid_quotes_this_month <> 1 then raise exception 'FAIL payments: %', r; end if;
  raise notice 'ok   team sees counts per company; test companies and test clients left out';
end $$;
-- The result has no column for client names, bills, addresses or prices.
do $$ begin
  if exists (select 1 from information_schema.parameters p join information_schema.routines r using (specific_schema, specific_name)
             where r.routine_name = 'list_installers' and p.parameter_mode = 'OUT'
               and p.parameter_name ~ '(client_name|address|bill|price|kwh|total_php)') then
    raise exception 'FAIL client details in list_installers';
  end if;
  raise notice 'ok   no client details returned';
end $$;
reset role;
\ir ../migrations/20261207000073_last_active.sql
do $$ begin
  if not (select is_test from public.companies where id = 'd1000000-0000-0000-0000-000000000000') then raise exception 'FAIL rerun changed is_test'; end if;
  raise notice 'ok   migration 73 runs twice';
end $$;
