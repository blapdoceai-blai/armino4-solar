-- 7 Dec 2026: Installers tab for the ARMINO4 team (platform_admins only).
--
-- One row per installer company with counts only: plan and when it ends, trial days and free quotes left,
-- quotes made this month and in total, prepaid quotes left, users and last sign-in, payments made.
-- It never returns the installers' clients' names, bills, addresses or prices: the installers own that data.
--
-- companies.is_test: test companies stay off the list unless "Show test companies" is ticked.
-- Quotes for test clients (clients.is_test, migration 35) are not counted. Safe to run twice.

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'companies' and column_name = 'is_test') then
    alter table public.companies add column is_test boolean not null default false;
    -- First run only: mark companies named like a test ("TEST Solar", "Test Co"). A re-run never undoes a change by hand.
    update public.companies set is_test = true where name ~* '(^|[^a-z])test([^a-z]|$)';
  end if;
end $$;
comment on column public.companies.is_test is 'Test company: left off the ARMINO4 Installers tab unless "Show test companies" is ticked';

create or replace function public.list_installers(p_include_test boolean default false)
returns table (company_id uuid, company_name text, region text, created_at timestamptz, is_test boolean, owner_email text,
               plan text, plan_until timestamptz, trial_until timestamptz, trial_quotes_left integer, quote_credits integer,
               users integer, max_users integer, last_sign_in timestamptz, clients integer,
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
           (select max(u.last_sign_in_at) from profiles p join auth.users u on u.id = p.user_id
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

create or replace function public.set_company_test(p_company uuid, p_is_test boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'ARMINO4 team only' using errcode = '42501'; end if;
  update companies set is_test = coalesce(p_is_test, false) where id = p_company;
  if not found then raise exception 'Company not found'; end if;
end $$;

revoke all on function public.list_installers(boolean) from public, anon;
revoke all on function public.set_company_test(uuid, boolean) from public, anon;
grant execute on function public.list_installers(boolean) to authenticated;
grant execute on function public.set_company_test(uuid, boolean) to authenticated;

-- Check: both functions exist and only signed-in users can call them (the functions refuse non-admins).
select
  exists (select 1 from pg_proc where proname = 'list_installers') as has_list_installers,
  exists (select 1 from pg_proc where proname = 'set_company_test') as has_set_company_test,
  (select count(*) from public.companies where is_test) as test_companies;
