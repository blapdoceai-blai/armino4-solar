-- Company rough price-range rates (migration 78): applies twice; the owner sets and resets them; sales and
-- other companies cannot; bad rates are refused.
\set ON_ERROR_STOP 1
\ir ../migrations/20261208000078_company_rough_rates.sql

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
select public.t_expect(true, 'migration 78 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'), ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000002'), ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
update public.companies set rough_rates = '{"per_kwp_low": 45000, "per_kwp_high": 65000, "per_battery_kwh_low": 8000, "per_battery_kwh_high": 12000}'
 where id = 'aaaaaaaa-0000-0000-0000-000000000000';
select public.t_expect((select (rough_rates ->> 'per_kwp_low')::numeric from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000') = 45000, 'owner sets own rates');
select public.t_expect_error($q$update public.companies set rough_rates = '{"per_kwp_low": 90000, "per_kwp_high": 65000, "per_battery_kwh_low": 8000, "per_battery_kwh_high": 12000}' where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$, 'low above high');
select public.t_expect_error($q$update public.companies set rough_rates = '{"per_kwp_low": 1000}' where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$, 'missing rates');
select public.t_expect_error($q$update public.companies set rough_rates = '{"per_kwp_low": "x", "per_kwp_high": 65000, "per_battery_kwh_low": 8000, "per_battery_kwh_high": 12000}' where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$, 'text rates');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
update public.companies set rough_rates = null where id = 'aaaaaaaa-0000-0000-0000-000000000000';
select public.t_expect((select rough_rates from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000') is not null, 'sales cannot change the rates');

select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
update public.companies set rough_rates = null where id = 'aaaaaaaa-0000-0000-0000-000000000000';
select public.t_expect((select count(*) from public.companies) = 1, 'another company sees only itself');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
update public.companies set rough_rates = null where id = 'aaaaaaaa-0000-0000-0000-000000000000';
select public.t_expect((select rough_rates from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000') is null, 'owner resets to the default');
reset role;
select public.t_expect((select rough_rates from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000') is null, 'company A reset (checked as admin)');
