-- Billing (migration 31): trial, re-issue, credits, plans, payments and who can read or write what.
\set ON_ERROR_STOP 1
insert into auth.users (id) values ('c0000000-0000-0000-0000-000000000001'), ('c0000000-0000-0000-0000-000000000002'), ('d0000000-0000-0000-0000-000000000001');
insert into public.companies (id, name) values ('c1000000-0000-0000-0000-000000000000', 'Sun Co'), ('d1000000-0000-0000-0000-000000000000', 'Other Co');
insert into public.profiles (user_id, company_id, role) values
  ('c0000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000000', 'owner'),
  ('c0000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000000', 'sales'),
  ('d0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000000', 'owner');
insert into public.clients (id, company_id, name) select ('c2000000-0000-0000-0000-00000000000' || n)::uuid, 'c1000000-0000-0000-0000-000000000000', 'Client ' || n
  from generate_series(1, 6) n;

do $$
declare
  co uuid := 'c1000000-0000-0000-0000-000000000000';
  cl uuid[] := array(select id from public.clients where company_id = co order by name);
  r jsonb;
begin
  if not exists (select 1 from public.company_billing where company_id = co and plan = 'trial' and trial_used = 0) then
    raise exception 'FAIL new company starts on the trial';
  end if;
  raise notice 'ok   new company gets a trial billing row';

  -- A DRAFT quote (red checks) is free.
  r := public.claim_quote(co, cl[1], gen_random_uuid(), true);
  if not (r->>'allowed')::boolean or r->>'counted_as' <> 'draft' or (r->>'trial_left')::int <> 3 then raise exception 'FAIL draft is free: %', r; end if;

  -- Three trial quotes for three clients, then refused.
  for i in 1..3 loop
    r := public.claim_quote(co, cl[i], gen_random_uuid(), false);
    if r->>'counted_as' <> 'trial' then raise exception 'FAIL trial quote %: %', i, r; end if;
  end loop;
  if (r->>'trial_left')::int <> 0 then raise exception 'FAIL trial_left 0: %', r; end if;
  r := public.claim_quote(co, cl[4], gen_random_uuid(), false, true);
  if (r->>'allowed')::boolean or r->>'reason' not like 'Your free quotes are used up%' then raise exception 'FAIL 4th quote refused: %', r; end if;
  raise notice 'ok   trial gives 3 quotes, drafts are free, the 4th is refused';

  -- Re-issuing to a client already quoted is free and not recorded.
  r := public.claim_quote(co, cl[2], gen_random_uuid(), false);
  if r->>'counted_as' <> 'reissue' then raise exception 'FAIL reissue: %', r; end if;
  if (select count(*) from public.quote_usage where company_id = co) <> 3 then raise exception 'FAIL usage rows'; end if;
  update public.quote_usage set created_at = now() - interval '91 days' where client_id = cl[2];
  r := public.claim_quote(co, cl[2], gen_random_uuid(), false, true);
  if (r->>'allowed')::boolean then raise exception 'FAIL reissue after 90 days counts again: %', r; end if;
  raise notice 'ok   re-issue to the same client within 90 days is free';

  -- Pay for a 10-quote pack.
  insert into public.billing_payments (company_id, product_code, amount_php, checkout_id) values (co, 'quote_10', 1990, 'cs_pack');
  r := public.apply_payment('cs_pack', 'evt_1', 1990, 'gcash', false);
  if not (r->>'applied')::boolean then raise exception 'FAIL pack applied: %', r; end if;
  r := public.apply_payment('cs_pack', 'evt_1', 1990, 'gcash', false);
  if (r->>'applied')::boolean then raise exception 'FAIL retried event applied twice'; end if;
  if (select quote_credits from public.company_billing where company_id = co) <> 10 then raise exception 'FAIL 10 credits'; end if;
  r := public.claim_quote(co, cl[4], gen_random_uuid(), false);
  if r->>'counted_as' <> 'credit' or (r->>'credits')::int <> 9 then raise exception 'FAIL credit used: %', r; end if;
  raise notice 'ok   a paid pack adds 10 credits once, and a quote uses one';

  -- Wrong amount is not applied.
  insert into public.billing_payments (company_id, product_code, amount_php, checkout_id) values (co, 'solo_month', 1990, 'cs_bad');
  r := public.apply_payment('cs_bad', 'evt_2', 19.90, 'card', false);
  if (r->>'applied')::boolean or (select status from public.billing_payments where checkout_id = 'cs_bad') <> 'failed' then raise exception 'FAIL wrong amount: %', r; end if;
  if public.apply_payment('cs_none', 'evt_3', 1, 'card', false)->>'reason' <> 'unknown checkout' then raise exception 'FAIL unknown checkout'; end if;
  raise notice 'ok   a wrong amount or unknown checkout changes nothing';

  -- Solo month, then a year on top extends it; quotes under the plan do not use credits.
  insert into public.billing_payments (company_id, product_code, amount_php, checkout_id) values (co, 'solo_month', 1990, 'cs_m'), (co, 'solo_year', 19900, 'cs_y');
  perform public.apply_payment('cs_m', 'evt_4', 1990, 'paymaya', true);
  perform public.apply_payment('cs_y', 'evt_5', 19900, 'card', true);
  if not exists (select 1 from public.company_billing where company_id = co and plan = 'solo'
                 and plan_until between now() + interval '12 months 27 days' and now() + interval '13 months 1 day') then
    raise exception 'FAIL solo 1 + 12 months: %', (select plan_until from public.company_billing where company_id = co);
  end if;
  r := public.claim_quote(co, cl[5], gen_random_uuid(), false);
  if r->>'counted_as' <> 'plan' or (r->>'credits')::int <> 9 then raise exception 'FAIL plan quote: %', r; end if;
  update public.company_billing set plan_until = now() - interval '1 day' where company_id = co;
  r := public.claim_quote(co, cl[6], gen_random_uuid(), false);
  if r->>'counted_as' <> 'credit' then raise exception 'FAIL expired plan falls back to credits: %', r; end if;
  update public.company_billing set quote_credits = 0 where company_id = co;
  r := public.claim_quote(co, gen_random_uuid(), gen_random_uuid(), false, true);
  if r->>'reason' not like 'Your plan has ended%' then raise exception 'FAIL ended plan message: %', r; end if;
  update public.company_billing set plan = 'enterprise', plan_until = null where company_id = co;
  r := public.claim_quote(co, gen_random_uuid(), gen_random_uuid(), false, true);
  if r->>'counted_as' <> 'plan' then raise exception 'FAIL enterprise without end date: %', r; end if;
  raise notice 'ok   Solo month + year stack, plan quotes are unlimited, an ended plan falls back to credits';
