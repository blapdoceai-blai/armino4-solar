-- Doc 08 proposal page (migration 48): company proposal defaults and service terms, the new events, and the
-- client's Save / Book site visit requests. Run via tests/run.sh.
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

insert into public.proposal_requests (proposal_id, company_id, kind, name, mobile, preferred_date, preferred_time) values
  ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'visit', 'Juan dela Cruz', '0917 123 4567', '2026-12-10', 'morning');
insert into public.proposal_requests (proposal_id, company_id, kind, email) values
  ('99999999-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'save', 'client@example.com');
insert into public.proposal_events (proposal_id, company_id, kind) values
  ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'opened'),
  ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'saved'),
  ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'book_visit');
select public.t_expect_error($q$insert into public.proposal_requests (proposal_id, company_id, kind, name) values ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'save', 'No contact')$q$,
  'a request needs a mobile number or an email');
select public.t_expect_error($q$insert into public.proposal_requests (proposal_id, company_id, kind, mobile) values ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'visit', '09171234567')$q$,
  'a site visit needs a date');
select public.t_expect_error($q$insert into public.proposal_requests (proposal_id, company_id, kind, mobile) values ('99999999-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-000000000000', 'save', '09171234567')$q$,
  'a request cannot be filed under another company');
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 from public.proposal_requests), 'owner A sees only company A''s requests');
update public.proposal_requests set status = 'done';
select public.t_expect((select status = 'done' and handled_by = 'a0000000-0000-0000-0000-000000000001' and handled_at is not null from public.proposal_requests), 'staff mark a request done, with who and when');
select public.t_expect_error($q$update public.proposal_requests set mobile = '0999 999 9999'$q$, 'staff cannot change what the client sent');
select public.t_expect_error($q$insert into public.proposal_requests (proposal_id, company_id, kind, mobile) values ('99999999-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'save', '09171234567')$q$,
  'staff cannot forge client requests');
select public.t_expect_error($q$delete from public.proposal_requests$q$, 'staff cannot delete client requests');
update public.companies set service_terms = '{"workmanship_yr": 2, "response_hr": 24, "monitoring": true}',
  proposal_defaults = '{"escalation": 0.05, "netMeteringWaitMonths": 6}' where id = 'aaaaaaaa-0000-0000-0000-000000000000';
select public.t_expect((select (service_terms->>'workmanship_yr')::int = 2 and (proposal_defaults->>'netMeteringWaitMonths')::int = 6 from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000'),
  'the owner sets service terms and proposal defaults');
select public.t_expect_error($q$update public.companies set service_terms = '[]' where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$, 'service terms must be an object');
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect((select count(*) = 0 from public.proposal_requests), 'crew see no client requests');
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 and bool_and(kind = 'save') from public.proposal_requests), 'owner B sees only company B''s request');
reset role;

set role anon;
select public.t_expect_error($q$select * from public.proposal_requests$q$, 'anon cannot read client requests');
reset role;
