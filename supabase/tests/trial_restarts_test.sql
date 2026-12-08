-- Free trial restarts 2 months after it ended (migration 81); prepaid quotes work for trial companies.
\set ON_ERROR_STOP 1
insert into auth.users (id, email, email_confirmed_at) values
  ('e8000000-0000-0000-0000-000000000001', 'own@restart.ph', now()), ('e8000000-0000-0000-0000-000000000002', 'own@solo.ph', now());
insert into public.companies (id, name) values ('e8100000-0000-0000-0000-000000000000', 'Restart Co'), ('e8200000-0000-0000-0000-000000000000', 'Lapsed Solo Co');
insert into public.profiles (user_id, company_id, role) values
  ('e8000000-0000-0000-0000-000000000001', 'e8100000-0000-0000-0000-000000000000', 'owner'),
  ('e8000000-0000-0000-0000-000000000002', 'e8200000-0000-0000-0000-000000000000', 'owner');
insert into public.clients (id, company_id, name) select ('e8300000-0000-0000-0000-00000000000' || n)::uuid, 'e8100000-0000-0000-0000-000000000000', 'Client ' || n
  from generate_series(1, 6) n;

do $$
declare
  co uuid := 'e8100000-0000-0000-0000-000000000000';
  cl uuid[] := array(select id from public.clients where company_id = co order by name);
  r jsonb; b public.company_billing;
begin
  -- Trial used up, ended 30 days ago: no restart yet; message names the restart date; ₱250 credit works.
  update public.company_billing set trial_used = 3, trial_until = now() - interval '30 days' where company_id = co;
  r := public.claim_quote(co, cl[1], null, false);
  if (r->>'allowed')::boolean then raise exception 'FAIL: claimed before the restart'; end if;
  if r->>'reason' not like '%starts again on%' or r->>'reason' not like '%₱250%' then raise exception 'FAIL: reason %', r->>'reason'; end if;
  update public.company_billing set quote_credits = 1 where company_id = co;
  r := public.claim_quote(co, cl[1], null, false);
  if r->>'counted_as' <> 'credit' then raise exception 'FAIL: credit not used: %', r; end if;

  -- 61 days after the end: a new trial of 3 quotes and 30 days.
  update public.company_billing set trial_until = now() - interval '61 days' where company_id = co;
  r := public.claim_quote(co, cl[2], null, false);
  if r->>'counted_as' <> 'trial' then raise exception 'FAIL: trial did not restart: %', r; end if;
  select * into b from public.company_billing where company_id = co;
  if b.trial_used <> 1 or b.trial_until < now() + interval '29 days' then raise exception 'FAIL: restart values % %', b.trial_used, b.trial_until; end if;
  if (r->>'trial_left')::int <> 2 then raise exception 'FAIL: trial_left %', r->>'trial_left'; end if;

  -- Restart does not repeat while the new trial runs.
  if public.restart_trial_if_due(co) then raise exception 'FAIL: restarted twice'; end if;

  -- Switched off with 0.
  update public.billing_config set trial_restart_days = 0;
  update public.company_billing set trial_used = 3, trial_until = now() - interval '400 days' where company_id = co;
  if public.restart_trial_if_due(co) then raise exception 'FAIL: restarted while switched off'; end if;
  update public.billing_config set trial_restart_days = 60;

  -- A lapsed paid plan does not get the free trial back.
  update public.company_billing set plan = 'solo', plan_until = now() - interval '100 days', trial_until = now() - interval '200 days', trial_used = 3
    where company_id = 'e8200000-0000-0000-0000-000000000000';
  if public.restart_trial_if_due('e8200000-0000-0000-0000-000000000000') then raise exception 'FAIL: lapsed Solo got a trial'; end if;
  raise notice 'claim side ok';
end $$;

-- The app's sign-in refresh works for the signed-in owner.
update public.company_billing set trial_used = 3, trial_until = now() - interval '70 days' where company_id = 'e8100000-0000-0000-0000-000000000000';
select set_config('request.jwt.claim.sub', 'e8000000-0000-0000-0000-000000000001', false);
set role authenticated;
do $$ begin
  if not public.refresh_my_trial() then raise exception 'FAIL: refresh_my_trial did not restart'; end if;
  if public.refresh_my_trial() then raise exception 'FAIL: refresh twice'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  if (select trial_used from public.company_billing where company_id = 'e8100000-0000-0000-0000-000000000000') <> 0 then raise exception 'FAIL: not reset'; end if;
  raise notice 'trial restarts: all ok';
end $$;
