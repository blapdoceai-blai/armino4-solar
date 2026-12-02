-- Supplier accounts (migration 34): re-runnable; an installer makes a link, a supplier registers with
-- it and posts prices; suppliers see none of the installers' data; public prices reach linked
-- installers (and everyone once listed); dealer prices reach only their installer; out-of-stock prices
-- are not offered; supplier products wait for review; installer and supplier accounts stay apart.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000034_supplier_accounts.sql
\ir ../migrations/20261202000034_supplier_accounts.sql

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
select public.t_expect(true, 'migration 34 applies twice without errors');

insert into public.companies (id, name, brand_name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A Corp', 'A Solar'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B Corp', null);
update public.companies set max_users = null;
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.ph', now()),
  ('a0000000-0000-0000-0000-000000000003', 'crew@a.ph', now()),
  ('b0000000-0000-0000-0000-000000000001', 'owner@b.ph', now()),
  ('5a000000-0000-0000-0000-000000000001', 'sales@supplier-x.ph', now()),
  ('5a000000-0000-0000-0000-000000000002', 'sales@supplier-y.ph', now()),
  ('ad000000-0000-0000-0000-000000000001', 'team@armino4.ph', now());
insert into public.profiles (user_id, company_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'Owner A'),
  ('a0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew', 'Crew A'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner', 'Owner B'),
  ('ad000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'engineer', 'App team');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');
insert into public.clients (id, company_id, name) values ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Secret client A');
-- A company's own price (private to A) and the seeded shared list stay as they were.
insert into public.suppliers (id, company_id, name) values ('5f000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'A private shop');
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file)
  select 'aaaaaaaa-0000-0000-0000-000000000000', id, '5f000000-0000-0000-0000-000000000001', 9999, '2026-12-01', 'A typed it' from public.catalog_items where engine_key = 'tcl-615';

create temp table it as select engine_key as k, id from public.catalog_items where company_id is null and engine_key is not null;
grant select on it to authenticated, anon;

set role authenticated;

-- ---------------------------------------------------------------- installer A makes links
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
select public.t_expect_error($q$select * from public.invite_supplier('crew try')$q$, 'crew cannot invite suppliers');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
create temp table links as select * from public.invite_supplier('Supplier X') union all select * from public.invite_supplier('Supplier Y') union all select * from public.invite_supplier('to cancel');
select public.t_expect((select count(*) = 3 and bool_and(length(token) = 64) from links), 'owner makes three 64-character links');
select public.t_expect((select count(*) = 3 from public.supplier_invites), 'owner sees own open links');
select public.revoke_supplier_invite((select i.id from public.supplier_invites i where note = 'to cancel'));
grant select on links to authenticated, anon;

select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 0 from public.supplier_invites), 'installer B cannot see A''s links');
select public.t_expect_error($q$select public.revoke_supplier_invite((select id from links limit 1))$q$, 'installer B cannot cancel A''s link');

-- ---------------------------------------------------------------- the link page before sign-up
set role anon;
select public.t_expect((select company_name = 'A Solar' and status = 'open' from public.supplier_invite_info((select token from links limit 1))),
  'signed-out supplier sees only who invited them');
select public.t_expect((select count(*) = 0 from public.supplier_invite_info('nope-nope-nope-nope-nope-nope-nope-nope')), 'unknown link shows nothing');
set role authenticated;

-- ---------------------------------------------------------------- supplier X registers
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.register_supplier((select token from links offset 2 limit 1), 'X Solar Trading', 'Xavier')$q$, 'a cancelled link cannot be used');
create temp table x as select public.register_supplier((select token from links limit 1), 'X Solar Trading', 'Xavier', 'Quezon City', '0917 111 1111', null, 'Sales@X.ph', '123') as id;
grant select on x to authenticated;
select public.t_expect((select name = 'X Solar Trading' and email = 'sales@x.ph' and jsonb_array_length(linked) = 1 and not listed from public.my_supplier()), 'supplier X registered, linked to A, not listed yet');
select public.t_expect_error($q$select public.register_supplier((select token from links limit 1), 'X again', 'Xavier')$q$, 'one supplier company per account');
select public.t_expect_error($q$select public.start_company('X as installer', 'Xavier')$q$, 'a supplier account cannot start an installer company');

