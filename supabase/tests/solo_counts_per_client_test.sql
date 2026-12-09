-- Solo counts per client (migration 80): shared prices closed until a client is opened; opening counts 1 of 100 (30 before migration 82);
-- its quote afterwards is free; at 100 with no extra quote, a new client stays closed; Team still sees everything.
\set ON_ERROR_STOP 1
\ir ../migrations/20261208000080_solo_counts_per_client.sql

create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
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
grant execute on function public.t_expect(boolean, text), public.t_expect_error(text, text) to authenticated;
select public.t_expect(true, 'migration 80 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Solo Installer');
insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner');
update public.company_billing set plan = 'solo', plan_until = now() + interval '20 days', trial_used = 3 where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client 1'),
  ('c0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client 2');
insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'Good', '{}');
insert into public.boms (id, company_id, design_id) values ('b1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000002');
insert into public.bom_lines (company_id, bom_id, description, section, qty, unit_price) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000002', 'Panel', 'panels', 12, 7000);

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect(not exists (select 1 from public.latest_prices where company_id is null), 'Solo: shared supplier prices closed until a client is opened');
select public.t_expect(public.price_list_status('c0000000-0000-0000-0000-000000000001')->>'would_count_as' = 'plan', 'Solo: opening says it uses a Solo quote');
select public.t_expect(public.open_price_list('c0000000-0000-0000-0000-000000000001')->>'counted_as' = 'plan', 'Solo: opening client 1 counts 1 of 100');
select public.t_expect(exists (select 1 from public.client_prices('c0000000-0000-0000-0000-000000000001')), 'Solo: client 1 prices come through');
reset role;
select set_config('request.jwt.claim.sub', '', false);
select public.t_expect(public.claim_quote('aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', gen_random_uuid(), false)->>'counted_as' = 'reissue'
  and public.plan_quotes_this_month('aaaaaaaa-0000-0000-0000-000000000000') = 1, 'Solo: the quote for client 1 is free (counted once)');

-- 99 more clients this month: the cap is reached.
insert into public.quote_usage (company_id, client_id, counted_as) select 'aaaaaaaa-0000-0000-0000-000000000000', null, 'plan' from generate_series(1, 99);
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect(public.price_list_status('c0000000-0000-0000-0000-000000000002')->>'would_count_as' is null, 'Solo at 100: status says nothing left (app shows only the size)');
select public.t_expect((public.open_price_list('c0000000-0000-0000-0000-000000000002')->>'open')::boolean = false, 'Solo at 100: client 2 refused');
select public.t_expect((select count(*) from public.bom_lines) = 0, 'Solo at 100: client 2 purchasing list still closed');
select public.t_expect_error($q$select * from public.client_prices('c0000000-0000-0000-0000-000000000002')$q$, 'Solo at 100: client 2 prices');
select public.t_expect(exists (select 1 from public.client_prices('c0000000-0000-0000-0000-000000000001')), 'Solo at 100: client 1 stays open');
select public.t_expect_error($q$select public.start_job_costing('c0000000-0000-0000-0000-000000000002')$q$, 'Solo at 100: job costing (quote amounts) of client 2');
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- A ₱150 extra quote opens client 2.
update public.company_billing set quote_credits = 1 where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect(public.open_price_list('c0000000-0000-0000-0000-000000000002')->>'counted_as' = 'credit', 'Solo at 100: an extra quote opens client 2');
select public.t_expect((select count(*) from public.bom_lines) = 1, 'client 2 purchasing list now readable');
reset role;
select set_config('request.jwt.claim.sub', '', false);

update public.company_billing set plan = 'team' where company_id = 'aaaaaaaa-0000-0000-0000-000000000000';
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect(exists (select 1 from public.latest_prices where company_id is null), 'Team: shared supplier prices open');
reset role;
select set_config('request.jwt.claim.sub', '', false);
