-- Typed-in equipment (migration 89): an installer types brand/model, price, supplier name and address. A listed model
-- just gets the company's own price; a new model needs key specs, stays private and unverified; the datasheet follows.
\set ON_ERROR_STOP 1
\ir ../migrations/20261213000089_typed_equipment.sql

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

insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000002'),
  ('b0000000-0000-0000-0000-000000000001'), ('ad000000-0000-0000-0000-000000000001');
insert into public.companies (id, name, region) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Sun Co', 'NCR'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Other Co', 'VII');
update public.company_billing set plan = 'enterprise', plan_until = null;
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');

-- Listed: Zeta ZI-8K (checked specs, priced) and Zeta ZI-10K (checked specs, hidden: no price yet).
insert into public.catalog_items (id, company_id, type, brand, model, engine_key, specs, specs_review, status) values
  ('11000000-0000-0000-0000-000000000001', null, 'inverter', 'Zeta', 'ZI-8K 8 kW', 'zeta-8k',
   '{"id":"zeta-8k","brand":"Zeta","model":"Zeta ZI-8K","phase":"single","acKw":8,"mpptCount":2,"inputsPerMppt":1,"mpptRangeV":[120,500],"maxDcV":550,"maxInputCurrentPerMpptA":16,"maxIscPerMpptA":20,"maxPvKwp":10.4}', 'checked', 'approved'),
  ('11000000-0000-0000-0000-000000000002', null, 'inverter', 'Zeta', 'ZI-10K 10 kW', 'zeta-10k',
   '{"id":"zeta-10k","brand":"Zeta","model":"Zeta ZI-10K","phase":"single","acKw":10,"mpptCount":2,"inputsPerMppt":1,"mpptRangeV":[120,500],"maxDcV":550,"maxInputCurrentPerMpptA":16,"maxIscPerMpptA":20,"maxPvKwp":13}', 'checked', 'approved');
update public.catalog_items set hidden_no_price = (id = '11000000-0000-0000-0000-000000000002');
insert into public.suppliers (id, company_id, name, listed) values ('5b000000-0000-0000-0000-000000000001', null, 'Alpha Solar', true);
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file) values
  (null, '11000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001', 60000, (now() at time zone 'Asia/Manila')::date, 'a.pdf');

\set inv '{"id":"x","brand":"x","model":"x","phase":"single","acKw":6,"batteryClass":"LV","batteryVoltageRangeV":[40,60],"mpptCount":2,"inputsPerMppt":1,"mpptRangeV":[150,425],"maxDcV":500,"maxInputCurrentPerMpptA":13,"maxIscPerMpptA":17,"maxPvKwp":7.8,"tier1OrKnownBrand":true}'

set role authenticated;
-- ---------------------------------------------------------------- the owner of Sun Co
set request.jwt.claim.sub = 'a0000000-0000-0000-0000-000000000001';
select public.t_expect((select count(*) from public.typed_equipment_find('inverter', array['zeta'])) = 2, 'find shows both listed Zeta inverters (hidden one too)');
select public.t_expect((select exact from public.typed_equipment_find('inverter', array['zeta', 'zi8k']) limit 1), 'brand + model code is an exact match');
select public.t_expect(not exists (select 1 from public.catalog_items where id = '11000000-0000-0000-0000-000000000002'), 'the unpriced listed inverter is hidden before');

-- A listed model: only the price is added, the checked specs stay.
select public.t_expect((select action from public.add_typed_equipment('11000000-0000-0000-0000-000000000002', null, null, null, null, 72000, 'Bravo Electrical', 'Quezon City')) = 'listed',
  'a picked listed model just gets the price');
select public.t_expect(exists (select 1 from public.catalog_items where id = '11000000-0000-0000-0000-000000000002'), 'the own price shows the hidden product for this company');
select public.t_expect('zeta-10k' not in (select public.retired_catalog_keys()), 'and keeps it in the equipment lists');
select public.t_expect((select price_php from public.latest_prices where catalog_item_id = '11000000-0000-0000-0000-000000000002') = 72000, 'the price is in latest_prices');
select public.t_expect((select specs_review from public.catalog_items where id = '11000000-0000-0000-0000-000000000002') = 'checked', 'checked specs untouched');
-- Typing the same model code (no pick) also finds the listed one; typed specs are ignored.
select public.t_expect((select action from public.add_typed_equipment(null, 'inverter', 'zeta', 'ZI 8K', :'inv'::jsonb, 58000, 'bravo electrical', 'Quezon City, Metro Manila')) = 'listed',
  'the same model code typed is matched to the listed product');
select public.t_expect((select count(*) from public.suppliers where company_id = 'aaaaaaaa-0000-0000-0000-000000000000') = 1, 'the same supplier name is reused (any case)');
select public.t_expect((select address from public.suppliers where company_id = 'aaaaaaaa-0000-0000-0000-000000000000') = 'Quezon City, Metro Manila', 'its address is updated');
select public.t_expect((select island_group from public.suppliers where company_id = 'aaaaaaaa-0000-0000-0000-000000000000') = 'luzon', 'a new supplier gets the company region');

