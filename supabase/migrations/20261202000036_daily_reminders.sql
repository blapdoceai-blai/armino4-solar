-- 2 Dec 2026: daily reminders for installers.
--
-- Every morning (7 AM Manila unless the owner picks another hour) each installer company gets one
-- email listing what needs a follow-up today:
--   * maintenance due within 14 days or overdue (After-sales plan, from the commissioning date),
--   * quotes about to expire (3 days) or expired in the last 7 days, not yet signed or approved,
--   * permits running late (submitted, past the legal working-day deadline from the Permits tab),
--   * service tickets still open: urgent ones, and any open 7 days or more.
-- Nothing due = no email. Test clients (clients.is_test) are left out.
--
-- The list is built here, in reminder_digest(), so the email, the optional webhook (n8n → Messenger,
-- Viber …) and the preview on the Company tab show the same thing. The `daily-reminders` Edge
-- Function sends it; pg_cron calls that function every hour and it sends to the companies whose
-- hour has come and that have not had today's email yet (reminder_log, one per company per day).
--
-- Defaults copied from the web app (kept in step by apps/web/test/reminders.test.ts):
--   maintenance intervals = apps/web/src/aftersales.ts TASKS (the installer's own interval wins),
--   permit deadlines      = apps/web/src/permits.ts PERMIT_STEPS[].deadline.workingDays.
--
-- RE-RUNNABLE: paste it again after a partial run and it finishes cleanly.

-- ---------------------------------------------------------------- settings (one row per company; no row = defaults)
create table if not exists public.reminder_settings (
  company_id        uuid primary key default public.current_company_id() references public.companies (id) on delete cascade,
  enabled           boolean not null default true,
  send_hour         integer not null default 7 check (send_hour between 5 and 21),        -- Manila time
  roles             public.user_role[] not null default '{owner}',                          -- team members who get it
  extra_emails      text[] not null default '{}',
  maintenance_days  integer not null default 14 check (maintenance_days between 0 and 60),  -- "due soon" window
  quote_days        integer not null default 3 check (quote_days between 0 and 30),         -- "expires soon" window
  include_maintenance boolean not null default true,
  include_quotes    boolean not null default true,
  include_permits   boolean not null default true,
  include_tickets   boolean not null default true,
  send_when_empty   boolean not null default false,
  webhook_url       text check (webhook_url is null or (webhook_url ~ '^https://[^\s/]+\.[^\s/]+(/\S*)?$' and length(webhook_url) <= 500)),
  updated_by        uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at        timestamptz not null default now(),
  check (array_length(extra_emails, 1) is null or array_length(extra_emails, 1) <= 10),
  check (not ('client' = any (roles)))
);

-- Extra addresses must look like emails.
create or replace function public.guard_reminder_settings() returns trigger
language plpgsql set search_path = public as $$
declare e text;
begin
  new.extra_emails := coalesce((select array_agg(distinct lower(trim(x))) from unnest(new.extra_emails) x where trim(x) <> ''), '{}');
  foreach e in array new.extra_emails loop
    if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then
      raise exception '"%" is not an email address', e;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists reminder_settings_guard on public.reminder_settings;
create trigger reminder_settings_guard before insert or update on public.reminder_settings
  for each row execute function public.guard_reminder_settings();
drop trigger if exists reminder_settings_touch on public.reminder_settings;
create trigger reminder_settings_touch before update on public.reminder_settings
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- what was sent
create table if not exists public.reminder_log (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies (id) on delete cascade,
  day         date not null,                                   -- Manila date of the digest
  kind        text not null check (kind in ('daily', 'test')),
  status      text not null default 'sending' check (status in ('sending', 'sent', 'empty', 'no_recipients', 'failed')),
  channels    text[] not null default '{}',                    -- email, webhook
  recipients  text[] not null default '{}',
  items       integer not null default 0,
  error       text check (error is null or length(error) <= 2000),
  attempts    integer not null default 1,
  sent_by     uuid references auth.users (id) on delete set null,  -- test sends
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists reminder_log_daily_uq on public.reminder_log (company_id, day) where kind = 'daily';
create index if not exists reminder_log_company_idx on public.reminder_log (company_id, created_at desc);

-- ---------------------------------------------------------------- RLS
alter table public.reminder_settings enable row level security;
alter table public.reminder_log      enable row level security;

drop policy if exists reminder_settings_staff_select on public.reminder_settings;
drop policy if exists reminder_settings_owner_insert on public.reminder_settings;
drop policy if exists reminder_settings_owner_update on public.reminder_settings;
drop policy if exists reminder_log_staff_select on public.reminder_log;
create policy reminder_settings_staff_select on public.reminder_settings for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy reminder_settings_owner_insert on public.reminder_settings for insert to authenticated
  with check (company_id = public.current_company_id() and public.current_role_is('owner'));
create policy reminder_settings_owner_update on public.reminder_settings for update to authenticated
  using (company_id = public.current_company_id() and public.current_role_is('owner'))
  with check (company_id = public.current_company_id() and public.current_role_is('owner'));
-- The log is written only by the Edge Function (service role).
create policy reminder_log_staff_select on public.reminder_log for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit());

revoke all on public.reminder_settings, public.reminder_log from anon, authenticated;
grant select, insert, update on public.reminder_settings to authenticated;
grant select on public.reminder_log to authenticated;
grant select, insert, update, delete on public.reminder_settings, public.reminder_log to service_role;

-- ---------------------------------------------------------------- the list
-- Mon–Fri working days, like apps/web/src/permits.ts addWorkingDays (holidays not counted).
create or replace function public.add_working_days(p_from date, p_days integer) returns date
language plpgsql immutable set search_path = public as $$
declare d date := p_from; left_ integer := greatest(p_days, 0);
begin
  while left_ > 0 loop
    d := d + 1;
    if extract(isodow from d) < 6 then left_ := left_ - 1; end if;
  end loop;
  return d;
end $$;

create or replace function public.reminder_digest(p_company uuid, p_today date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s    public.reminder_settings%rowtype;
  v_m  jsonb := '[]'; v_q jsonb := '[]'; v_p jsonb := '[]'; v_t jsonb := '[]';
  v_name text;
begin
  select * into s from public.reminder_settings where company_id = p_company;
  if not found then
    s.enabled := true; s.maintenance_days := 14; s.quote_days := 3;
    s.include_maintenance := true; s.include_quotes := true; s.include_permits := true; s.include_tickets := true;
  end if;
  select coalesce(nullif(brand_name, ''), name) into v_name from public.companies where id = p_company;

  -- Maintenance: next due = last visit (or commissioning) + interval; due within the window or overdue.
  if s.include_maintenance then
    with defs(code, title, every_months, ord) as (values
      ('monitoring_review',      'Production review (remote)',                           3, 1),
      ('panel_cleaning',         'Panel cleaning',                                       6, 2),
      ('inverter_battery_check', 'Inverter and battery check',                           6, 3),
      ('pre_typhoon_inspection', 'Roof and mounting inspection (before typhoon season)', 12, 4),
      ('electrical_test',        'Electrical check and earth test',                     12, 5)
    ),
    due as (
      select c.id as client_id, c.name as client, d.code, d.title, d.ord,
             (coalesce((select max(v.done_on) from public.aftersales_visits v where v.client_id = c.id and v.task_code = d.code), j.commissioned_on)
               + make_interval(months => coalesce(t.every_months, d.every_months)))::date as due_on
      from public.install_jobs j
      join public.clients c on c.id = j.client_id and not c.is_test
      cross join defs d
      left join public.aftersales_tasks t on t.client_id = c.id and t.code = d.code
      where j.company_id = p_company and j.commissioned_on is not null and coalesce(t.enabled, true)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'client_id', client_id, 'client', client, 'task_code', code, 'task', title,
             'due_on', due_on, 'days_left', due_on - p_today, 'overdue', due_on < p_today)
             order by due_on, client, ord), '[]')
      into v_m
      from due where due_on <= p_today + s.maintenance_days;
  end if;

  -- Quotes: each client's latest quote that went out (same rule as the sales dashboard), still
  -- unsigned, expiring within the window or expired in the last 7 days.
  if s.include_quotes then
    with sent as (
      select distinct on (d.client_id)
             q.id, q.quote_no, q.total_php, q.valid_until, q.status, d.client_id, c.name as client, d.option_label::text as option_label
      from public.quotes q
      join public.designs d on d.id = q.design_id
      join public.clients c on c.id = d.client_id and not c.is_test
      where q.company_id = p_company
        and coalesce(q.price_snapshot ->> 'draft', 'false') <> 'true'
        and (q.status <> 'draft' or exists (select 1 from public.proposals p where p.quote_id = q.id))
      order by d.client_id, coalesce(q.issued_on, (q.created_at at time zone 'Asia/Manila')::date) desc, q.created_at desc
    ),
    open_q as (
      select s2.*, pr.status::text as proposal_status, pr.view_count, pr.last_viewed_at
      from sent s2
      left join lateral (
        select p.status, p.view_count, p.last_viewed_at from public.proposals p
        where p.quote_id = s2.id and p.status <> 'withdrawn' order by p.created_at desc limit 1
      ) pr on true
      where s2.status in ('draft', 'sent')
        and s2.valid_until is not null
        and s2.valid_until between p_today - 7 and p_today + s.quote_days
        and not exists (select 1 from public.proposals p where p.client_id = s2.client_id and p.signed_at is not null and p.status in ('accepted', 'paid'))
        and not exists (select 1 from public.quotes q2 join public.designs d2 on d2.id = q2.design_id
                        where d2.client_id = s2.client_id and q2.status = 'approved')
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'client_id', client_id, 'client', client, 'quote_id', id, 'quote_no', quote_no, 'option', option_label,
             'total_php', total_php, 'valid_until', valid_until, 'days_left', valid_until - p_today,
             'expired', valid_until < p_today, 'proposal_status', proposal_status,
             'proposal_views', coalesce(view_count, 0), 'proposal_last_viewed', last_viewed_at)
             order by valid_until, client), '[]')
      into v_q from open_q;
  end if;

  -- Permits: submitted and past the legal deadline (counted in working days from the submitted date).
  if s.include_permits then
    with rules(code, title, working_days, what_to_do) as (values
      ('lgu_electrical',       'LGU electrical permit',                              3,  'Past 3 working days: deemed approved under JMC No. 001 s. 2026. Keep the receiving copy.'),
      ('building_permit',      'Building / structural permit',                       3,  'Follow up with the OBO, citing the DOE advisory and JMC No. 001 s. 2026.'),
      ('cfei',                 'Certificate of Final Electrical Inspection (CFEI)', 7,  'Past 7 working days: deemed approved under JMC No. 001 s. 2026. Keep the receiving copy.'),
      ('meralco_net_metering', 'Meralco net-metering application',                   10, 'Follow up with Meralco and cite the DOE advisory of 30 Mar 2026.')
    ),
    late as (
      select c.id as client_id, c.name as client, r.code, r.title, r.what_to_do, ps.submitted_on, ps.reference_no,
             public.add_working_days(ps.submitted_on, r.working_days) as due_on
      from public.permit_steps ps
      join rules r on r.code = ps.code
      join public.clients c on c.id = ps.client_id and not c.is_test
      where ps.company_id = p_company and ps.status = 'submitted' and ps.submitted_on is not null
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'client_id', client_id, 'client', client, 'step_code', code, 'step', title, 'submitted_on', submitted_on,
             'reference_no', reference_no, 'due_on', due_on, 'days_late', p_today - due_on, 'what_to_do', what_to_do)
             order by due_on, client), '[]')
      into v_p from late where due_on < p_today;
  end if;

  -- Service tickets: open and urgent, or open 7 days or more.
  if s.include_tickets then
    select coalesce(jsonb_agg(jsonb_build_object(
             'client_id', c.id, 'client', c.name, 'ticket_id', t.id, 'title', t.title, 'priority', t.priority,
             'status', t.status, 'reported_on', t.reported_on, 'age_days', p_today - t.reported_on, 'visit_on', t.visit_on)
             order by (t.priority = 'urgent') desc, t.reported_on, c.name), '[]')
      into v_t
      from public.service_tickets t
      join public.clients c on c.id = t.client_id and not c.is_test
      where t.company_id = p_company and t.status not in ('resolved', 'closed')
        and (t.priority = 'urgent' or t.reported_on <= p_today - 7);
  end if;

  return jsonb_build_object(
    'company_id', p_company, 'company', v_name, 'today', p_today,
    'maintenance', v_m, 'quotes', v_q, 'permits', v_p, 'tickets', v_t,
    'count', jsonb_array_length(v_m) + jsonb_array_length(v_q) + jsonb_array_length(v_p) + jsonb_array_length(v_t),
    'settings', jsonb_build_object('maintenance_days', s.maintenance_days, 'quote_days', s.quote_days));
