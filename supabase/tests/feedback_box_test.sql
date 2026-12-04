-- Help & feedback box (migration 63): anyone signed in sends a message; only the sender and the ARMINO4 team read it;
-- only the team answers; replies show as unread until the sender opens "My messages".
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000063_feedback_box.sql
\ir ../migrations/20261204000063_feedback_box.sql
\ir ../migrations/20261204000064_ask_armino4_chat.sql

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
select public.t_expect(true, 'migration 63 applies twice without errors');

insert into public.companies (id, name, brand_name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A Corp', 'A Solar'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Installer B Corp', null);
update public.companies set max_users = null;
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.ph', now()),
  ('a0000000-0000-0000-0000-000000000004', 'crew@a.ph', now()),
  ('b0000000-0000-0000-0000-000000000001', 'owner@b.ph', now()),
  ('5a000000-0000-0000-0000-000000000001', 'sales@supplier-x.ph', now()),
  ('ad000000-0000-0000-0000-000000000001', 'team@armino4.ph', now());
insert into public.profiles (user_id, company_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'Owner A'),
  ('a0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'crew', 'Crew A'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner', 'Owner B'),
  ('ad000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'owner', 'Team Member');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');
insert into public.suppliers (id, company_id, name, listed, registered_at) values ('5b000000-0000-0000-0000-000000000001', null, 'X Solar Trading', true, now());
insert into public.supplier_members (user_id, supplier_id, full_name) values ('5a000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001', 'Joy X');
create temp table ids (who text, id uuid);
grant select, insert on ids to authenticated, service_role;

set role authenticated;
-- Owner A asks a question with a screenshot.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
insert into storage.objects (bucket_id, name) values ('feedback-files', 'a0000000-0000-0000-0000-000000000001/shot.jpg');
select public.t_expect_error($q$insert into storage.objects (bucket_id, name) values ('feedback-files', 'b0000000-0000-0000-0000-000000000001/shot.jpg')$q$, 'screenshot only in your own folder');
insert into ids select 'ownerA', public.send_feedback('question', '  How do I add a carport?  ', 'Sizing', 'w=390', 'a0000000-0000-0000-0000-000000000001/shot.jpg');
select public.t_expect((select message from public.feedback_messages where id = (select id from ids where who = 'ownerA')) = 'How do I add a carport?', 'message saved, trimmed');
select public.t_expect((select from_org = 'A Solar' and from_name = 'Owner A' and from_email = 'owner@a.ph' and page = 'Sizing' and status = 'new'
                          from public.feedback_messages where id = (select id from ids where who = 'ownerA')), 'company brand, name, email and tab filled in');
select public.t_expect_error($q$select public.send_feedback('question', 'hello there', null, null, 'b0000000-0000-0000-0000-000000000001/x.jpg')$q$, 'cannot attach someone else''s file');
select public.t_expect_error($q$select public.send_feedback('rant', 'hello there')$q$, 'kind checked');
select public.t_expect_error($q$select public.send_feedback('comment', '  ')$q$, 'empty message refused');
select public.t_expect_error($q$select public.send_feedback('comment', repeat('x', 2001))$q$, 'long message refused');
select public.t_expect_error($q$insert into public.feedback_messages (user_id, kind, message) values (auth.uid(), 'comment', 'direct')$q$, 'no direct insert');
select public.t_expect_error($q$select public.answer_feedback((select id from ids where who = 'ownerA'), 'self answer')$q$, 'installers cannot answer');

