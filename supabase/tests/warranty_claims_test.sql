-- Warranty claims (migration 46): re-runnable; staff log a failed part and file it; numbering and
-- status dates; a registered supplier sees only claims filed with it (no client details), answers
-- along its own steps and reads the claim photos; other installers and suppliers see nothing.
\set ON_ERROR_STOP 1

\ir ../migrations/20261202000046_warranty_claims.sql
\ir ../migrations/20261202000046_warranty_claims.sql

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
select public.t_expect(true, 'migration 46 applies twice without errors');

insert into public.companies (id, name, brand_name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A Corp', 'A Solar'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B Corp', null);
update public.companies set max_users = null;
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.ph', now()),
  ('a0000000-0000-0000-0000-000000000003', 'crew@a.ph', now()),
  ('b0000000-0000-0000-0000-000000000001', 'owner@b.ph', now()),
  ('5a000000-0000-0000-0000-000000000001', 'x@supplier.ph', now()),
  ('5a000000-0000-0000-0000-000000000002', 'y@supplier.ph', now());
insert into public.profiles (user_id, company_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'Owner A'),
  ('a0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew', 'Crew A'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner', 'Owner B');
insert into public.clients (id, company_id, name) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Secret client A'),
  ('c1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'Other client A'),
  ('c2000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'Client B');
insert into public.service_tickets (id, company_id, client_id, title) values
  ('11000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'c1000000-0000-0000-0000-000000000001', 'Inverter F23'),
  ('11000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'c1000000-0000-0000-0000-000000000002', 'Other client ticket');
-- X is registered and linked to A; Y is registered, linked to nobody and not listed.
insert into public.suppliers (id, company_id, name, registered_at, listed) values
  ('5b000000-0000-0000-0000-000000000001', null, 'X Solar Trading', now(), false),
  ('5b000000-0000-0000-0000-000000000002', null, 'Y Distribution', now(), false);
insert into public.supplier_members (user_id, supplier_id, full_name) values
  ('5a000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001', 'Xavier'),
  ('5a000000-0000-0000-0000-000000000002', '5b000000-0000-0000-0000-000000000002', 'Yna');
insert into public.supplier_links (supplier_id, company_id) values ('5b000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000');
insert into storage.buckets (id, name) values ('install-photos', 'install-photos'), ('supplier-files', 'supplier-files') on conflict do nothing;

set role authenticated;

-- ---------------------------------------------------------------- crew logs a failed inverter
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
create temp table k1 as
  with x as (insert into public.warranty_claims (client_id, ticket_id, warranty_code, part_type, product, serials, installed_on, failed_on, error_code, symptoms, supplier_id)
             values ('c1000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 'inverter', 'inverter', 'Deye SUN-12K-SG01LP1-EU',
                     '2405012345', '2026-06-01', '2026-11-28', 'F23', 'No output since Friday', '5b000000-0000-0000-0000-000000000001')
             returning id, seq, status, filed_on, company_id)
  select * from x;
select public.t_expect((select seq from k1) = 1 and (select status from k1) = 'draft' and (select filed_on from k1) is null, 'crew logs a draft claim, numbered 1');
select public.t_expect((select company_id from k1) = 'aaaaaaaa-0000-0000-0000-000000000000', 'the claim takes the crew''s company');
select public.t_expect((select count(*) from public.warranty_claim_events e where e.claim_id = (select id from k1) and e.kind = 'status' and e.status = 'draft' and e.side = 'installer' and e.author = 'Crew A') = 1,
  'creating the claim is logged with the author');
select public.t_expect_error($q$insert into public.warranty_claims (client_id, ticket_id, product) values ('c1000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000002', 'Deye')$q$,
  'a ticket of another client cannot be claimed');
select public.t_expect_error($q$insert into public.warranty_claims (client_id, product, supplier_id) values ('c1000000-0000-0000-0000-000000000001', 'Deye', '5b000000-0000-0000-0000-000000000002')$q$,
  'an installer cannot file with a supplier it cannot see');
select public.t_expect_error($q$insert into public.warranty_claims (client_id, product, status) values ('c1000000-0000-0000-0000-000000000001', 'Deye', 'filed')$q$,
  'a filed supplier claim needs a supplier');
select public.t_expect_error($q$insert into public.warranty_claims (client_id, product) values ('c2000000-0000-0000-0000-000000000001', 'Deye')$q$,
  'staff cannot log a claim for another company''s client');

-- Photo of the failed unit, in the claim's folder.
insert into public.warranty_claim_files (claim_id, bucket, path, name)
  select id, 'install-photos', 'aaaaaaaa-0000-0000-0000-000000000000/c1000000-0000-0000-0000-000000000001/claims/' || id || '/f23.jpg', 'f23.jpg' from k1;
select public.t_expect_error($q$insert into public.warranty_claim_files (claim_id, bucket, path, name)
  select id, 'install-photos', 'aaaaaaaa-0000-0000-0000-000000000000/c1000000-0000-0000-0000-000000000001/service/x.jpg', 'x.jpg' from k1$q$, 'claim files must sit in the claim''s folder');
select public.t_expect_error($q$insert into public.warranty_claim_files (claim_id, side, bucket, path, name)
  select id, 'supplier', 'supplier-files', '5b000000-0000-0000-0000-000000000001/claims/' || id || '/fake.pdf', 'fake.pdf' from k1$q$, 'staff cannot add a file as the supplier');
select public.t_expect_error($q$insert into public.warranty_claim_events (claim_id, side, kind, status) select id, 'installer', 'status', 'approved' from k1$q$,
  'staff cannot write a status line by hand');
insert into public.warranty_claim_events (claim_id, side, kind, body) select id, 'installer', 'note', 'Unit swapped with our spare meanwhile' from k1;
select public.t_expect((select count(*) from public.warranty_claim_events where kind = 'note' and author = 'Crew A') = 1, 'staff add a note to the log, signed with their name');

-- ---------------------------------------------------------------- suppliers before filing
reset role;
insert into storage.objects (bucket_id, name) values
  ('install-photos', 'aaaaaaaa-0000-0000-0000-000000000000/c1000000-0000-0000-0000-000000000001/claims/' || (select id from k1) || '/f23.jpg'),
  ('install-photos', 'aaaaaaaa-0000-0000-0000-000000000000/c1000000-0000-0000-0000-000000000001/service/other.jpg');
set role authenticated;
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.supplier_claims()) = 0, 'a draft is not shared with the supplier');
select public.t_expect((select count(*) from storage.objects where bucket_id = 'install-photos') = 0, 'the supplier reads no photos of a draft');

-- ---------------------------------------------------------------- owner files the claim
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
update public.warranty_claims set status = 'filed', warranty_end_on = '2031-06-01', notes = 'Internal: we paid ₱500 freight' where id = (select id from k1);
select public.t_expect((select filed_on = (now() at time zone 'Asia/Manila')::date and follow_up_on = filed_on + 7 from public.warranty_claims where id = (select id from k1)),
  'filing stamps the date and sets a follow-up 7 days later');
select public.t_expect((select count(*) from public.warranty_claim_events where kind = 'status' and status = 'filed' and author = 'Owner A') = 1, 'filing is logged');

-- Another installer sees and changes nothing.
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.warranty_claims) = 0 and (select count(*) from public.warranty_claim_events) = 0
  and (select count(*) from public.warranty_claim_files) = 0, 'installer B sees none of A''s claims, logs or files');
update public.warranty_claims set status = 'closed';
select public.t_expect((select count(*) from public.supplier_claims()) = 0, 'an installer gets nothing from supplier_claims');

-- ---------------------------------------------------------------- supplier X answers
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.warranty_claims) = 0, 'the supplier cannot read the claims table directly');
create temp table sc as select * from public.supplier_claims();
select public.t_expect((select count(*) from sc) = 1 and (select claim_no from sc) = 'WC-0001' and (select company_name from sc) = 'A Solar'
  and (select status from sc) = 'filed', 'supplier X sees the filed claim, its number and the installer');