end $$;

-- Browsers: read their own company only, write nothing, cannot call the functions.
set role authenticated;
select set_config('request.jwt.claim.sub', 'c0000000-0000-0000-0000-000000000002', false);
do $$ begin
  if (select count(*) from public.company_billing) <> 1 then raise exception 'FAIL sales sees own billing row only'; end if;
  if (select count(*) from public.billing_payments) <> 0 then raise exception 'FAIL sales cannot see payments'; end if;
  if (select count(*) from public.billing_products where active) <> 7 then raise exception 'FAIL 7 products on sale (Team since migration 33, Solo extra quote since 79)'; end if;
  begin
    update public.company_billing set quote_credits = 999;
    raise exception 'FAIL browser updated credits';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.claim_quote('c1000000-0000-0000-0000-000000000000', null, null, false);
    raise exception 'FAIL browser called claim_quote';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.billing_payments (company_id, product_code, amount_php) values ('c1000000-0000-0000-0000-000000000000', 'quote_1', 1);
    raise exception 'FAIL browser inserted a payment';
  exception when insufficient_privilege then null;
  end;
  raise notice 'ok   browsers read only their own billing and cannot change it';
end $$;
select set_config('request.jwt.claim.sub', 'c0000000-0000-0000-0000-000000000001', false);
do $$ begin
  if (select count(*) from public.billing_payments) <> 4 then raise exception 'FAIL owner sees own payments'; end if;
end $$;
select set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-000000000001', false);
do $$ begin
  if (select count(*) from public.billing_payments) <> 0 or (select count(*) from public.quote_usage) <> 0 then raise exception 'FAIL other company sees nothing'; end if;
  if (select plan from public.company_billing) <> 'trial' then raise exception 'FAIL other company still on trial'; end if;
  raise notice 'ok   owners see their payments; other companies see nothing';
end $$;
reset role;

set role service_role;
do $$ begin
  perform public.claim_quote('d1000000-0000-0000-0000-000000000000', null, null, false, true);
  raise notice 'ok   service role can call claim_quote';
end $$;
reset role;