-- Instant AI answer: only the sender's own question, once; only the service role saves it.
select public.t_expect((select page from public.help_ai_target((select id from ids where who = 'ownerA'))) = 'Sizing', 'AI target returns the question');
select public.t_expect_error($q$select * from public.help_ai_target((select id from ids where who = 'ownerA'))$q$, 'one AI try per question');
select public.t_expect_error($q$select public.save_help_ai_answer((select id from ids where who = 'ownerA'), 'fake', true, 'm', 1, 1)$q$, 'users cannot write an AI answer');
reset role;
set role service_role;
select public.save_help_ai_answer((select id from ids where who = 'ownerA'), ' Use Project & assumptions. ', true, 'claude-opus-5-5', 3000, 80);
reset role;
set role authenticated;
select public.t_expect((select ai_answer = 'Use Project & assumptions.' and status = 'new' from public.feedback_messages where id = (select id from ids where who = 'ownerA')), 'AI answer saved, still new for the team');
insert into ids select 'ownerComment', public.send_feedback('comment', 'Nice app', 'Clients');
select public.t_expect_error($q$select * from public.help_ai_target((select id from ids where who = 'ownerComment'))$q$, 'no AI answer for comments');

-- Crew can ask too.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
insert into ids select 'crew', public.send_feedback('problem', 'Photo upload is slow', 'Installation');
select public.t_expect((select count(*) from public.feedback_messages) = 1, 'crew see only their own message, not the owner''s');
select public.t_expect_error($q$select * from public.help_ai_target((select id from ids where who = 'ownerA'))$q$, 'no AI answer for someone else''s question');

-- A supplier sends a suggestion.
select set_config('request.jwt.claim.sub', '5a000000-0000-0000-0000-000000000001', false);
insert into ids select 'supplier', public.send_feedback('suggestion', 'Let me upload Excel files', 'Supplier · Price list');
select public.t_expect((select from_org = 'X Solar Trading (supplier)' and from_name = 'Joy X' and supplier_id is not null and company_id is null
                          from public.feedback_messages where id = (select id from ids where who = 'supplier')), 'supplier name filled in');

-- Another company sees nothing of A's.
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.feedback_messages) = 0, 'another company sees no messages');
select public.t_expect((select count(*) from storage.objects where bucket_id = 'feedback-files') = 0, 'and no screenshots');
select public.t_expect((select team_new from public.feedback_counts()) = 0, 'no team count for non-team users');

-- The ARMINO4 team sees and answers.
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', false);
select public.t_expect((select count(*) from public.feedback_messages) = 4, 'the team sees every message');
select public.t_expect((select count(*) from storage.objects where bucket_id = 'feedback-files') = 1, 'the team sees the screenshot');
select public.t_expect((select team_new from public.feedback_counts()) = 4, 'four new for the team');
select public.answer_feedback((select id from ids where who = 'ownerA'), 'Add it on Project & assumptions as a surface.');
select public.t_expect((select status = 'answered' and replied_by_name = 'Team Member' and reply_seen_at is null
                          from public.feedback_messages where id = (select id from ids where who = 'ownerA')), 'reply saved, answered');
select public.answer_feedback((select id from ids where who = 'supplier'), null, 'done');
select public.t_expect((select status from public.feedback_messages where id = (select id from ids where who = 'supplier')) = 'done', 'status only');
select public.t_expect_error($q$select public.answer_feedback((select id from ids where who = 'crew'), null, null)$q$, 'nothing to save');
select public.t_expect_error($q$select public.answer_feedback((select id from ids where who = 'crew'), null, 'closed')$q$, 'status checked');
select public.t_expect((select team_new from public.feedback_counts()) = 2, 'two still new for the team');

-- Owner A sees the reply as unread, then reads it.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
select public.t_expect((select unread_replies from public.feedback_counts()) = 1, 'one unread reply');
select public.t_expect((select reply from public.feedback_messages where id = (select id from ids where who = 'ownerA')) like 'Add it on Project%', 'the sender reads the reply');
select public.mark_feedback_replies_seen();
select public.t_expect((select unread_replies from public.feedback_counts()) = 0, 'read after opening My messages');
select public.t_expect_error($q$update public.feedback_messages set status = 'done'$q$, 'no direct update');

reset role;
set role anon;
select public.t_expect_error($q$select public.send_feedback('question', 'anyone there?')$q$, 'signed-out visitors cannot send');
reset role;