select public.t_expect(not exists (select 1 from sc where row_to_json(sc)::text ~ 'Secret client|Internal: we paid'), 'no client name and no internal notes reach the supplier');
select public.t_expect((select jsonb_array_length(files) from sc) = 1 and (select jsonb_array_length(events) from sc) = 3, 'the supplier sees the photo and the log');
select public.t_expect((select count(*) from storage.objects where bucket_id = 'install-photos') = 1, 'the supplier reads the claim photo and no other install photo');
select public.t_expect_error($q$select public.supplier_update_claim((select id from sc), 'closed')$q$, 'the supplier cannot close a claim');
select public.t_expect_error($q$select public.supplier_update_claim((select id from sc), 'rejected')$q$, 'a rejection needs a reason');
select public.t_expect_error($q$select public.supplier_update_claim((select id from sc), 'info_needed')$q$, 'asking for info needs the question');
select public.supplier_update_claim((select id from sc), 'approved', 'RMA-2026-118', null, null, 'Approved. Send the unit to our QC warehouse.');
select public.t_expect_error($q$select public.supplier_add_claim_file((select id from sc), '5b000000-0000-0000-0000-000000000002/claims/' || (select id from sc) || '/rma.pdf', 'rma.pdf')$q$,
  'a supplier file must be in its own folder');
