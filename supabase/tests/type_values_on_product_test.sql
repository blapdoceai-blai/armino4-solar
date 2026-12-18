-- Type values on a listed product (migration 92): re-runnable; the ARMINO4 team loads a product's values (hidden
-- ones too) and saves typed values on it; a product hidden for no datasheet comes back with the same id; red values
-- can't be marked checked; removed products are refused; suppliers and installers can do neither.
\set ON_ERROR_STOP 1

\ir ../migrations/20261218000092_type_values_on_product.sql
\ir ../migrations/20261218000092_type_values_on_product.sql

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
select public.t_expect(true, 'migration 92 applies twice without errors');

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
insert into public.suppliers (id, company_id, name, listed) values ('5b000000-0000-0000-0000-000000000001', null, 'X Solar Trading', true);
insert into public.supplier_members (user_id, supplier_id) values ('5a000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001');

create temp table j as select id, engine_key from public.catalog_items where engine_key = 'jinko-tiger-neo-565' and company_id is null;
grant select on j to authenticated;
select public.t_expect((select status = 'retired' and coalesce(datasheet_path, '') = '' from public.catalog_items where id = (select id from j)), 'the JinKo 565 is hidden for no datasheet (migration 83)');
create temp table x as select id from public.catalog_items where company_id is null and status = 'approved' and type = 'panel' and id <> (select id from j) limit 1;
grant select on x to authenticated;
update public.catalog_items set status = 'rejected' where id = (select id from x);

\set panel '{"watts":565,"vocV":51.27,"vmpV":42.21,"iscA":13.98,"impA":13.39,"lengthMm":2278,"widthMm":1134,"tempCoeffVocPct":-0.25,"tempCoeffPmaxPct":-0.29}'

set role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.t_expect((select type = 'panel' and status = 'retired' and specs ? 'vocV' from public.team_product_specs((select id from j))), 'the team loads a hidden product''s values');
select public.t_expect_error($q$select public.team_type_product_specs((select id from j), '{}', '{"watts":565}', '[]', false)$q$, 'values in the wrong shape are refused');
select public.t_expect_error($q$select public.team_type_product_specs((select id from j), '{}', '{"watts":565,"vocV":51.27,"vmpV":42.21,"iscA":13.98,"impA":13.39,"lengthMm":2278,"widthMm":1134}', '[{"field":"vocV","level":"error","message":"x"}]', true)$q$, 'values marked red cannot be marked checked');
select public.t_expect_error($q$select public.team_type_product_specs((select id from x), '{}', '{"watts":565,"vocV":51.27,"vmpV":42.21,"iscA":13.98,"impA":13.39,"lengthMm":2278,"widthMm":1134}', '[]', false)$q$, 'a removed product is refused');
select public.team_type_product_specs((select id from j), '{"watts":565}', :'panel', '[]', true) as st \gset
select public.t_expect(:'st' = 'approved', 'saving typed values shows it again');
reset role;
select public.t_expect((select id = (select id from j) and engine_key = (select engine_key from j) and specs_review = 'checked'
                          and (specs ->> 'vocV')::numeric = 51.27 and specs_source like 'Checked against the datasheet (no file) by the ARMINO4 team%no datasheet file yet'
                          and review_note like '%datasheet values typed in by the ARMINO4 team'
                        from public.catalog_items where id = (select id from j)), 'same id and engine id, checked, "no datasheet file yet", note says why it is back');
set role authenticated;
select public.team_type_product_specs((select id from j), '{}', :'panel', '[]', false) as st \gset
reset role;
select public.t_expect((select specs_review = 'unverified' and status = 'approved' and review_note not like '%typed in by the ARMINO4 team · Back%' from public.catalog_items where id = (select id from j)), 'a second save without the tick is unverified and stays shown');
set role authenticated;

select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select * from public.team_product_specs((select id from j))$q$, 'a supplier cannot load it');
select public.t_expect_error($q$select public.team_type_product_specs((select id from j), '{}', '{}', '[]', false)$q$, 'a supplier cannot save on it');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select * from public.team_product_specs((select id from j))$q$, 'an installer cannot load it');
select public.t_expect_error($q$select public.team_type_product_specs((select id from j), '{}', '{}', '[]', false)$q$, 'an installer cannot save on it');
reset role;
