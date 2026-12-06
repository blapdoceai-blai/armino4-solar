-- Free trial 30 days, 1 user (migration 67): re-runnable, ends even with quotes left, credits still work,
-- existing teams keep everyone but cannot invite more, paid plans untouched.
\set ON_ERROR_STOP 1
-- Two companies made "before" the migration ran: a trial team of 3 and an Enterprise company.
insert into auth.users (id, email, email_confirmed_at) values
  ('f0000000-0000-0000-0000-000000000001', 'own@f.ph', now()), ('f0000000-0000-0000-0000-000000000002', 'b@f.ph', now()),
  ('f0000000-0000-0000-0000-000000000003', 'c@f.ph', now()), ('f0000000-0000-0000-0000-000000000004', 'own@g.ph', now());
insert into public.companies (id, name) values ('f1000000-0000-0000-0000-000000000000', 'Old Team'), ('f2000000-0000-0000-0000-000000000000', 'Big Co');
insert into public.profiles (user_id, company_id, role) values
  ('f0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000000', 'owner'),
  ('f0000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000000', 'sales'),
  ('f0000000-0000-0000-0000-000000000003', 'f1000000-0000-0000-0000-000000000000', 'crew'),
  ('f0000000-0000-0000-0000-000000000004', 'f2000000-0000-0000-0000-000000000000', 'owner');
update public.company_billing set trial_until = null where company_id in ('f1000000-0000-0000-0000-000000000000', 'f2000000-0000-0000-0000-000000000000');
update public.billing_config set trial_users = 3;
update public.companies set max_users = 3 where id = 'f1000000-0000-0000-0000-000000000000';
update public.company_billing set plan = 'enterprise', plan_until = null where company_id = 'f2000000-0000-0000-0000-000000000000';
insert into public.clients (id, company_id, name) select ('f3000000-0000-0000-0000-00000000000' || n)::uuid, 'f1000000-0000-0000-0000-000000000000', 'Client ' || n
  from generate_series(1, 4) n;

\ir ../migrations/20261206000067_trial_30_days.sql
-- A second run must not move anyone's trial end.
update public.company_billing set trial_until = '2026-01-01' where company_id = 'f1000000-0000-0000-0000-000000000000';
\ir ../migrations/20261206000067_trial_30_days.sql

do $$
declare
  co uuid := 'f1000000-0000-0000-0000-000000000000';
  cl uuid[] := array(select id from public.clients where company_id = co order by name);
  r jsonb;
begin
  if (select trial_until from public.company_billing where company_id = co) <> '2026-01-01'::timestamptz then
    raise exception 'FAIL re-run moved the trial end';
  end if;
  update public.company_billing set trial_until = now() + interval '30 days' where company_id = co;
  raise notice 'ok   migration 67 applies twice without moving a trial end date';

  if (select max_users from public.companies where id = co) <> 1 then raise exception 'FAIL trial team limit 1'; end if;
  if (select count(*) from public.profiles where company_id = co) <> 3 then raise exception 'FAIL someone was removed'; end if;
  if (select max_users from public.companies where id = 'f2000000-0000-0000-0000-000000000000') is not null then raise exception 'FAIL enterprise limited'; end if;
  raise notice 'ok   trial companies drop to 1 user and keep everyone; Enterprise stays unlimited';

  -- Trial running: free quotes count.
  r := public.claim_quote(co, cl[1], gen_random_uuid(), false);
  if r->>'counted_as' <> 'trial' or (r->>'trial_left')::int <> 2 or r->>'trial_until' is null then raise exception 'FAIL trial quote: %', r; end if;

  -- Trial over with 2 quotes left: refused with the end date; drafts and re-issues stay free.
  update public.company_billing set trial_until = '2026-12-01 10:00+08' where company_id = co;
  r := public.claim_quote(co, cl[2], gen_random_uuid(), false, true);
  if (r->>'allowed')::boolean or r->>'reason' <> 'Your free trial ended on December 1, 2026. Choose a plan or buy quotes under Plan & billing.'
     or (r->>'trial_left')::int <> 0 then raise exception 'FAIL ended trial refused: %', r; end if;
  r := public.claim_quote(co, cl[2], gen_random_uuid(), true);
  if r->>'counted_as' <> 'draft' then raise exception 'FAIL draft after trial: %', r; end if;
  r := public.claim_quote(co, cl[1], gen_random_uuid(), false);
  if r->>'counted_as' <> 'reissue' then raise exception 'FAIL reissue after trial: %', r; end if;
  raise notice 'ok   after 30 days the free quotes stop (even with 2 left); drafts and re-issues stay free';

  -- Prepaid quotes still work after the trial.
  update public.company_billing set quote_credits = 1 where company_id = co;
  r := public.claim_quote(co, cl[3], gen_random_uuid(), false);
  if r->>'counted_as' <> 'credit' then raise exception 'FAIL credit after trial: %', r; end if;
  raise notice 'ok   prepaid quotes still work after the trial';
end $$;

-- A company that signs up now gets 30 days and 1 user.
select set_config('request.jwt.claim.sub', 'f0000000-0000-0000-0000-000000000009', false);
insert into auth.users (id, email, email_confirmed_at) values ('f0000000-0000-0000-0000-000000000009', 'new@h.ph', now());
set role authenticated;
do $$
declare co uuid;
begin
  co := public.start_company('New Solar', 'Owner H');
  if (select max_users from public.companies where id = co) <> 1 then raise exception 'FAIL new company 1 user'; end if;
  if (select abs(extract(epoch from trial_until - (now() + interval '30 days'))) from public.company_billing where company_id = co) > 60 then
    raise exception 'FAIL new company trial ends in 30 days';
  end if;
  raise notice 'ok   a new company gets 30 days and 1 user, and can read its trial end date';
end $$;
reset role;

-- The trial team of 3 cannot invite a 4th person.
select set_config('request.jwt.claim.sub', 'f0000000-0000-0000-0000-000000000001', false);
set role authenticated;
do $$
begin
  begin
    perform public.invite_member('fourth@f.ph', 'crew');
    raise exception 'FAIL trial team over the limit could invite';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
    if sqlerrm not like 'Your plan allows 1 user.%' then raise exception 'FAIL wrong message: %', sqlerrm; end if;
  end;
  raise notice 'ok   a trial team already over 1 user cannot invite more';
end $$;
reset role;