select public.supplier_add_claim_file((select id from sc), '5b000000-0000-0000-0000-000000000001/claims/' || (select id from sc) || '/rma.pdf', 'rma.pdf', 'application/pdf', 1000, 'RMA form');
select public.supplier_update_claim((select id from sc), 'shipped', null, 'LBC 1234 5678', '2411000999', null);

-- Supplier Y sees nothing and cannot answer.
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000002', false);
select public.t_expect((select count(*) from public.supplier_claims()) = 0, 'supplier Y sees no claims of supplier X');
select public.t_expect((select count(*) from storage.objects where bucket_id = 'install-photos') = 0, 'supplier Y reads no claim photos');
select public.t_expect_error($q$select public.supplier_update_claim((select id from sc), 'rejected', null, null, null, 'no')$q$, 'supplier Y cannot answer X''s claim');

-- ---------------------------------------------------------------- installer sees the answer and closes
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000003', false);
create temp table c1 as select * from public.warranty_claims where id = (select id from k1);
select public.t_expect((select status = 'shipped' and case_ref = 'RMA-2026-118' and courier = 'LBC 1234 5678' and new_serials = '2411000999'
  and decided_on is not null and shipped_on is not null and supplier_updated_at is not null
  and follow_up_on = (now() at time zone 'Asia/Manila')::date + 1 from c1), 'the installer sees the supplier''s answer, dates and a follow-up for tomorrow');
select public.t_expect((select count(*) from public.warranty_claim_events where side = 'supplier' and kind = 'status') = 2
  and (select count(*) from public.warranty_claim_events where side = 'supplier' and kind = 'note' and author = 'Xavier') = 1, 'the supplier''s steps and note are in the log');
select public.t_expect((select count(*) from public.warranty_claim_files where side = 'supplier') = 1, 'the installer sees the supplier''s file');
update public.warranty_claims set status = 'received' where id = (select id from k1);
update public.warranty_claims set status = 'closed', outcome = 'replaced' where id = (select id from k1);
select public.t_expect((select received_on is not null and closed_on is not null and follow_up_on is null and outcome = 'replaced' from public.warranty_claims where id = (select id from k1)),
  'receiving and closing stamp their dates and stop follow-ups');
delete from public.warranty_claims where id = (select id from k1);
select public.t_expect((select count(*) from public.warranty_claims) = 1, 'crew cannot delete a claim');
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.supplier_update_claim((select id from sc), null, null, null, null, 'one more thing')$q$, 'the supplier cannot change a closed claim');

-- ---------------------------------------------------------------- a claim with the brand
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
create temp table k2 as
  with x as (insert into public.warranty_claims (client_id, part_type, product, qty, claim_to, contact, status)
             values ('c1000000-0000-0000-0000-000000000002', 'panel', 'JA Solar JAM66D45-630/LB', 2, 'brand', 'JA Solar PH service, service@example.ph', 'filed')
             returning id, seq, filed_on) select * from x;
select public.t_expect((select seq from k2) = 2 and (select filed_on from k2) is not null, 'a brand claim is numbered 2 and filed straight away');
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.supplier_claims() where claim_no = 'WC-0002') = 0, 'a brand claim is not shared with any supplier');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
delete from public.warranty_claims where id = (select id from k1);
select public.t_expect((select count(*) from public.warranty_claims) = 1 and (select count(*) from public.warranty_claim_events where claim_id = (select id from k1)) = 0,
  'the owner deletes a claim with its log');
reset role;
