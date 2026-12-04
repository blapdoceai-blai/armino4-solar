-- Migration 64 (2026-12-04): "Ask ARMINO4" chat (Billy: "can we add ask armino4", go ahead 1:38 PM PH).
-- Questions become a back-and-forth: a follow-up question carries the id of the first question of its conversation
-- (thread_id), and the instant answer reads the earlier questions and answers of that conversation. Not design-aware:
-- it never reads clients or designs. Suggestions, problems and comments still go to the team as before.
-- Same caps as migration 63 (10 instant answers a day per person, 300 in all). Re-runnable; needs migration 63.

alter table public.feedback_messages add column if not exists thread_id uuid references public.feedback_messages (id) on delete cascade;
create index if not exists feedback_messages_thread_idx on public.feedback_messages (thread_id, created_at);

-- send_feedback gains p_thread (the first question of the conversation). Older callers keep working (default null).
drop function if exists public.send_feedback(text, text, text, text, text);
create or replace function public.send_feedback(p_kind text, p_message text, p_page text default null,
  p_app_info text default null, p_screenshot_path text default null, p_thread uuid default null)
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
  if p_thread is not null and (p_kind <> 'question' or not exists (
       select 1 from feedback_messages f where f.id = p_thread and f.user_id = v_uid and f.kind = 'question' and f.thread_id is null)) then
    raise exception 'Start a new question';
  end if;
  if (select count(*) from feedback_messages f where f.user_id = v_uid and f.created_at > now() - interval '1 day') >= 40 then
    raise exception 'You sent 40 messages today. Please try again tomorrow.';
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

  insert into feedback_messages (user_id, company_id, supplier_id, from_name, from_email, from_org, kind, message, page, app_info, screenshot_path, thread_id)
  values (v_uid, v_company, v_supplier, left(v_name, 100), left(v_email, 200), left(v_org, 160), p_kind, v_msg,
          nullif(left(btrim(coalesce(p_page, '')), 120), ''), nullif(left(btrim(coalesce(p_app_info, '')), 300), ''), v_shot, p_thread)
  returning id into v_id;
  return v_id;
end $$;

-- help_ai_target also returns the conversation so far (up to the last 6 questions with their answers, oldest first).
drop function if exists public.help_ai_target(uuid);
create or replace function public.help_ai_target(p_id uuid)
returns table (message text, page text, role text, history jsonb)
language plpgsql security definer set search_path = public as $$
declare
  v feedback_messages%rowtype;
  v_hist jsonb;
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

  select coalesce(jsonb_agg(jsonb_build_object('q', h.message, 'a', coalesce(h.reply, h.ai_answer)) order by h.created_at), '[]'::jsonb)
    into v_hist
    from (select f.message, f.reply, f.ai_answer, f.created_at
            from feedback_messages f
           where f.user_id = auth.uid() and f.id <> p_id and v.thread_id is not null
             and (f.id = v.thread_id or f.thread_id = v.thread_id) and f.created_at <= v.created_at
           order by f.created_at desc limit 6) h;

  return query
  select v.message, v.page,
         coalesce((select p.role::text from profiles p where p.user_id = auth.uid()),
                  case when public.my_supplier_id() is not null then 'supplier' end),
         v_hist;
end $$;

revoke all on function public.send_feedback(text, text, text, text, text, uuid) from public, anon;
revoke all on function public.help_ai_target(uuid) from public, anon;
grant execute on function public.send_feedback(text, text, text, text, text, uuid) to authenticated;
grant execute on function public.help_ai_target(uuid) to authenticated;

-- Check after pasting: every column should be true.
select
  exists (select 1 from information_schema.columns where table_name = 'feedback_messages' and column_name = 'thread_id') as thread_column,
  exists (select 1 from pg_proc where proname = 'send_feedback' and pronargs = 6) as send_with_thread,
  exists (select 1 from pg_proc p where proname = 'help_ai_target' and pg_get_function_result(p.oid) like '%history jsonb%') as answer_reads_conversation;