end $$;

-- Preview on the Company tab (owner, engineer, sales), for today in Manila.
create or replace function public.my_reminder_digest() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or public.current_company_id() is null then raise exception 'Sign in first'; end if;
  if not public.can_edit() then raise exception 'Only the owner, engineers and sales can see the reminders'; end if;
  return public.reminder_digest(public.current_company_id(), (now() at time zone 'Asia/Manila')::date);
end $$;

-- Who gets the email: confirmed emails of team members in the chosen roles, plus the extra addresses.
create or replace function public.reminder_recipients(p_company uuid) returns text[]
language sql stable security definer set search_path = public as $$
  with s as (
    select coalesce((select roles from public.reminder_settings where company_id = p_company), '{owner}'::public.user_role[]) as roles,
           coalesce((select extra_emails from public.reminder_settings where company_id = p_company), '{}'::text[]) as extra
  )
  select coalesce(array_agg(distinct e order by e), '{}') from (
    select lower(u.email) as e
    from public.profiles p join auth.users u on u.id = p.user_id, s
    where p.company_id = p_company and p.role = any (s.roles) and p.role <> 'client'
      and u.email is not null and u.email_confirmed_at is not null
    union
    select unnest(s.extra) from s
  ) x where e is not null and e <> ''
$$;

-- Companies whose send hour has come today (Manila) and that have no finished daily email yet.
create or replace function public.reminder_companies_due(p_now timestamptz default now())
returns table (company_id uuid, day date)
language sql stable security definer set search_path = public as $$
  select c.id, (p_now at time zone 'Asia/Manila')::date
  from public.companies c
  left join public.reminder_settings s on s.company_id = c.id
  where coalesce(s.enabled, true)
    and extract(hour from (p_now at time zone 'Asia/Manila')) >= coalesce(s.send_hour, 7)
    and exists (select 1 from public.profiles p where p.company_id = c.id and p.role = 'owner')
    and not exists (
      select 1 from public.reminder_log l
      where l.company_id = c.id and l.kind = 'daily' and l.day = (p_now at time zone 'Asia/Manila')::date
        and (l.status in ('sent', 'empty', 'no_recipients') or l.attempts >= 3
             or (l.status = 'sending' and l.updated_at > p_now - interval '30 minutes')))
