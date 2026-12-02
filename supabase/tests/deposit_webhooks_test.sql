-- Deposit webhooks (migration 40): apply_deposit_payment marks a signed proposal paid once, only for the
-- right company and mode, never for a short amount; nobody but the service role can call it. Run via tests/run.sh.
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

set role service_role;
insert into public.proposals (id, company_id, quote_id, client_id, token, content, content_sha256, deposit_pct, expires_on) values
  ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a',
   'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '{"version":1}', 'h', 0.3, '2026-12-14'),
  ('99999999-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'f0000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-00000000000b',
   'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', '{"version":1}', 'h', 0.5, '2026-12-14');
insert into public.company_payment_keys (company_id, paymongo_secret, key_hint, livemode, webhook_id, webhook_secret) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'sk_test_abcdefgh1234', '1234', false, 'hook_abc', 'whsk_abc'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'sk_live_abcdefgh9999', '9999', true, null, null);
select public.t_expect_error($q$update public.company_payment_keys set webhook_secret = 'oops' where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$, 'a malformed webhook secret is refused');

-- Not signed yet: nothing happens.
select public.t_expect((public.apply_deposit_payment('aaaaaaaa-0000-0000-0000-000000000000', '99999999-0000-0000-0000-00000000000a', 'cs_1', 'evt_0', 300000, 'gcash', false, now())->>'reason') = 'proposal is open', 'an unsigned proposal is not marked paid');

update public.proposals set status = 'accepted', accepted_option = 'Better', accepted_total_php = 1000000, deposit_php = 300000,
  signer_name = 'Juan dela Cruz', signed_at = now(), checkout_id = 'cs_2'
  where id = '99999999-0000-0000-0000-00000000000a';

select public.t_expect((public.apply_deposit_payment('bbbbbbbb-0000-0000-0000-000000000000', '99999999-0000-0000-0000-00000000000a', 'cs_2', 'evt_1', 300000, 'gcash', true, now())->>'reason') = 'unknown proposal', 'company B''s webhook cannot pay company A''s proposal');
select public.t_expect((public.apply_deposit_payment('aaaaaaaa-0000-0000-0000-000000000000', '99999999-0000-0000-0000-00000000000a', 'cs_2', 'evt_2', 300000, 'gcash', true, now())->>'applied')::boolean = false, 'a live payment on a test key is ignored');
select public.t_expect((public.apply_deposit_payment('aaaaaaaa-0000-0000-0000-000000000000', '99999999-0000-0000-0000-00000000000a', 'cs_2', 'evt_3', 100, 'gcash', false, now())->>'reason') = 'amount is less than the deposit', 'a short payment does not mark it paid');
select public.t_expect((select status = 'accepted' from public.proposals where id = '99999999-0000-0000-0000-00000000000a'), 'still waiting for the deposit');
select public.t_expect(exists (select 1 from public.proposal_events where kind = 'payment_mismatch' and detail->>'event_id' = 'evt_3'), 'the short payment is on record');

-- Paid on an earlier checkout than the latest one: found by the proposal id in the metadata.
select public.t_expect((public.apply_deposit_payment('aaaaaaaa-0000-0000-0000-000000000000', '99999999-0000-0000-0000-00000000000a', 'cs_1', 'evt_4', 300000, 'gcash', false, '2026-12-02 06:00+00')->>'applied')::boolean, 'the deposit is applied');
select public.t_expect((select status = 'paid' and paid_amount_php = 300000 and paid_method = 'gcash' and paid_at = '2026-12-02 06:00+00' and checkout_id = 'cs_1'
  from public.proposals where id = '99999999-0000-0000-0000-00000000000a'), 'proposal is paid with amount, method and time');
select public.t_expect((public.apply_deposit_payment('aaaaaaaa-0000-0000-0000-000000000000', '99999999-0000-0000-0000-00000000000a', 'cs_1', 'evt_4', 300000, 'gcash', false, now())->>'applied')::boolean = false, 'the same event twice changes nothing');
select public.t_expect((public.apply_deposit_payment('aaaaaaaa-0000-0000-0000-000000000000', null, 'cs_1', 'evt_5', 300000, 'gcash', false, now())->>'reason') = 'already paid', 'found by checkout id too; already paid');
select public.t_expect((select count(*) = 1 from public.proposal_events where kind = 'paid'), 'one paid event');
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect_error($q$select public.apply_deposit_payment('aaaaaaaa-0000-0000-0000-000000000000', '99999999-0000-0000-0000-00000000000a', 'cs_1', 'evt_9', 1, 'x', false, now())$q$, 'staff cannot call apply_deposit_payment');
select public.t_expect_error($q$select webhook_secret from public.company_payment_keys$q$, 'staff cannot read webhook secrets');
reset role;
set role anon;
select public.t_expect_error($q$select public.apply_deposit_payment('aaaaaaaa-0000-0000-0000-000000000000', '99999999-0000-0000-0000-00000000000a', 'cs_1', 'evt_9', 1, 'x', false, now())$q$, 'anon cannot call apply_deposit_payment');
reset role;
