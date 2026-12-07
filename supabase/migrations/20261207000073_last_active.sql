-- 7 Dec 2026: Installers tab shows "Last active" instead of "Last sign-in".
--
-- Supabase keeps people signed in, so auth.users.last_sign_in_at can be weeks old for someone who uses the
-- app every day. The app now calls touch_last_seen() when it opens and when it comes back to the screen;
-- it stamps profiles.last_seen_at at most once every 10 minutes per user. list_installers returns
-- last_active = latest of that, the last sign-in and the newest quote. Safe to run twice.

alter table public.profiles add column if not exists last_seen_at timestamptz;
comment on column public.profiles.last_seen_at is 'When this user last opened or came back to the app (touch_last_seen, at most every 10 minutes)';

create or replace function public.touch_last_seen()
returns void
language sql volatile security definer set search_path = public as $$
  update profiles set last_seen_at = now()
  where user_id = auth.uid() and (last_seen_at is null or last_seen_at < now() - interval '10 minutes');
$$;
revoke all on function public.touch_last_seen() from public, anon;
grant execute on function public.touch_last_seen() to authenticated;

-- The result columns change (last_sign_in -> last_active), so the old function has to go first.
drop function if exists public.list_installers(boolean);
create or replace function public.list_installers(p_include_test boolean default false)
returns table (company_id uuid, company_name text, region text, created_at timestamptz, is_test boolean, owner_email text,
               plan text, plan_until timestamptz, trial_until timestamptz, trial_quotes_left integer, quote_credits integer,
               users integer, max_users integer, last_active timestamptz, clients integer,
               quotes_this_month integer, quotes_total integer, paid_quotes_this_month integer,
               payments integer, paid_php numeric, last_paid_at timestamptz, payments_waiting integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  v_trial integer := (select trial_quotes from billing_config where id);
begin
  if not public.is_platform_admin() then raise exception 'ARMINO4 team only' using errcode = '42501'; end if;
  return query
    select c.id, c.name, c.region, c.created_at, c.is_test,
           (select u.email::text from profiles p join auth.users u on u.id = p.user_id
             where p.company_id = c.id and p.role = 'owner' order by p.created_at limit 1),
           coalesce(b.plan, 'trial'), b.plan_until, b.trial_until,
           greatest(coalesce(v_trial, 0) - coalesce(b.trial_used, 0), 0),
           coalesce(b.quote_credits, 0),
           (select count(*)::int from profiles p where p.company_id = c.id and p.role <> 'client'),
           c.max_users,
           -- Last active: latest of app use (touch_last_seen), sign-in and the newest quote.
           (select greatest(max(p.last_seen_at), max(u.last_sign_in_at),
                            (select max(q.created_at) from quotes q where q.company_id = c.id))
              from profiles p join auth.users u on u.id = p.user_id
             where p.company_id = c.id and p.role <> 'client'),
           (select count(*)::int from clients cl where cl.company_id = c.id and not cl.is_test),
           (select count(*)::int from quotes q join designs d on d.id = q.design_id join clients cl on cl.id = d.client_id
             where q.company_id = c.id and not cl.is_test and q.created_at >= v_month),
           (select count(*)::int from quotes q join designs d on d.id = q.design_id join clients cl on cl.id = d.client_id
             where q.company_id = c.id and not cl.is_test),
           (select count(*)::int from quote_usage qu where qu.company_id = c.id and qu.created_at >= v_month),
           (select count(*)::int from billing_payments bp where bp.company_id = c.id and bp.status = 'paid'),
           (select coalesce(sum(bp.amount_php), 0) from billing_payments bp where bp.company_id = c.id and bp.status = 'paid'),
           (select max(bp.paid_at) from billing_payments bp where bp.company_id = c.id and bp.status = 'paid'),
           (select count(*)::int from billing_payments bp where bp.company_id = c.id and bp.status = 'pending' and bp.provider = 'manual')
    from companies c
    left join company_billing b on b.company_id = c.id
    where p_include_test or not c.is_test
    order by c.created_at desc
    limit 1000;
end $$;

revoke all on function public.list_installers(boolean) from public, anon;
grant execute on function public.list_installers(boolean) to authenticated;

-- Check: all three should be true.
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'last_seen_at') as has_last_seen,
  exists (select 1 from pg_proc where proname = 'touch_last_seen') as has_touch,
  exists (select 1 from information_schema.parameters where specific_schema = 'public' and parameter_name = 'last_active') as list_has_last_active;
