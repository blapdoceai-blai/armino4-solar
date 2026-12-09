-- team_add_supplier (migration 82): the ARMINO4 team adds the distributor a price list is from as a shared
-- typed-in supplier, finds it again by name, and can't take over a registered supplier; installers can't call it.
\set ON_ERROR_STOP 1

\ir ../migrations/20261209000082_team_add_supplier.sql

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
select public.t_expect(true, 'migration 82 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A Corp');
update public.companies set max_users = null;
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.ph', now()),
  ('5a000000-0000-0000-0000-000000000001', 'sales@supplier-x.ph', now()),
  ('ad000000-0000-0000-0000-000000000001', 'team@armino4.ph', now());
insert into public.profiles (user_id, company_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'Owner A'),
  ('ad000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'App team');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');
insert into public.suppliers (id, company_id, name, listed, registered_at) values ('5b000000-0000-0000-0000-000000000001', null, 'X Solar Trading', true, now());
insert into public.supplier_members (user_id, supplier_id) values ('5a000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001');

set role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
create temp table t_ids (id uuid);
insert into t_ids select public.team_add_supplier('  Angel Solar   New Energy Corp. ');
select public.t_expect((select count(*) from public.suppliers where name = 'Angel Solar New Energy Corp.' and company_id is null and listed) = 1, 'team adds a shared, listed supplier with a tidy name');
select public.t_expect(public.is_typed_in_supplier((select id from t_ids)), 'the new supplier is typed-in, so the team can upload its price list');
select public.t_expect(public.team_add_supplier('ANGEL SOLAR NEW ENERGY CORP') = (select id from t_ids), 'same name again finds the same supplier');
select public.t_expect_error($q$select public.team_add_supplier('X Solar Trading')$q$, 'a registered supplier keeps its own list');
select public.t_expect_error($q$select public.team_add_supplier(' . ')$q$, 'a name is needed');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.team_add_supplier('Some Distributor')$q$, 'an installer cannot add shared suppliers');
reset role;
