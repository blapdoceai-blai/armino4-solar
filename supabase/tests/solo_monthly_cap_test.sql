-- Solo fair-use cap (migration 79): applies twice; Solo counts 100 plan quotes (30 before migration 82) a month, then prepaid quotes,
-- then refuses with the cap message; re-issues stay free; last month's quotes don't count; Team has no cap;
-- the ₱150 extra quote is sold only to Solo.
\set ON_ERROR_STOP 1
\ir ../migrations/20261208000079_solo_monthly_cap.sql

create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
select public.t_expect(true, 'migration 79 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Solo Installer'), ('bbbbbbbb-0000-0000-0000-000000000000', 'Team Installer'),
  ('cccccccc-0000-0000-0000-000000000000', 'Trial Installer');
update public.company_billing set plan = 'solo', plan_until = now() + interval '20 days', trial_used = 3 where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
update public.company_billing set plan = 'team', plan_until = now() + interval '20 days', trial_used = 3 where company_id = 'bbbbbbbb-0000-0000-0000-000000000000';
insert into public.clients (id, company_id, name)
  select ('a3000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'aaaaaaaa-0000-0000-0000-000000000000', 'Client ' || n from generate_series(1, 105) n;
insert into public.clients (id, company_id, name)
  select ('b3000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'bbbbbbbb-0000-0000-0000-000000000000', 'Client ' || n from generate_series(1, 105) n;

do $$
declare
  co uuid := 'aaaaaaaa-0000-0000-0000-000000000000';
  r jsonb;
  i int;
begin
  -- 5 plan quotes last month do not count this month.
  insert into public.quote_usage (company_id, client_id, counted_as, created_at)
    select co, null, 'plan', public.manila_month_start() - interval '1 day' from generate_series(1, 5);
  for i in 1..100 loop
    r := public.claim_quote(co, ('a3000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, gen_random_uuid(), false);
    if r->>'counted_as' <> 'plan' then raise exception 'FAIL quote % should be plan: %', i, r; end if;
  end loop;
  if (r->>'month_used')::int <> 100 or (r->>'month_cap')::int <> 100 then raise exception 'FAIL month counts: %', r; end if;
  raise notice 'ok   100 Solo quotes this month count as plan (last month''s 5 do not count)';

  r := public.claim_quote(co, 'a3000000-0000-0000-0000-000000000001', gen_random_uuid(), false);
  if r->>'counted_as' <> 'reissue' then raise exception 'FAIL reissue at cap: %', r; end if;
  raise notice 'ok   re-issue to a client already quoted stays free at the cap';

  r := public.claim_quote(co, 'a3000000-0000-0000-0000-000000000101', gen_random_uuid(), false, true);
  if (r->>'allowed')::boolean or r->>'reason' not like 'You have used the 100 Solo quotes of this month.%' then raise exception 'FAIL cap refusal: %', r; end if;
  raise notice 'ok   101st quote refused with the cap message: %', r->>'reason';

  update public.company_billing set quote_credits = 1 where company_id = co;
  r := public.claim_quote(co, 'a3000000-0000-0000-0000-000000000101', gen_random_uuid(), false);
  if r->>'counted_as' <> 'credit' or (r->>'credits')::int <> 0 then raise exception 'FAIL extra quote: %', r; end if;
  raise notice 'ok   past the cap a prepaid (₱150) quote is used';

  r := public.claim_quote(co, 'a3000000-0000-0000-0000-000000000102', gen_random_uuid(), true);
  if r->>'counted_as' <> 'draft' then raise exception 'FAIL draft at cap: %', r; end if;

  -- Team: no cap.
  for i in 1..101 loop
    r := public.claim_quote('bbbbbbbb-0000-0000-0000-000000000000', ('b3000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, gen_random_uuid(), false);
  end loop;
  if r->>'counted_as' <> 'plan' or r->'month_cap' <> 'null'::jsonb then raise exception 'FAIL team cap: %', r; end if;
  raise notice 'ok   Team has no monthly cap';
end $$;

-- The ₱150 extra quote: Solo yes, trial and Team no.
insert into public.billing_payments (company_id, product_code, amount_php) values ('aaaaaaaa-0000-0000-0000-000000000000', 'quote_extra_solo', 150);
select public.t_expect(true, 'Solo can buy the ₱150 extra quote');
do $$
begin
  begin
    insert into public.billing_payments (company_id, product_code, amount_php) values ('cccccccc-0000-0000-0000-000000000000', 'quote_extra_solo', 150);
    raise exception 'FAIL trial bought the Solo extra quote';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok   (blocked) trial buying the Solo extra quote: %', sqlerrm;
  end;
  begin
    insert into public.billing_payments (company_id, product_code, amount_php) values ('bbbbbbbb-0000-0000-0000-000000000000', 'quote_extra_solo', 150);
    raise exception 'FAIL team bought the Solo extra quote';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok   (blocked) Team buying the Solo extra quote';
  end;
end $$;
insert into public.billing_payments (company_id, product_code, amount_php) values ('cccccccc-0000-0000-0000-000000000000', 'quote_1', 250);
select public.t_expect(true, 'a trial company still buys the ₱250 quote');
