-- Migration 63 (2026-12-04): Help & feedback box (Billy: "a suggestion, recommendation, comment box, if the new
-- user wants to know something in our app").
-- Anyone signed in (installer staff or supplier) sends a question, suggestion, problem or comment from any tab, with
-- the tab it was sent from and an optional screenshot. Only the ARMINO4 team (platform admins) reads every message
-- and answers it; the sender reads their own messages and the team's reply under "My messages".
-- Questions get an instant AI answer (Billy chose "AI answers first, team checks", 2026-12-04): the help-answer
-- function reads the app guide with the Claude API and saves the answer; the message stays 'new' so the team checks it.
-- Writes go through the functions below only (no direct insert/update/delete). Re-runnable.

create table if not exists public.feedback_messages (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  company_id      uuid references public.companies (id) on delete set null,
  supplier_id     uuid references public.suppliers (id) on delete set null,
  from_name       text,
  from_email      text,
  from_org        text,
  kind            text not null check (kind in ('question', 'suggestion', 'problem', 'comment')),
  message         text not null check (length(btrim(message)) between 1 and 2000),
  page            text check (page is null or length(page) <= 120),
  app_info        text check (app_info is null or length(app_info) <= 300),
  screenshot_path text check (screenshot_path is null or length(screenshot_path) <= 300),
  status          text not null default 'new' check (status in ('new', 'answered', 'done')),
  reply           text check (reply is null or length(reply) <= 4000),
  replied_at      timestamptz,
  replied_by      uuid references auth.users (id) on delete set null,
  replied_by_name text,
  reply_seen_at   timestamptz
);
-- Instant AI answer (questions only; one try per message).
alter table public.feedback_messages add column if not exists ai_tried_at timestamptz;
alter table public.feedback_messages add column if not exists ai_answer text check (ai_answer is null or length(ai_answer) <= 4000);
alter table public.feedback_messages add column if not exists ai_covered boolean;
alter table public.feedback_messages add column if not exists ai_model text;
alter table public.feedback_messages add column if not exists ai_input_tokens integer;
alter table public.feedback_messages add column if not exists ai_output_tokens integer;
alter table public.feedback_messages add column if not exists ai_error text;
create index if not exists feedback_messages_user_idx on public.feedback_messages (user_id, created_at desc);
create index if not exists feedback_messages_status_idx on public.feedback_messages (status, created_at desc);

alter table public.feedback_messages enable row level security;
drop policy if exists feedback_read on public.feedback_messages;
create policy feedback_read on public.feedback_messages for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());
revoke all on public.feedback_messages from anon, authenticated;
grant select on public.feedback_messages to authenticated;

-- ---------------------------------------------------------------- storage: feedback-files (private)
-- Screenshots sit under <user_id>/...; the sender and the ARMINO4 team read them.
insert into storage.buckets (id, name, public, file_size_limit)
values ('feedback-files', 'feedback-files', false, 5242880)   -- 5 MB (photos are shrunk before upload)
on conflict (id) do nothing;

drop policy if exists "feedback files read" on storage.objects;
create policy "feedback files read" on storage.objects for select to authenticated
  using (bucket_id = 'feedback-files'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_platform_admin()));