$$;

-- Takes today's slot for a company so two runs never send twice. Returns the log id, or null when
-- another run already has it. A failed send (or one stuck for 30 minutes) is retried up to 3 times.
create or replace function public.claim_reminder(p_company uuid, p_day date) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  insert into public.reminder_log as l (company_id, day, kind)
  values (p_company, p_day, 'daily')
  on conflict (company_id, day) where kind = 'daily' do update
    set status = 'sending', attempts = l.attempts + 1, error = null, updated_at = now()
    where l.attempts < 3 and (l.status = 'failed' or (l.status = 'sending' and l.updated_at < now() - interval '30 minutes'))
  returning l.id into v_id;
  return v_id;
end $$;

revoke all on function public.add_working_days(date, integer) from public, anon;
revoke all on function public.reminder_digest(uuid, date), public.reminder_recipients(uuid),
                       public.reminder_companies_due(timestamptz), public.claim_reminder(uuid, date) from public, anon, authenticated;
revoke all on function public.my_reminder_digest() from public, anon;
grant execute on function public.add_working_days(date, integer) to authenticated, service_role;
grant execute on function public.reminder_digest(uuid, date), public.reminder_recipients(uuid),
                          public.reminder_companies_due(timestamptz), public.claim_reminder(uuid, date) to service_role;
