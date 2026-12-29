-- Come-back email (migration 95): who is claimed, never twice, opt-out, and what the public can reach.
\set ON_ERROR_STOP 1
\ir ../migrations/20261227000095_comeback_email.sql
\ir ../migrations/20261228000096_comeback_email_wait.sql
create or replace function public.t_expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
insert into public.companies (id, name, is_test) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Left', false), ('bbbbbbbb-0000-0000-0000-000000000000', 'Trial run', true);
insert into auth.users (id, email, email_confirmed_at, created_at, last_sign_in_at) values
  ('a0000000-0000-0000-0000-000000000001', 'left.newest@gmail.com', now(), now() - interval '3 days', now() - interval '3 days'),
  ('a0000000-0000-0000-0000-000000000002', 'nocompany@yahoo.com', now(), now() - interval '4 days', now() - interval '4 days'),
  ('a0000000-0000-0000-0000-000000000003', 'cameback@gmail.com', now(), now() - interval '4 days', now() - interval '1 hour'),
  ('a0000000-0000-0000-0000-000000000004', 'teammember@gmail.com', now(), now() - interval '4 days', now() - interval '4 days'),
  ('a0000000-0000-0000-0000-000000000005', 'x_y@gmail.com', now(), now() - interval '4 days', now() - interval '4 days'),
  ('a0000000-0000-0000-0000-000000000006', 'someone@example.com', now(), now() - interval '4 days', now() - interval '4 days'),
  ('a0000000-0000-0000-0000-000000000007', 'testcompany@gmail.com', now(), now() - interval '4 days', now() - interval '4 days'),
  ('a0000000-0000-0000-0000-000000000008', 'before.cutoff@gmail.com', now(), now() - interval '9 days', now() - interval '9 days'),
  ('a0000000-0000-0000-0000-000000000009', 'just.signedup@gmail.com', now(), now() - interval '5 hours', now() - interval '5 hours');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000007', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');
insert into public.platform_admins (user_id) values ('a0000000-0000-0000-0000-000000000004');

create temp table first_run as select * from public.claim_comeback_emails('c1', now() - interval '6 days', 1);
select public.t_expect((select array_agg(email) = array['left.newest@gmail.com'] from first_run), 'newest sign-up goes first, limit respected');
create temp table second_run as select * from public.claim_comeback_emails('c1', now() - interval '6 days', 50);
select public.t_expect((select array_agg(email) = array['nocompany@yahoo.com'] from second_run), 'only people who left; not came back, team, test, impossible, before the cut-off or signed up today');
select public.t_expect((select count(*) = 0 from public.claim_comeback_emails('c1', now() - interval '6 days', 50)), 'nobody is claimed twice');

set role anon;
select public.t_expect(public.email_unsubscribe((select gen_random_uuid())) = false, 'unknown link: nothing happens');
reset role;
select public.t_expect(public.email_unsubscribe((select send_id from first_run)), 'unsubscribe with the link');
select public.t_expect(public.email_unsubscribe((select send_id from first_run)), 'unsubscribe twice is fine');
select public.t_expect((select array_agg(email) = array['nocompany@yahoo.com'] from public.claim_comeback_emails('c2', now() - interval '6 days', 50)), 'opt-out is left out of the next email');
select public.t_expect(not has_table_privilege('anon', 'public.email_sends', 'select') and not has_table_privilege('authenticated', 'public.email_sends', 'select')
  and not has_table_privilege('authenticated', 'public.email_opt_outs', 'select'), 'tables are private');
select public.t_expect(not has_function_privilege('authenticated', 'public.claim_comeback_emails(text,timestamptz,integer)', 'execute'), 'signed-in users cannot read the list');