-- A new model needs the key specs.
select public.t_expect_error($q$select public.add_typed_equipment(null, 'inverter', 'Nova', 'NV-6K', null, 45000, 'Bravo Electrical', 'Quezon City')$q$, 'a new model without specs is refused');
select public.t_expect_error($q$select public.add_typed_equipment(null, 'inverter', 'Nova', 'NV-6K', '{"acKw":6}', 45000, 'Bravo Electrical', 'Quezon City')$q$, 'incomplete specs are refused');
select public.t_expect_error($q$select public.add_typed_equipment(null, 'inverter', 'Nova', 'NV-6K', null, 0, 'Bravo Electrical', 'Quezon City')$q$, 'a zero price is refused');
select public.t_expect_error($q$select public.add_typed_equipment(null, 'inverter', 'Nova', 'NV-6K', null, 45000, 'Bravo Electrical', '')$q$, 'the address is required');
select * from public.add_typed_equipment(null, 'inverter', 'Nova', 'NV-6K', :'inv'::jsonb, 45000, 'Charlie Solar', 'Cebu City') \gset new_
select public.t_expect(:'new_action' = 'new', 'a new model is added');
select public.t_expect((select company_id from public.catalog_items where id = :'new_item_id') = 'aaaaaaaa-0000-0000-0000-000000000000', 'private to the company');
select public.t_expect((select specs_review from public.catalog_items where id = :'new_item_id') = 'unverified', 'its specs are unverified');
select public.t_expect((select specs ->> 'model' from public.catalog_items where id = :'new_item_id') = 'Nova NV-6K (typed specs)', 'the model says typed specs');
select public.t_expect((select (specs ->> 'specsUnverified')::boolean and specs ->> 'id' = engine_key and not (specs ->> 'tier1OrKnownBrand')::boolean
                          from public.catalog_items where id = :'new_item_id'), 'unverified flag, own engine id, no brand flag from the form');
select public.t_expect((select count(*) from public.typed_equipment_list()) = 1, 'the typed list shows it with its price');
select public.t_expect((select supplier_name || ' ' || price_php::int from public.typed_equipment_list()) = 'Charlie Solar 45000', 'with supplier and price');
-- Typing it again updates it instead of making a second one.
select public.t_expect((select action from public.add_typed_equipment(null, 'inverter', 'NOVA', 'nv 6k', :'inv'::jsonb, 44000, 'Charlie Solar', 'Cebu City')) = 'mine', 'the same typed model is reused');
select public.t_expect((select count(*) from public.catalog_items where company_id is not null) = 1, 'still one typed product');

-- The datasheet follows.
select public.t_expect_error(format($q$select public.attach_typed_datasheet(%L, 'installer-bbbbbbbb-0000-0000-0000-000000000000/nv.pdf')$q$, :'new_item_id'), 'another company folder is refused');
select public.attach_typed_datasheet(:'new_item_id', 'installer-aaaaaaaa-0000-0000-0000-000000000000/nv.pdf');
select public.t_expect((select specs_source like '%datasheet attached' from public.catalog_items where id = :'new_item_id'), 'the datasheet is attached');
insert into storage.objects (bucket_id, name) values ('supplier-files', 'installer-aaaaaaaa-0000-0000-0000-000000000000/nv.pdf');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('supplier-files', 'installer-bbbbbbbb-0000-0000-0000-000000000000/x.pdf')$q$, 'cannot upload into another company folder');
select public.t_expect_error($q$select * from public.typed_equipment_queue()$q$, 'installers cannot see the team queue');

-- ---------------------------------------------------------------- crew
set request.jwt.claim.sub = 'a0000000-0000-0000-0000-000000000002';
select public.t_expect_error($q$select public.add_typed_equipment(null, 'inverter', 'Nova', 'NV-8K', null, 45000, 'Xray Solar', 'Quezon City')$q$, 'crew cannot add equipment');

-- ---------------------------------------------------------------- another company
set request.jwt.claim.sub = 'b0000000-0000-0000-0000-000000000001';
select public.t_expect(not exists (select 1 from public.catalog_items where company_id is not null), 'another company does not see the typed product');
select public.t_expect(not exists (select 1 from public.catalog_items where id = '11000000-0000-0000-0000-000000000002'), 'nor the listed one Sun Co priced privately');
select public.t_expect('zeta-10k' in (select public.retired_catalog_keys()), 'it stays hidden for them');
select public.t_expect(not exists (select 1 from public.typed_equipment_find('inverter', array['nova'])), 'find does not show it to them');
select public.t_expect(not exists (select 1 from storage.objects where name like 'installer-aaaaaaaa%'), 'nor its datasheet file');

-- ---------------------------------------------------------------- the ARMINO4 team
set request.jwt.claim.sub = 'ad000000-0000-0000-0000-000000000001';
select public.t_expect((select company_name || ' ' || name from public.typed_equipment_queue()) = 'Sun Co Nova NV-6K', 'the team sees the typed product');
select public.t_expect(exists (select 1 from storage.objects where name like 'installer-aaaaaaaa%'), 'and can open its datasheet');
reset role;
reset request.jwt.claim.sub;

-- Re-runnable.
\ir ../migrations/20261213000089_typed_equipment.sql
select public.t_expect((select count(*) from public.catalog_items where company_id is not null) = 1, 'migration 89 runs twice');
