-- Permit tracker (migration 27): staff of a company see and edit only their own clients' permit
-- steps and files; files must sit in <company>/<client>/; an attached quote must be the client's own.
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
insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000004'), ('a0000000-0000-0000-0000-000000000009'), ('b0000000-0000-0000-0000-000000000001');
insert into public.profiles (user_id, company_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew'),
  ('a0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'client'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner');
insert into public.clients (id, company_id, name, portal_user_id) values
  ('c0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client A', 'a0000000-0000-0000-0000-000000000009'),
  ('c0000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-0000-0000-0000-000000000000', 'Client A2', null),
  ('c0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'Client B', null);
insert into public.designs (id, company_id, client_id, option_label, assumptions) values
  ('d0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000a', 'Better', '{}'),
  ('d0000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000a2', 'Better', '{}'),
  ('d0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'Better', '{}');
insert into public.quotes (id, company_id, design_id, status, total_php, pdf_path) values
  ('f0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000000a', 'sent', 1000000, 'aaaaaaaa-0000-0000-0000-000000000000/q-a.pdf'),
  ('f0000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-0000000000a2', 'sent', 800000, 'aaaaaaaa-0000-0000-0000-000000000000/q-a2.pdf'),
  ('f0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000000b', 'sent', 900000, 'bbbbbbbb-0000-0000-0000-000000000000/q-b.pdf');
insert into public.permit_steps (company_id, client_id, code, status) values
  ('bbbbbbbb-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000000b', 'lgu_electrical', 'submitted');

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
insert into public.permit_steps (client_id, code, status, submitted_on, checked)
  values ('c0000000-0000-0000-0000-00000000000a', 'lgu_electrical', 'submitted', '2026-12-01', '{permit_form}');
select public.t_expect((select company_id = 'aaaaaaaa-0000-0000-0000-000000000000' from public.permit_steps where code = 'lgu_electrical'), 'owner A records a step; company comes from the profile');
select public.t_expect((select count(*) = 1 from public.permit_steps), 'owner A sees only company A''s steps');
select public.t_expect_error($q$insert into public.permit_steps (client_id, code) values ('c0000000-0000-0000-0000-00000000000a', 'lgu_electrical')$q$, 'one row per client and step');
select public.t_expect_error($q$update public.permit_steps set approved_on = '2026-11-30' where code = 'lgu_electrical'$q$, 'approval cannot come before submission');
select public.t_expect_error($q$insert into public.permit_steps (client_id, code) values ('c0000000-0000-0000-0000-00000000000b', 'cfei')$q$, 'cannot add a step to another company''s client');
update public.permit_steps set status = 'approved', approved_on = '2026-12-03', reference_no = 'EP-2026-0001' where code = 'lgu_electrical';

insert into public.permit_documents (client_id, step_code, req_code, name, bucket, path, mime)
  values ('c0000000-0000-0000-0000-00000000000a', 'lgu_electrical', 'permit_form', 'form.pdf', 'permit-docs',
          'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/x-form.pdf', 'application/pdf');
select public.t_expect_error($q$insert into public.permit_documents (client_id, step_code, name, bucket, path)
  values ('c0000000-0000-0000-0000-00000000000a', 'lgu_electrical', 'b.pdf', 'permit-docs', 'bbbbbbbb-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000b/b.pdf')$q$,
  'a file row cannot point into another company''s folder');
select public.t_expect_error($q$insert into public.permit_documents (client_id, step_code, name, bucket, path)
  values ('c0000000-0000-0000-0000-00000000000a', 'lgu_electrical', 'a2.pdf', 'permit-docs', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-0000000000a2/a2.pdf')$q$,
  'a file row cannot point into another client''s folder');
insert into public.permit_documents (client_id, step_code, kind, name, bucket, path, quote_id)
  values ('c0000000-0000-0000-0000-00000000000a', 'lgu_electrical', 'quote', 'Q.pdf', 'quote-pdfs', 'aaaaaaaa-0000-0000-0000-000000000000/q-a.pdf', 'f0000000-0000-0000-0000-00000000000a');
select public.t_expect_error($q$insert into public.permit_documents (client_id, step_code, kind, name, bucket, path, quote_id)
  values ('c0000000-0000-0000-0000-00000000000a', 'lgu_electrical', 'quote', 'Q.pdf', 'quote-pdfs', 'aaaaaaaa-0000-0000-0000-000000000000/q-a2.pdf', 'f0000000-0000-0000-0000-0000000000a2')$q$,
  'cannot attach another client''s quote');
select public.t_expect_error($q$insert into public.permit_documents (client_id, step_code, kind, name, bucket, path, quote_id)
  values ('c0000000-0000-0000-0000-00000000000a', 'lgu_electrical', 'quote', 'Q.pdf', 'quote-pdfs', 'bbbbbbbb-0000-0000-0000-000000000000/q-b.pdf', 'f0000000-0000-0000-0000-00000000000b')$q$,
  'cannot attach another company''s quote');
select public.t_expect((select count(*) = 2 from public.permit_documents), 'owner A sees the two filed documents');

insert into storage.objects (bucket_id, name) values ('permit-docs', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/x-form.pdf');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('permit-docs', 'bbbbbbbb-0000-0000-0000-000000000000/c/x.pdf')$q$,
  'cannot upload into another company''s permit folder');

-- Crew read but cannot edit.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
select public.t_expect((select count(*) = 1 from public.permit_steps), 'crew see the steps');
update public.permit_steps set notes = 'crew edit' where code = 'lgu_electrical';
select public.t_expect((select notes is null from public.permit_steps where code = 'lgu_electrical'), 'crew cannot edit a step');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('permit-docs', 'aaaaaaaa-0000-0000-0000-000000000000/c0000000-0000-0000-0000-00000000000a/c.pdf')$q$,
  'crew cannot upload permit files');

-- Client portal users see nothing here.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', false);
select public.t_expect((select count(*) = 0 from public.permit_steps), 'portal client sees no permit steps');
select public.t_expect((select count(*) = 0 from public.permit_documents), 'portal client sees no permit files');
select public.t_expect((select count(*) = 0 from storage.objects where bucket_id = 'permit-docs'), 'portal client cannot read permit files');

-- Company B sees only its own.
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) = 1 from public.permit_steps where client_id = 'c0000000-0000-0000-0000-00000000000b'), 'owner B sees only B''s step');
select public.t_expect((select count(*) = 0 from public.permit_documents), 'owner B sees none of A''s files');
select public.t_expect((select count(*) = 0 from storage.objects where bucket_id = 'permit-docs'), 'owner B cannot read A''s permit files');
reset role;
