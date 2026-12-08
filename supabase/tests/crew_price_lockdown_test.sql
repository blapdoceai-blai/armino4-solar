-- Crew price lockdown (migration 44): applies twice; crew and portal clients can no longer read
-- quotes, purchasing lists, supplier prices, proposals, quote PDFs or signatures; owner, engineer and
-- sales still can; crew keep what they need for installation (client, design, bill photos, datasheets).
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000044_crew_price_lockdown.sql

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
select public.t_expect(true, 'migration 44 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A');
-- Migration 77: prices, purchasing lists and quotes need an open list or a plan; these companies have a plan.
update public.company_billing set plan = 'enterprise', plan_until = null;
insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000003'), ('a0000000-0000-0000-0000-000000000004'),
  ('a0000000-0000-0000-0000-000000000009');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales'),
  ('a0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'engineer'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'client');
insert into public.clients (id, company_id, name, portal_user_id) values
  ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client', 'a0000000-0000-0000-0000-000000000009');
insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000001', 'Good', '{}');
insert into public.quotes (id, company_id, design_id, status, total_php, price_snapshot) values
  ('f0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001', 'sent', 400000,
   '{"totals":{"equipmentPhp":250000,"markupPhp":50000}}');
insert into public.boms (id, company_id, design_id) values
  ('b1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001');
insert into public.bom_lines (company_id, bom_id, description, section, qty, unit_price) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000001', 'Panel', 'panels', 12, 7000);
insert into public.catalog_items (id, company_id, type, brand, model, engine_key, tier1) values
  ('11111111-0000-0000-0000-000000000000', null, 'panel', 'Test', 'lockdown panel', null, true);
insert into public.suppliers (id, company_id, name) values ('55555555-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000', 'Prime Tech');
insert into public.supplier_prices (company_id, catalog_item_id, supplier_id, price_php, price_date, source_file) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000000', '55555555-0000-0000-0000-000000000000', 7000, '2026-11-28', 'list.pdf');
insert into public.proposals (id, company_id, quote_id, client_id, token, content, content_sha256, status, deposit_pct, expires_on) values
  ('e0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000001', repeat('a', 43), '{}', 'x', 'open', 0.3, current_date + 30);
insert into storage.buckets (id, name) values ('bill-images', 'bill-images'), ('datasheets', 'datasheets'), ('quote-pdfs', 'quote-pdfs'), ('proposal-signatures', 'proposal-signatures')
  on conflict (id) do nothing;
insert into storage.objects (bucket_id, name) values
  ('quote-pdfs', 'aaaaaaaa-0000-0000-0000-000000000000/q.pdf'),
  ('bill-images', 'aaaaaaaa-0000-0000-0000-000000000000/bill.jpg'),
  ('datasheets', 'aaaaaaaa-0000-0000-0000-000000000000/panel.pdf'),
  ('proposal-signatures', 'aaaaaaaa-0000-0000-0000-000000000000/sig.png');

create or replace function public.t_counts() returns text language sql as $$
  select concat_ws(',',
    (select count(*) from public.quotes), (select count(*) from public.boms), (select count(*) from public.bom_lines),
    (select count(*) from public.supplier_prices where supplier_id = '55555555-0000-0000-0000-000000000000'),
    (select count(*) from public.latest_prices where supplier_id = '55555555-0000-0000-0000-000000000000'),
    (select count(*) from public.proposals),
    (select count(*) from storage.objects where bucket_id = 'quote-pdfs'),
    (select count(*) from storage.objects where bucket_id = 'proposal-signatures'))
$$;
grant execute on function public.t_counts() to authenticated;

set role authenticated;
-- quotes, boms, lines, prices, latest_prices, proposals, quote PDFs, signatures
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect(public.t_counts() = '0,0,0,0,0,0,0,0', 'crew read no quotes, purchasing lists, supplier prices, proposals, quote PDFs or signatures');
select public.t_expect((select count(*) from public.clients) = 1 and (select count(*) from public.designs) = 1, 'crew still read the client and the design');
select public.t_expect((select count(*) from storage.objects where bucket_id in ('bill-images', 'datasheets')) = 2, 'crew still read bill photos and datasheets');
select public.t_expect((select count(*) from public.suppliers where name = 'Prime Tech') = 1, 'crew still see supplier names (no prices)');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect(public.t_counts() = '0,0,0,0,0,1,0,0', 'portal client reads no quote row (price snapshot) or supplier prices, only their own proposal (their price, no costs)');

do $$
declare u text;
begin
  foreach u in array array['a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000003'] loop
    perform set_config('request.jwt.claim.sub', u, false);
    perform public.t_expect(public.t_counts() = '1,1,1,1,1,1,1,1', 'owner/sales/engineer still read everything (' || u || ')');
  end loop;
end $$;
reset role;