-- A supplier sees nothing of the installers.
select public.t_expect((select count(*) = 0 from public.clients), 'supplier sees no clients');
select public.t_expect((select count(*) = 0 from public.companies), 'supplier sees no installer company rows');
select public.t_expect((select count(*) = 0 from public.profiles), 'supplier sees no installer profiles');
select public.t_expect((select count(*) = 0 from public.designs), 'supplier sees no designs');
select public.t_expect((select count(*) = 0 from public.quotes), 'supplier sees no quotes');
select public.t_expect((select count(*) = 0 from public.supplier_invites), 'supplier sees no installer links');
select public.t_expect((select count(*) = 1 from public.suppliers), 'supplier sees only its own supplier row');
select public.t_expect((select count(*) = 0 from public.supplier_prices where supplier_id <> (select id from x)), 'supplier sees no other supplier''s prices');
select public.t_expect((select count(*) > 10 from public.supplier_catalog()), 'supplier sees the catalog to price');

-- Prices: VAT-exclusive turns VAT-inclusive; dealer price only to linked installers.
select public.save_my_price((select id from it where k = 'tcl-615'), null, 5000, false, null, 'in_stock', '2026-12-02', '2026-12-31');
select public.save_my_price((select id from it where k = 'tcl-615'), 'aaaaaaaa-0000-0000-0000-000000000000', 4800, true);
select public.save_my_price((select id from it where k = 'goomax-rail-2400'), null, 500, true, null, 'out_of_stock');
select public.save_my_price((select id from it where k = 'goomax-mid-30'), null, 30, true, 100, 'in_stock', '2026-11-01', '2026-11-15');
select public.t_expect((select price_php = 5600 and description like '%(₱5,000.00 + 12% VAT)' from public.my_supplier_prices() p join it on it.id = p.catalog_item_id where it.k = 'tcl-615' and p.for_company_id is null),
  'VAT-exclusive ₱5,000 is stored as ₱5,600 with the note');
select public.t_expect_error($q$select public.save_my_price((select id from it where k = 'tcl-615'), 'bbbbbbbb-0000-0000-0000-000000000000', 1, true)$q$, 'no dealer price for an installer not linked');
select public.t_expect_error($q$select public.save_my_price((select id from it where k = 'tcl-615'), null, 0, true)$q$, 'price must be above zero');
select public.t_expect_error($q$select public.save_my_price((select id from it where k = 'tcl-615'), null, 10, true, null, 'in_stock', '2030-01-01')$q$, 'no future price dates');
select public.t_expect_error($q$insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file) select null, id, (select id from x), 1, '2026-12-02', 'sneaky' from it limit 1$q$, 'supplier cannot write prices directly');
update public.suppliers set listed = true;
select public.t_expect((select not listed from public.my_supplier()), 'supplier cannot list itself');
select public.t_expect((select count(*) = 0 from public.admin_suppliers()), 'admin list is empty for a supplier');
select public.t_expect_error($q$select public.admin_set_supplier_listed((select id from x), true)$q$, 'supplier cannot call the app team functions');

-- A product we do not know yet: pending, with its datasheet in the supplier's own folder.
insert into storage.objects (bucket_id, name) values ('supplier-files', (select id from x)::text || '/acme-500.pdf');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('supplier-files', 'bbbbbbbb-0000-0000-0000-000000000000/x.pdf')$q$, 'supplier uploads only into its own folder');
select public.submit_supplier_product('panel', 'Acme', 'ACME-500M', (select id from x)::text || '/acme-500.pdf', 'New panel');
select public.t_expect_error($q$select public.submit_supplier_product('panel', 'TCL', (select model from public.supplier_catalog() where id = (select id from it where k = 'tcl-615')))$q$, 'cannot submit a product already listed');
select public.t_expect((select status = 'pending' from public.supplier_catalog() where brand = 'Acme'), 'supplier sees its pending product');
select public.save_my_price((select id from public.supplier_catalog() where brand = 'Acme'), null, 4000, true);

-- ---------------------------------------------------------------- installer A sees X's prices
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 2 from public.latest_prices where supplier_id = (select id from x) and catalog_item_id in (select id from public.catalog_items where engine_key in ('tcl-615'))),
  'A sees X''s public and dealer price for the panel');
select public.t_expect((select count(*) = 0 from public.latest_prices lp join public.catalog_items c on c.id = lp.catalog_item_id where lp.supplier_id = (select id from x) and c.engine_key = 'goomax-rail-2400'),
  'out-of-stock price is not offered');
select public.t_expect((select count(*) = 0 from public.catalog_items where brand = 'Acme'), 'pending product is hidden from installers');
select public.t_expect((select linked and registered and not listed and price_count = 3 and dealer_count = 1 and expired_count = 1 from public.installer_suppliers() where id = (select id from x)),
  'A''s supplier list: X linked, registered, 3 public prices (1 expired), 1 dealer price');