drop policy if exists "feedback files upload" on storage.objects;
create policy "feedback files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "feedback files delete" on storage.objects;
create policy "feedback files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'feedback-files' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------- send
-- (Migration 64 replaces send_feedback and help_ai_target with conversation-aware versions: after re-running this
-- file, re-run migration 64 too.)
drop function if exists public.send_feedback(text, text, text, text, text, uuid);
create or replace function public.send_feedback(p_kind text, p_message text, p_page text default null,
  p_app_info text default null, p_screenshot_path text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_supplier uuid;
  v_name text;
  v_org text;
  v_email text;
  v_msg text := btrim(coalesce(p_message, ''));
  v_shot text := nullif(btrim(coalesce(p_screenshot_path, '')), '');
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in first'; end if;
  if p_kind is null or p_kind not in ('question', 'suggestion', 'problem', 'comment') then
    raise exception 'Pick question, suggestion, problem or comment';
  end if;
  if length(v_msg) < 3 then raise exception 'Type your message first'; end if;
  if length(v_msg) > 2000 then raise exception 'Please keep the message under 2,000 characters'; end if;
  if v_shot is not null and split_part(v_shot, '/', 1) is distinct from v_uid::text then
    raise exception 'Upload the screenshot first';
  end if;
  if (select count(*) from feedback_messages f where f.user_id = v_uid and f.created_at > now() - interval '1 day') >= 20 then
    raise exception 'You sent 20 messages today. Please try again tomorrow.';
  end if;

  select p.company_id, p.full_name, coalesce(nullif(btrim(c.brand_name), ''), c.name)
    into v_company, v_name, v_org
    from profiles p left join companies c on c.id = p.company_id
   where p.user_id = v_uid;
  if v_company is null then
    select m.supplier_id, m.full_name, s.name || ' (supplier)'
      into v_supplier, v_name, v_org
      from supplier_members m join suppliers s on s.id = m.supplier_id
     where m.user_id = v_uid;
  end if;
  select u.email into v_email from auth.users u where u.id = v_uid;

  insert into feedback_messages (user_id, company_id, supplier_id, from_name, from_email, from_org, kind, message, page, app_info, screenshot_path)
  values (v_uid, v_company, v_supplier, left(v_name, 100), left(v_email, 200), left(v_org, 160), p_kind, v_msg,
          nullif(left(btrim(coalesce(p_page, '')), 120), ''), nullif(left(btrim(coalesce(p_app_info, '')), 300), ''), v_shot)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- answer (ARMINO4 team)
-- A reply marks the message answered (or done when asked) and shows as new to the sender until they read it.
-- Status alone ('new', 'done') can be changed without a reply.
create or replace function public.answer_feedback(p_id uuid, p_reply text default null, p_status text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_reply text := nullif(btrim(coalesce(p_reply, '')), '');
  v_name text;
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Only the ARMINO4 team answers messages'; end if;
  if p_status is not null and p_status not in ('new', 'answered', 'done') then raise exception 'Unknown status'; end if;
  if v_reply is not null and length(v_reply) > 4000 then raise exception 'Please keep the reply under 4,000 characters'; end if;
  if not exists (select 1 from feedback_messages where id = p_id) then raise exception 'Message not found'; end if;
  if v_reply is not null then
    select coalesce(nullif(btrim(p.full_name), ''), 'ARMINO4 team') into v_name from profiles p where p.user_id = auth.uid();
    update feedback_messages
       set reply = v_reply, replied_at = now(), replied_by = auth.uid(), replied_by_name = coalesce(v_name, 'ARMINO4 team'),
           reply_seen_at = null, status = coalesce(p_status, 'answered')
     where id = p_id;
  elsif p_status is not null then
    update feedback_messages set status = p_status where id = p_id;
  else
    raise exception 'Type a reply first';
  end if;
end $$;

-- ---------------------------------------------------------------- instant AI answer (help-answer function)
-- Called with the sender's JWT before asking the Claude API: only the sender's own question, once, within an hour
-- of sending, at most 10 a day per person and 300 a day in all. Returns what the model needs.
drop function if exists public.help_ai_target(uuid);
create or replace function public.help_ai_target(p_id uuid)
returns table (message text, page text, role text)
language plpgsql security definer set search_path = public as $$
declare
  v feedback_messages%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into v from feedback_messages f where f.id = p_id and f.user_id = auth.uid() for update;
  if not found then raise exception 'Message not found'; end if;
  if v.kind <> 'question' then raise exception 'Only questions get an instant answer'; end if;
  if v.ai_tried_at is not null then raise exception 'This question already had its instant answer'; end if;
  if v.created_at < now() - interval '1 hour' then raise exception 'Too late for an instant answer; the team will reply'; end if;
  if (select count(*) from feedback_messages f where f.user_id = auth.uid() and f.ai_tried_at > now() - interval '1 day') >= 10 then
    raise exception 'You used 10 instant answers today; the team will reply to this one';
  end if;
  if (select count(*) from feedback_messages f where f.ai_tried_at > now() - interval '1 day') >= 300 then
    raise exception 'Instant answers are busy today; the team will reply';
  end if;
  update feedback_messages set ai_tried_at = now() where id = p_id;
  return query
  select v.message, v.page,
         coalesce((select p.role::text from profiles p where p.user_id = auth.uid()),
                  case when public.my_supplier_id() is not null then 'supplier' end);
end $$;

-- Saved by the function with the service role only (so nobody can write an "AI answer" by hand).
create or replace function public.save_help_ai_answer(p_id uuid, p_answer text, p_covered boolean, p_model text,
  p_input_tokens integer, p_output_tokens integer, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update feedback_messages
     set ai_answer = nullif(left(btrim(coalesce(p_answer, '')), 4000), ''),
         ai_covered = p_covered, ai_model = left(p_model, 60),
         ai_input_tokens = p_input_tokens, ai_output_tokens = p_output_tokens, ai_error = left(p_error, 300)
   where id = p_id and ai_tried_at is not null and ai_answer is null;
end $$;

-- ---------------------------------------------------------------- read state and counts
create or replace function public.mark_feedback_replies_seen()
returns void language sql security definer set search_path = public as $$
  update feedback_messages set reply_seen_at = now()
   where user_id = auth.uid() and reply is not null and reply_seen_at is null
$$;

-- unread_replies: the team answered and the sender has not opened "My messages" since.
-- team_new: messages waiting for the team (platform admins only; 0 for everyone else).
create or replace function public.feedback_counts()
returns table (unread_replies integer, team_new integer)
language sql stable security definer set search_path = public as $$
  select (select count(*)::int from feedback_messages where user_id = auth.uid() and reply is not null and reply_seen_at is null),
         case when public.is_platform_admin() then (select count(*)::int from feedback_messages where status = 'new') else 0 end
$$;

revoke all on function public.send_feedback(text, text, text, text, text) from public, anon;
revoke all on function public.answer_feedback(uuid, text, text) from public, anon;
revoke all on function public.mark_feedback_replies_seen() from public, anon;
revoke all on function public.feedback_counts() from public, anon;
revoke all on function public.help_ai_target(uuid) from public, anon;
revoke all on function public.save_help_ai_answer(uuid, text, boolean, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.help_ai_target(uuid) to authenticated;
grant execute on function public.save_help_ai_answer(uuid, text, boolean, text, integer, integer, text) to service_role;
grant execute on function public.send_feedback(text, text, text, text, text) to authenticated;
grant execute on function public.answer_feedback(uuid, text, text) to authenticated;
grant execute on function public.mark_feedback_replies_seen() to authenticated;
grant execute on function public.feedback_counts() to authenticated;

-- Check after pasting: every column should be true.
select
  exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'feedback_messages') as feedback_table,
  exists (select 1 from storage.buckets where id = 'feedback-files') as screenshot_bucket,
  exists (select 1 from pg_proc where proname = 'send_feedback') as send_function,
  exists (select 1 from pg_proc where proname = 'answer_feedback') as answer_function,
  exists (select 1 from pg_proc where proname = 'save_help_ai_answer') as ai_answer_function;
