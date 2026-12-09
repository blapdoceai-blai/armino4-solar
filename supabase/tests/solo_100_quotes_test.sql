-- Solo cap raised to 100 (migration 82): applies twice; the cap, the column default and the plan texts say 100;
-- claim_quote counts the 100th Solo quote as plan and refuses the 101st with the cap message.
\set ON_ERROR_STOP 1
\ir ../migrations/20261209000082_solo_100_quotes.sql

create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
select public.t_expect(true, 'migration 82 applies twice without errors');
select public.t_expect((select solo_quotes_per_month from public.billing_config) = 100, 'Solo cap is 100');
select public.t_expect((select column_default from information_schema.columns
  where table_schema = 'public' and table_name = 'billing_config' and column_name = 'solo_quotes_per_month') = '100', 'column default is 100');
select public.t_expect((select count(*) from public.billing_products where code in ('solo_month', 'solo_year') and note like '1 user, 100 quotes a month%') = 2, 'Solo plan texts say 100');
select public.t_expect((select note from public.billing_products where code = 'quote_extra_solo') = 'For Solo after the 100 quotes of the month', 'extra quote text says 100');
select public.t_expect(not exists (select 1 from public.billing_products where note like '%30 quotes%'), 'no product text still says 30 quotes');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Solo Co');
update public.company_billing set plan = 'solo', plan_until = now() + interval '20 days', trial_used = 3, quote_credits = 0
 where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
insert into public.clients (id, company_id, name)
  select ('a8200000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'aaaaaaaa-0000-0000-0000-000000000000', 'Client ' || n from generate_series(1, 101) n;
insert into public.quote_usage (company_id, client_id, counted_as)
  select 'aaaaaaaa-0000-0000-0000-000000000000', null, 'plan' from generate_series(1, 99);

do $$
declare r jsonb;
begin
  r := public.claim_quote('aaaaaaaa-0000-0000-0000-000000000000', 'a8200000-0000-0000-0000-000000000100', gen_random_uuid(), false);
  if r->>'counted_as' <> 'plan' or (r->>'month_cap')::int <> 100 or (r->>'month_used')::int <> 100 then raise exception 'FAIL 100th quote: %', r; end if;
  raise notice 'ok   the 100th Solo quote of the month counts as plan';
  r := public.claim_quote('aaaaaaaa-0000-0000-0000-000000000000', 'a8200000-0000-0000-0000-000000000101', gen_random_uuid(), false, true);
  if (r->>'allowed')::boolean or r->>'reason' not like 'You have used the 100 Solo quotes of this month.%' then raise exception 'FAIL 101st: %', r; end if;
  raise notice 'ok   the 101st is refused: %', r->>'reason';
end $$;
