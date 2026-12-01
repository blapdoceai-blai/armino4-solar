-- Online proposals (migration 26): staff read their own company's proposals; nobody but the service
-- role writes them or reads PayMongo keys; signed content cannot change. Run via tests/run.sh.
\set ON_ERROR_STOP 1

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

insert into public.companies (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B');
insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000004'), ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');
insert into public.clients (id, company_id, name) values
  ('c0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client A'),
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'Client B');
insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000a', 'Better', '{}'),
  ('d0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'Better', '{}');
insert into public.quotes (id, company_id, design_id, status, total_php) values
  ('f0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000000a', 'sent', 1000000),
  ('f0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000000b', 'sent', 900000);

-- The Edge Function writes as the service role.
set role service_role;
insert into public.proposals (id, company_id, quote_id, client_id, token, content, content_sha256, deposit_pct, expires_on) values
  ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a',
   'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '{"version":1}', 'h', 0.3, '2026-12-14'),
  ('99999999-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-00000000000b',
   'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', '{"version":1}', 'h', 0.5, '2026-12-14');
insert into public.company_payment_keys (company_id, paymongo_secret, key_hint, livemode) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'sk_test_abcdefgh1234', '1234', false);
insert into public.proposal_events (proposal_id, company_id, kind) values ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'created');
select public.t_expect_error($q$insert into public.proposals (company_id, quote_id, client_id, token, content, content_sha256, deposit_pct, expires_on)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-00000000000a', 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC', '{}', 'h', 0.3, '2026-12-14')$q$,
  'a proposal cannot point at another company''s quote');
select public.t_expect_error($q$insert into public.proposals (company_id, quote_id, client_id, token, content, content_sha256, deposit_pct, expires_on)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a', 'short', '{}', 'h', 0.3, '2026-12-14')$q$,
  'a short (guessable) token is refused');
select public.t_expect_error($q$update public.proposals set content = '{"version":2}' where id = '99999999-0000-0000-0000-00000000000a'$q$,
  'the frozen content cannot change');
select public.t_expect_error($q$update public.proposals set status = 'accepted' where id = '99999999-0000-0000-0000-00000000000a'$q$,
  'accepted needs an option, a name and a signing time');
update public.proposals set status = 'accepted', accepted_option = 'Better', accepted_total_php = 1000000, deposit_php = 300000,
  signer_name = 'Juan dela Cruz', signed_at = now(), signature_path = 'aaaaaaaa-0000-0000-0000-000000000000/99999999-0000-0000-0000-00000000000a.png'
  where id = '99999999-0000-0000-0000-00000000000a';
select public.t_expect_error($q$update public.proposals set accepted_total_php = 1 where id = '99999999-0000-0000-0000-00000000000a'$q$,
  'a signed proposal''s price cannot change');
select public.t_expect_error($q$update public.proposals set status = 'paid' where id = '99999999-0000-0000-0000-00000000000a'$q$,
  'paid needs a payment time');
update public.proposals set status = 'paid', paid_at = now(), paid_amount_php = 300000, paid_method = 'gcash' where id = '99999999-0000-0000-0000-00000000000a';
select public.t_expect((select status = 'paid' from public.proposals where id = '99999999-0000-0000-0000-00000000000a'), 'the service role records the deposit');
reset role;

-- Staff of company A.
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 from public.proposals), 'owner A sees only company A''s proposal');
select public.t_expect((select count(*) = 1 from public.proposal_events), 'owner A sees company A''s proposal events');
select public.t_expect_error($q$select * from public.company_payment_keys$q$, 'staff cannot read PayMongo secret keys');
select public.t_expect_error($q$update public.proposals set status = 'withdrawn'$q$, 'staff cannot write proposals directly');
select public.t_expect_error($q$insert into public.proposal_events (proposal_id, company_id, kind) values ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'paid')$q$,
  'staff cannot forge proposal events');
update public.companies set deposit_pct = 0.5, payment_instructions = 'BDO 0000-0000-00' where id = 'aaaaaaaa-0000-0000-0000-000000000000';
select public.t_expect((select deposit_pct = 0.5 from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'the owner sets the default deposit and bank details');
select public.t_expect_error($q$update public.companies set deposit_pct = 1.5 where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$, 'a deposit over 100% is refused');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 and bool_and(company_id = 'bbbbbbbb-0000-0000-0000-000000000000') from public.proposals), 'owner B sees only company B''s proposal');
reset role;

-- Anonymous visitors (the public link) get nothing from the tables: only the Edge Function reads them.
set role anon;
select public.t_expect_error($q$select * from public.proposals$q$, 'anon cannot list proposals');
select public.t_expect_error($q$select * from public.company_payment_keys$q$, 'anon cannot read PayMongo keys');
reset role;

select public.t_expect(exists (select 1 from storage.buckets where id = 'proposal-signatures' and public = false), 'signatures bucket is private');
