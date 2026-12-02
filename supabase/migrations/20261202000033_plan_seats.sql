-- 2 Dec 2026: the plan sets how many users a company may have (companies.max_users, migration 32),
-- and Team goes on sale now that the owner can invite colleagues.
--
--   Free trial  billing_config.trial_users (3, so a team can try invites before it pays)
--   Solo        billing_config.solo_users  (1)
--   Team        billing_config.team_users  (3) + company_billing.extra_users (₱1,290/month each, set by hand for now)
--   Enterprise  no limit
--
-- Changing a plan (webhook → apply_payment) or extra_users updates companies.max_users straight away.
-- Lowering the limit never removes anyone: it only stops new invites until the team fits.
-- When a paid plan runs out, the limit stays as it was (quotes stop, not people).
--
-- Re-runnable: every statement checks before it creates.

alter table public.billing_config add column if not exists trial_users integer not null default 3 check (trial_users >= 1);
alter table public.billing_config add column if not exists solo_users  integer not null default 1 check (solo_users >= 1);
alter table public.billing_config add column if not exists team_users  integer not null default 3 check (team_users >= 1);
alter table public.company_billing add column if not exists extra_users integer not null default 0 check (extra_users >= 0);

-- Team on sale (approved prices, VAT inclusive): ₱4,990 a month or ₱49,900 for 12 months, 3 users.
update public.billing_products set active = true, note = '3 users, unlimited quotes, team invites with roles'
  where code = 'team_month';
update public.billing_products set active = true, note = '3 users, unlimited quotes; 12 months for the price of 10'
  where code = 'team_year';

-- Users allowed for a plan (null = no limit).
create or replace function public.plan_max_users(p_plan text, p_extra integer default 0) returns integer
language sql stable security definer set search_path = public as $$
  select case p_plan
    when 'trial' then c.trial_users
    when 'solo'  then c.solo_users
    when 'team'  then c.team_users + coalesce(p_extra, 0)
    else null end
  from billing_config c where c.id
$$;

-- A new company starts with the trial limit (set on insert, so the companies_guard update check does not apply).
create or replace function public.companies_default_max_users() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.max_users is null then new.max_users := public.plan_max_users('trial'); end if;
  return new;
end $$;
drop trigger if exists companies_default_max_users on public.companies;
create trigger companies_default_max_users before insert on public.companies
  for each row execute function public.companies_default_max_users();

-- A plan change (only the service role or the SQL editor can make one) sets the company's limit.
create or replace function public.sync_max_users() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update companies set max_users = public.plan_max_users(new.plan, new.extra_users)
    where id = new.company_id and max_users is distinct from public.plan_max_users(new.plan, new.extra_users);
  return new;
end $$;
drop trigger if exists company_billing_max_users on public.company_billing;
create trigger company_billing_max_users after update of plan, extra_users on public.company_billing
  for each row execute function public.sync_max_users();

revoke all on function public.plan_max_users(text, integer), public.companies_default_max_users(), public.sync_max_users()
  from public, anon, authenticated;
grant execute on function public.plan_max_users(text, integer) to service_role;

-- Existing companies: limit from their current plan.
update public.companies c set max_users = public.plan_max_users(b.plan, b.extra_users)
  from public.company_billing b
  where b.company_id = c.id and c.max_users is distinct from public.plan_max_users(b.plan, b.extra_users);

-- Check: Team on sale and every company's limit matches its plan.
select
  (select count(*) from public.billing_products where active and plan = 'team') = 2 as team_on_sale,
  (select count(*) from public.companies c join public.company_billing b on b.company_id = c.id
     where c.max_users is distinct from public.plan_max_users(b.plan, b.extra_users)) = 0 as limits_match_plans;
