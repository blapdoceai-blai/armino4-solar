-- Ask ARMINO4 chat (migration 64): follow-up questions join the first question's conversation, and the instant
-- answer reads the earlier questions and answers of that conversation only.
\set ON_ERROR_STOP 1

\ir ../migrations/20261204000064_ask_armino4_chat.sql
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
select public.t_expect(true, 'migration 64 applies twice without errors');

insert into public.companies (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Installer A Corp');
update public.companies set max_users = null;
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.ph', now()),
  ('a0000000-0000-0000-0000-000000000002', 'sales@a.ph', now());
insert into public.profiles (user_id, company_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner', 'Owner A'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'sales', 'Sales A');
create temp table ids (who text, id uuid);
grant select, insert on ids to authenticated, service_role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', false);
insert into ids select 'q1', public.send_feedback('question', 'How do I send a quote?', 'Quote');
select public.t_expect((select jsonb_array_length(history) from public.help_ai_target((select id from ids where who = 'q1'))) = 0, 'first question has no history');
reset role; set role service_role;
select public.save_help_ai_answer((select id from ids where who = 'q1'), 'Open the Quote tab.', true, 'm', 1, 1);
reset role; set role authenticated;
insert into ids select 'q2', public.send_feedback('question', 'And the proposal link?', 'Quote', null, null, (select id from ids where who = 'q1'));
select public.t_expect((select thread_id from public.feedback_messages where id = (select id from ids where who = 'q2')) = (select id from ids where who = 'q1'), 'follow-up joins the conversation');
select public.t_expect((select history->0->>'q' = 'How do I send a quote?' and history->0->>'a' = 'Open the Quote tab.' and jsonb_array_length(history) = 1
                          from public.help_ai_target((select id from ids where who = 'q2'))), 'follow-up reads the earlier question and answer');
insert into ids select 'other', public.send_feedback('question', 'Unrelated question here', 'Sizing');
select public.t_expect((select jsonb_array_length(history) from public.help_ai_target((select id from ids where who = 'other'))) = 0, 'a new conversation does not read the old one');
select public.t_expect_error($q$select public.send_feedback('suggestion', 'follow up idea', null, null, null, (select id from ids where who = 'q1'))$q$, 'only questions join a conversation');
select public.t_expect_error($q$select public.send_feedback('question', 'reply to a reply', null, null, null, (select id from ids where who = 'q2'))$q$, 'conversation id is the first question');
select public.t_expect(public.send_feedback('comment', 'Old callers still work', 'Clients', null, null) is not null, 'five-argument call still works');

select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.t_expect_error($q$select public.send_feedback('question', 'joining someone else', null, null, null, (select id from ids where who = 'q1'))$q$, 'cannot join someone else''s conversation');
reset role;
