-- Supplier price alerts (migration 38): applies twice; a price change after a sent quote is flagged
-- (up, down, out of stock, removed) with the cost impact; changes before the quote, DRAFT PDFs,
-- unsent, rejected and expired quotes, other suppliers and other companies' dealer prices are not;
-- the latest sent quote per client is watched, a signed proposal watches the signed option;
-- "Mark as seen" hides alerts until the next change; crew and portal clients are refused.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000038_price_alerts.sql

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
select public.t_expect(true, 'migration 38 applies twice without errors');

insert into public.companies (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000004'), ('a0000000-0000-0000-0000-000000000009'),
  ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'client'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');

-- Shared catalog and two public suppliers.
insert into public.catalog_items (id, company_id, type, brand, model, specs) values
  ('11000000-0000-0000-0000-000000000001', null, 'panel', 'PanelCo', 'P-620', '{}'),
  ('11000000-0000-0000-0000-000000000002', null, 'inverter', 'InvCo', 'H-8K', '{}'),
  ('11000000-0000-0000-0000-000000000003', null, 'battery', 'BatCo', 'B-16', '{}'),
  ('11000000-0000-0000-0000-000000000004', null, 'mounting', 'RailCo', 'Rail 2.4 m', '{}'),
  ('11000000-0000-0000-0000-000000000005', null, 'cable', 'CableCo', 'PV 6 mm²', '{}');
insert into public.suppliers (id, company_id, name) values
  ('22000000-0000-0000-0000-000000000001', null, 'Supplier One'),
  ('22000000-0000-0000-0000-000000000002', null, 'Supplier Two');

-- Prices before the quotes (a week ago).
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, captured_at) values
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000001', 6000, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000001', 80000, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000003', '22000000-0000-0000-0000-000000000001', 120000, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000004', '22000000-0000-0000-0000-000000000001', 540, current_date - 7, 'list', now() - interval '7 days'),
  (null, '11000000-0000-0000-0000-000000000005', '22000000-0000-0000-0000-000000000002', 7200, current_date - 7, 'list', now() - interval '7 days');

insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Sent quote'),
  ('c0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Draft only'),
  ('c0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'Rejected'),
  ('c0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'Expired'),
  ('c0000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000000', 'Signed Best online'),
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'Other company');

insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Better', '{}'),
  ('d0000000-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Better', '{}'),
  ('d0000000-0000-0000-0000-000000000021', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000002', 'Good', '{}'),
  ('d0000000-0000-0000-0000-000000000031', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000003', 'Good', '{}'),
  ('d0000000-0000-0000-0000-000000000041', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000004', 'Good', '{}'),
  ('d0000000-0000-0000-0000-000000000051', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000005', 'Better', '{}'),
  ('d0000000-0000-0000-0000-000000000052', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000005', 'Best', '{}'),
  ('d0000000-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'Good', '{}');

-- Purchasing lists at the old prices (each design one BOM).
insert into public.boms (id, company_id, design_id)
  select ('b' || substr(d.id::text, 2))::uuid, d.company_id, d.id from public.designs d;
insert into public.bom_lines (company_id, bom_id, catalog_item_id, description, section, qty, unit_price, supplier_id, price_date, sort_order)
  select d.company_id, ('b' || substr(d.id::text, 2))::uuid, v.item::uuid, v.descr, v.section::public.bom_section, v.qty, v.price, v.sup::uuid, current_date - 7, v.n
  from public.designs d,
  (values
    ('11000000-0000-0000-0000-000000000001', 'PanelCo P-620', 'panels', 16, 6000, '22000000-0000-0000-0000-000000000001', 1),
    ('11000000-0000-0000-0000-000000000002', 'InvCo H-8K', 'inverter', 1, 80000, '22000000-0000-0000-0000-000000000001', 2),
    ('11000000-0000-0000-0000-000000000003', 'BatCo B-16', 'battery', 1, 120000, '22000000-0000-0000-0000-000000000001', 3),
    ('11000000-0000-0000-0000-000000000004', 'Rail 2.4 m', 'mounting', 10, 540, '22000000-0000-0000-0000-000000000001', 4),
    ('11000000-0000-0000-0000-000000000005', 'PV cable 6 mm², 100 m', 'dc', 1, 7200, '22000000-0000-0000-0000-000000000002', 5)
  ) as v(item, descr, section, qty, price, sup, n)
  where d.id <> 'd0000000-0000-0000-0000-000000000052';
-- The Best option of client 5 has a bigger battery bank.
insert into public.bom_lines (company_id, bom_id, catalog_item_id, description, section, qty, unit_price, supplier_id, price_date, sort_order)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000052', '11000000-0000-0000-0000-000000000003', 'BatCo B-16', 'battery', 2, 120000,
          '22000000-0000-0000-0000-000000000001', current_date - 7, 1);
-- A line with no supplier or price (buy elsewhere) never alerts.
insert into public.bom_lines (company_id, bom_id, catalog_item_id, description, section, qty, unit_price, supplier_id, sort_order)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000011', null, 'Conduit (buy locally)', 'ac', 20, null, null, 9);

-- Quotes made 3 days ago.
insert into public.quotes (id, company_id, design_id, status, total_php, issued_on, valid_until, quote_no, price_snapshot, created_at) values
  -- Client 1: an older sent quote, then the latest sent quote (only the latest is watched).
  ('f0000000-0000-0000-0000-000000000010', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000011', 'sent', 500000, current_date - 4, current_date + 26, 'Q-OLD', '{"draft":false}', now() - interval '4 days'),
  ('f0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000012', 'sent', 500000, current_date - 3, current_date + 27, 'Q-1', '{"draft":false}', now() - interval '3 days'),
  ('f0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000021', 'draft', 500000, current_date - 3, current_date + 27, 'Q-2', '{"draft":false}', now() - interval '3 days'),
  ('f0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000031', 'rejected', 500000, current_date - 3, current_date + 27, 'Q-3', '{"draft":false}', now() - interval '3 days'),
  ('f0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000041', 'sent', 500000, current_date - 40, current_date - 10, 'Q-4', '{"draft":false}', now() - interval '3 days'),
  ('f0000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000051', 'draft', 500000, current_date - 3, current_date + 27, 'Q-5', '{"draft":false}', now() - interval '3 days'),
  ('f0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-0000000000b1', 'sent', 500000, current_date - 3, current_date + 27, 'Q-B', '{"draft":false}', now() - interval '3 days');
-- Client 5 signed the Best option online (the quote itself was for Better).
insert into public.proposals (company_id, quote_id, client_id, token, content, content_sha256, status, deposit_pct, expires_on, accepted_option, accepted_design_id, signer_name, signed_at)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-000000000005', repeat('a', 43), '{}', 'x',
          'accepted', 0.3, current_date + 27, 'Best', 'd0000000-0000-0000-0000-000000000052', 'Client Five', now());

-- Price changes after the quotes (today):
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, stock) values
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000001', 6300, current_date, 'list', 'in_stock'),          -- panel up ₱300
  (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000001', 76000, current_date, 'list', 'in_stock'),        -- inverter down ₱4,000
  (null, '11000000-0000-0000-0000-000000000003', '22000000-0000-0000-0000-000000000001', 0.01, current_date, 'list', 'out_of_stock'),     -- battery out of stock
  (null, '11000000-0000-0000-0000-000000000004', '22000000-0000-0000-0000-000000000001', 540, current_date, 'list', 'in_stock'),          -- rail: same price posted again
  -- Another supplier's price for the panel does not touch the quote's supplier.
  (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000002', 5000, current_date, 'list', 'in_stock'),
  -- A dealer price for company B only: never seen by company A.
  (null, '11000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000001', 70000, current_date, 'list', 'in_stock');
update public.supplier_prices set for_company_id = 'bbbbbbbb-0000-0000-0000-000000000000' where price_php = 70000;
-- The rail is now sold only by 100 pieces (the quote needs 10). Posting the same ₱540 above did not alert.
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, min_qty) values
  (null, '11000000-0000-0000-0000-000000000004', '22000000-0000-0000-0000-000000000001', 400, current_date, 'list', 100);
-- Cable supplier removed its price.
delete from public.supplier_prices where catalog_item_id = '11000000-0000-0000-0000-000000000005';

-- ---------------------------------------------------------------- owner A
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
create temporary table t_a as select * from public.price_alerts();

select public.t_expect((select count(distinct quote_id) = 2 from t_a), 'two quotes flagged: the sent one and the signed one');
select public.t_expect((select bool_and(quote_no in ('Q-1', 'Q-5')) from t_a), 'not the older quote, the unsent draft, the rejected or the expired one, nor company B');
select public.t_expect((select string_agg(kind || ':' || description, ',' order by kind) from t_a where quote_no = 'Q-1')
                       = 'down:InvCo H-8K,min_order:Rail 2.4 m,out_of_stock:BatCo B-16,removed:PV cable 6 mm², 100 m,up:PanelCo P-620',
                       'Q-1: panel up, inverter down, battery out of stock, rails now only from 100 pieces, cable removed');
select public.t_expect((select min_order_qty = 100 from t_a where quote_no = 'Q-1' and kind = 'min_order'), 'the new minimum order is shown');
select public.t_expect((select impact_php = 4800 and current_price_php = 6300 and quoted_price_php = 6000 and supplier_name = 'Supplier One'
                        from t_a where quote_no = 'Q-1' and kind = 'up'), 'panel: 16 × ₱300 = ₱4,800 more, from the same supplier');
select public.t_expect((select impact_php = -4000 and current_price_php = 76000 from t_a where quote_no = 'Q-1' and kind = 'down'),
                       'inverter: ₱4,000 less (company B''s dealer price is not used)');
select public.t_expect((select changed_at is not null and current_price_php is null and impact_php is null from t_a where quote_no = 'Q-1' and kind = 'out_of_stock'),
                       'out of stock is dated, with no new price');
select public.t_expect((select string_agg(description || '=' || kind || ':' || qty, ',' order by description) from t_a where quote_no = 'Q-5')
                       = 'BatCo B-16=out_of_stock:2.00', 'signed proposal watches the signed Best option (2 batteries)');
select public.t_expect((select option_label = 'Best' and client_name = 'Signed Best online' from t_a where quote_no = 'Q-5'), 'the signed option and client are named');

create temporary table t_one as select * from public.price_alerts('c0000000-0000-0000-0000-000000000001');
select public.t_expect((select count(*) = 5 and bool_and(quote_no = 'Q-1') from t_one), 'one client only');

-- Mark Q-1 as seen: its alerts go away; a later change shows again.
select public.mark_price_alerts_seen('f0000000-0000-0000-0000-000000000001');
select public.t_expect((select count(*) = 0 from public.price_alerts('c0000000-0000-0000-0000-000000000001')), 'seen alerts are hidden');
reset role;
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, captured_at)
  values (null, '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000001', 6500, current_date, 'list', now() + interval '1 minute');
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect((select count(*) = 1 and min(impact_php) = 8000 from public.price_alerts('c0000000-0000-0000-0000-000000000001')),
                       'a newer change shows again for sales (panel now ₱500 × 16)');

-- Own company price beats the shared list.
reset role;
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file, captured_at)
  values ('aaaaaaaa-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000001', 6000, current_date, 'own', now() + interval '2 minutes');
set role authenticated;
select public.t_expect((select count(*) = 0 from public.price_alerts('c0000000-0000-0000-0000-000000000001')),
                       'the company''s own price (back to ₱6,000) wins over the supplier list');

-- ---------------------------------------------------------------- refused
select public.t_expect_error($q$select public.mark_price_alerts_seen('f0000000-0000-0000-0000-00000000000b')$q$, 'cannot mark another company''s quote');
select public.t_expect_error($q$insert into public.quote_price_alerts_seen (quote_id, company_id) values ('f0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000')$q$,
                             'seen marks are written only through the function');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect_error($q$select * from public.price_alerts()$q$, 'crew do not see costs');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect_error($q$select * from public.price_alerts()$q$, 'portal clients are refused');
select set_config('request.jwt.claim.sub', '', false);
select public.t_expect_error($q$select * from public.price_alerts()$q$, 'signed-out visitors are refused');

-- Company B sees only its own quote: its dealer inverter price ₱70,000 is a drop from ₱80,000.
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) filter (where kind = 'down' and description = 'InvCo H-8K' and current_price_php = 70000) = 1
                               and bool_and(quote_no = 'Q-B') from public.price_alerts()), 'company B: its dealer price, its quote only');
reset role;
