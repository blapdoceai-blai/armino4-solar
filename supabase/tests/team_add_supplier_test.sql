-- Migration 90: the ARMINO4 team adds a shared typed-in supplier (then uploads its price list on its row).
\set ON_ERROR_STOP 1
\ir ../migrations/20261215000090_team_add_supplier.sql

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
    raise notice 'ok   % (%)', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL % (no error)', label;
end $$;
grant execute on function public.t_expect(boolean, text) to authenticated;
grant execute on function public.t_expect_error(text, text) to authenticated;

insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001'), ('ad000000-0000-0000-0000-000000000001');
insert into public.companies (id, name, region) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Sun Co', 'NCR');
insert into public.profiles (user_id, company_id, role) values ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');
insert into public.suppliers (company_id, name, listed) values (null, 'Alpha Solar', true);

set role authenticated;
set request.jwt.claim.sub = 'a0000000-0000-0000-0000-000000000001';
select public.t_expect_error($$select public.team_add_supplier('Angel Solar New Energy Corp')$$, 'an installer cannot add a shared supplier');

set request.jwt.claim.sub = 'ad000000-0000-0000-0000-000000000001';
select public.t_expect_error($$select public.team_add_supplier(' ')$$, 'a blank name is refused');
select public.t_expect_error($$select public.team_add_supplier('alpha  solar')$$, 'a name already in the shared list is refused');
select public.team_add_supplier('  Angel Solar   New Energy Corp ', 'Quezon City', null, '0917') as angel \gset
select public.t_expect(public.is_typed_in_supplier(:'angel'), 'the new supplier is a shared typed-in supplier (Upload price list works on it)');
reset role;
select public.t_expect((select name = 'Angel Solar New Energy Corp' and listed and company_id is null and island_group = 'luzon'
                         and regions_served = array['NCR'] and address = 'Quezon City' and phone = '0917'
                        from public.suppliers where id = :'angel'), 'saved tidy, listed for everyone, area Luzon / NCR');

set role authenticated;
set request.jwt.claim.sub = 'a0000000-0000-0000-0000-000000000001';
select public.t_expect(exists (select 1 from public.installer_suppliers() where id = :'angel'), 'installers see the new supplier');
reset role;
\ir ../migrations/20261215000090_team_add_supplier.sql
select public.t_expect(true, 'migration 90 applies twice');