select public.t_expect((select count(*) = 1 from storage.objects where bucket_id = 'supplier-files'), 'linked installer can open X''s datasheet');
update public.supplier_prices set price_php = 1 where supplier_id = (select id from x);
select public.t_expect((select count(*) = 0 from public.supplier_prices where supplier_id = (select id from x) and price_php = 1), 'installer update touches no supplier rows');
select public.t_expect_error($q$insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, for_company_id) select 'aaaaaaaa-0000-0000-0000-000000000000', id, (select id from x), 1, '2026-12-02', 'x', 'bbbbbbbb-0000-0000-0000-000000000000' from it limit 1$q$, 'installer rows cannot carry a dealer target');

-- ---------------------------------------------------------------- installer B: not linked, not listed
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 0 from public.suppliers where id = (select id from x)), 'B does not see unlisted supplier X');
select public.t_expect((select count(*) = 0 from public.latest_prices where supplier_id = (select id from x)), 'B sees none of X''s prices');
select public.t_expect((select count(*) = 0 from public.supplier_prices where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'B does not see A''s own prices');
select public.t_expect((select count(*) = 0 from storage.objects where bucket_id = 'supplier-files'), 'B cannot open X''s datasheet');

-- ---------------------------------------------------------------- the app team lists X and reviews the product
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) >= 1 from public.admin_suppliers() where id = (select id from x) and not listed), 'app team sees X waiting');
select public.t_expect((select count(*) = 1 and not bool_and(known_brand) from public.admin_pending_products()), 'app team sees the pending product with an unknown brand');
select public.admin_set_supplier_listed((select id from x), true);
select public.admin_review_product((select id from public.admin_pending_products() limit 1), true, 'Datasheet checked; specs to add');

select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 from public.latest_prices lp join public.catalog_items c on c.id = lp.catalog_item_id where lp.supplier_id = (select id from x) and c.engine_key = 'tcl-615'),
  'once listed, B sees X''s public panel price but not A''s dealer price');
select public.t_expect((select count(*) = 0 from public.latest_prices where for_company_id is not null), 'B never sees dealer prices of others');
select public.t_expect((select count(*) = 1 from public.catalog_items where brand = 'Acme'), 'approved product reaches installers (designs still need specs)');

-- ---------------------------------------------------------------- supplier Y: a second link, name rules
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000002', false);
select public.t_expect_error($q$select public.register_supplier((select token from links offset 1 limit 1), 'x solar trading', 'Yna')$q$, 'a registered supplier name cannot be taken twice');
select public.register_supplier((select token from links offset 1 limit 1), '1SOLARMAN', 'Yna');
select public.t_expect((select count(*) = 1 from public.my_supplier() where name = '1SOLARMAN'), 'Y registers under a name we typed in from a photo');
select public.t_expect((select count(*) = 0 from public.supplier_prices where supplier_id <> public.my_supplier_id()), 'Y sees none of X''s or the old list''s prices');
select public.t_expect_error($q$select public.accept_supplier_link((select token from links offset 1 limit 1))$q$, 'a used link cannot be used again');
reset role;
select public.t_expect((select count(*) = 1 from public.suppliers where name = '1SOLARMAN (old price list)' and registered_at is null), 'the old typed-in list keeps its prices under a new name');

-- Installer accounts cannot become suppliers, and supplier accounts cannot join an installer team.
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
create temp table l2 as select * from public.invite_supplier('for B owner');
grant select on l2 to authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.register_supplier((select token from l2), 'B as supplier', 'Owner B')$q$, 'an installer account cannot register a supplier');
reset role;
select public.t_expect_error($q$insert into public.profiles (user_id, company_id, role) values ('5a000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'sales')$q$, 'a supplier account cannot be added to an installer team');

-- Supplier X accepts B's new link: now linked to both.
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
create temp table l3 as select * from public.invite_supplier('X again');
grant select on l3 to authenticated;
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.accept_supplier_link((select token from l3));
select public.t_expect((select jsonb_array_length(linked) = 1 from public.my_supplier()), 'a second link from the same installer adds no duplicate');
select public.remove_my_price((select id from it where k = 'tcl-615'), 'aaaaaaaa-0000-0000-0000-000000000000');
select public.t_expect((select count(*) = 0 from public.my_supplier_prices() where for_company_id is not null), 'supplier removes its dealer price');
reset role;