grant execute on function public.my_reminder_digest() to authenticated;

-- ---------------------------------------------------------------- hourly schedule (pg_cron + pg_net)
-- The cron job calls the Edge Function with a secret kept in this private table (no grants to the
-- app's users). The function checks the secret, so it can run with Verify JWT off.
create table if not exists public.reminder_cron_config (
  id           integer primary key default 1 check (id = 1),
  function_url text not null,
  secret       text not null
);
alter table public.reminder_cron_config enable row level security;
revoke all on public.reminder_cron_config from anon, authenticated;
grant select on public.reminder_cron_config to service_role;
insert into public.reminder_cron_config (id, function_url, secret)
values (1, 'https://bokdjlmxujjpswlambqj.supabase.co/functions/v1/daily-reminders',
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (id) do nothing;

do $$
begin
  begin
    create extension if not exists pg_cron;
    create extension if not exists pg_net with schema extensions;
  exception when others then
    raise notice 'pg_cron / pg_net not available here (%): schedule the daily-reminders function another way', sqlerrm;
    return;
  end;
  begin
    execute $s$select cron.unschedule('armino4-daily-reminders')$s$;
  exception when others then null;   -- not scheduled yet
  end;
  execute $s$select cron.schedule('armino4-daily-reminders', '5 * * * *', $job$
    select net.http_post(
      url := c.function_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-reminder-secret', c.secret),
      body := '{"action":"cron"}'::jsonb,
      timeout_milliseconds := 60000)
    from public.reminder_cron_config c where c.id = 1
  $job$)$s$;
end $$;

-- Check: should return one row with every column true.
select to_regclass('public.reminder_settings') is not null as settings_table,
       to_regclass('public.reminder_log') is not null as log_table,
       (select count(*) from pg_policies where schemaname = 'public' and tablename in ('reminder_settings', 'reminder_log')) = 4 as policies,
       exists (select 1 from public.reminder_cron_config where id = 1) as cron_config,
       to_regprocedure('public.reminder_digest(uuid,date)') is not null as digest_function,
       exists (select 1 from pg_extension where extname = 'pg_cron')
         and exists (select 1 from pg_extension where extname = 'pg_net') as cron_and_net_on;
-- Then this should list one job, armino4-daily-reminders, at '5 * * * *':
--   select jobname, schedule, active from cron.job;
