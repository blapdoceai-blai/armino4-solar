-- 2 Dec 2026 (written 30 Nov): subscription billing, first stage (Solo plan and pay per quote).
--
-- What a company can buy, what it has, and every quote PDF that used it up.
-- * billing_products: the price list (VAT inclusive). Prices live here and
--   can be changed with one UPDATE; nothing in the app hard-codes them.
-- * billing_config: free-trial size and how long re-issuing a quote to the same client stays free.
-- * company_billing: one row per company: plan, paid-until date, prepaid quote credits, trial used.
-- * billing_payments: one row per checkout (PayMongo); paid only by the webhook through apply_payment().
-- * quote_usage: one row per counted quote (trial, credit or plan).
--
-- Browsers can only read their own company's rows. Every write goes through the security definer
-- functions below, which only the service role (the edge functions) may call.

-- ---------------------------------------------------------------- price list
create table public.billing_products (
  code        text primary key,                                   -- e.g. 'quote_1', 'solo_month'
  name        text not null,
  kind        text not null check (kind in ('quotes', 'plan')),
  plan        text check (plan in ('solo', 'team', 'enterprise')),-- for kind = 'plan'
  quotes      integer check (quotes > 0),                         -- for kind = 'quotes'
  months      integer check (months > 0),                         -- for kind = 'plan'
  price_php   numeric(12,2) not null check (price_php >= 20),     -- PayMongo minimum is ₱20
  active      boolean not null default true,                      -- false = not sold in the app (yet)
  sort_order  integer not null default 0,
  note        text,
  updated_at  timestamptz not null default now(),
  constraint billing_products_shape check (
    (kind = 'quotes' and quotes is not null and plan is null and months is null) or
    (kind = 'plan' and plan is not null and months is not null and quotes is null))
);

-- Prices approved by Billy on 2 Dec 2026 (pricing doc), VAT inclusive. Team waits for team invites; Enterprise is quoted manually.
insert into public.billing_products (code, name, kind, plan, quotes, months, price_php, active, sort_order, note) values
  ('quote_1',    '1 quote',                   'quotes', null,   1,    null, 250,   true,  10, 'Pay per quote'),
  ('quote_10',   '10 quotes',                 'quotes', null,   10,   null, 1990,  true,  20, 'Pay per quote, pack of 10'),
  ('solo_month', 'Solo, 1 month',             'plan',   'solo', null, 1,    1990,  true,  30, '1 user, unlimited quotes'),
  ('solo_year',  'Solo, 12 months',           'plan',   'solo', null, 12,   19900, true,  40, '1 user, unlimited quotes; 12 months for the price of 10'),
  ('team_month', 'Team, 1 month (3 users)',   'plan',   'team', null, 1,    4990,  false, 50, 'Not sold until team invites are built'),
  ('team_year',  'Team, 12 months (3 users)', 'plan',   'team', null, 12,   49900, false, 60, 'Not sold until team invites are built');

create table public.billing_config (
  id                 boolean primary key default true check (id),     -- exactly one row
  trial_quotes       integer not null default 3 check (trial_quotes >= 0),
  reissue_free_days  integer not null default 90 check (reissue_free_days >= 0),
  updated_at         timestamptz not null default now()
);
insert into public.billing_config default values;

-- ---------------------------------------------------------------- per company
create table public.company_billing (
  company_id     uuid primary key references public.companies (id) on delete cascade,
  plan           text not null default 'trial' check (plan in ('trial', 'solo', 'team', 'enterprise')),
  plan_until     timestamptz,          -- paid-up to; null with 'enterprise' = no end (set by hand)
  quote_credits  integer not null default 0 check (quote_credits >= 0),
  trial_used     integer not null default 0 check (trial_used >= 0),
  updated_at     timestamptz not null default now()
);

create table public.billing_payments (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies (id) on delete cascade,
  product_code    text not null references public.billing_products (code),
  amount_php      numeric(12,2) not null,                 -- price at checkout time
  provider        text not null default 'paymongo',
  checkout_id     text unique,                            -- PayMongo cs_...
  status          text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  payment_method  text,                                   -- gcash, paymaya, card, qrph … (from the webhook)
  provider_event  text unique,                            -- webhook event id, so a retried event is applied once
  livemode        boolean,
  paid_at         timestamptz,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index on public.billing_payments (company_id, created_at desc);

create table public.quote_usage (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies (id) on delete cascade,
  client_id   uuid references public.clients (id) on delete set null,
  quote_id    uuid,                      -- no FK: the count stays when a quote is deleted
  counted_as  text not null check (counted_as in ('trial', 'credit', 'plan')),
  created_at  timestamptz not null default now()
);
create index on public.quote_usage (company_id, client_id, created_at desc);

-- Every company gets a billing row (trial) when it is created; existing companies get one now.
create or replace function public.create_company_billing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into company_billing (company_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger companies_billing after insert on public.companies
  for each row execute function public.create_company_billing();
insert into public.company_billing (company_id) select id from public.companies on conflict do nothing;

-- ---------------------------------------------------------------- RLS: read own, write nothing
alter table public.billing_products  enable row level security;
alter table public.billing_config    enable row level security;
alter table public.company_billing   enable row level security;
alter table public.billing_payments  enable row level security;
alter table public.quote_usage       enable row level security;

create policy billing_products_read on public.billing_products for select to authenticated using (true);
create policy billing_config_read   on public.billing_config   for select to authenticated using (true);
create policy company_billing_read  on public.company_billing  for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());
create policy billing_payments_read on public.billing_payments for select to authenticated
  using (company_id = public.current_company_id() and public.current_role_is('owner'));
create policy quote_usage_read      on public.quote_usage      for select to authenticated
  using (company_id = public.current_company_id() and public.is_staff());

revoke insert, update, delete on public.billing_products, public.billing_config, public.company_billing,
  public.billing_payments, public.quote_usage from authenticated, anon;
grant select on public.billing_products, public.billing_config, public.company_billing,
  public.billing_payments, public.quote_usage to authenticated;
grant select, insert, update, delete on public.billing_products, public.billing_config, public.company_billing,
  public.billing_payments, public.quote_usage to service_role;

-- ---------------------------------------------------------------- quote allowance
-- Decides whether a company may issue a client quote, and (unless p_dry_run) records it.
-- Order: a DRAFT PDF (red checks, cannot be sent) is free → a re-issue to a client already quoted
-- within reissue_free_days is free → an active plan → the free trial → a prepaid credit → refused.
-- Returns { allowed, counted_as, reason, trial_left, credits, plan, plan_until }.
create or replace function public.claim_quote(p_company uuid, p_client uuid, p_quote uuid, p_draft boolean, p_dry_run boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b        company_billing;
  cfg      billing_config;
  v_as     text;
  v_reason text;
begin
  select * into cfg from billing_config where id;
  insert into company_billing (company_id) values (p_company) on conflict do nothing;
  select * into b from company_billing where company_id = p_company for update;

  if p_draft then
    v_as := 'draft';
  elsif p_client is not null and exists (
      select 1 from quote_usage u where u.company_id = p_company and u.client_id = p_client
        and u.created_at > now() - make_interval(days => cfg.reissue_free_days)) then
    v_as := 'reissue';
  elsif b.plan <> 'trial' and (b.plan_until is null and b.plan = 'enterprise' or b.plan_until > now()) then
    v_as := 'plan';
  elsif b.trial_used < cfg.trial_quotes then
    v_as := 'trial';
  elsif b.quote_credits > 0 then
    v_as := 'credit';
  else
    v_reason := case when b.plan <> 'trial' then 'Your plan has ended. Renew it, or buy quotes, under Plan & billing.'
                     else 'Your free quotes are used up. Choose a plan or buy quotes under Plan & billing.' end;
  end if;

  if v_as is not null and not p_dry_run and v_as in ('trial', 'credit', 'plan') then
    insert into quote_usage (company_id, client_id, quote_id, counted_as) values (p_company, p_client, p_quote, v_as);
    update company_billing set
      trial_used    = trial_used + (v_as = 'trial')::int,
      quote_credits = quote_credits - (v_as = 'credit')::int,
      updated_at    = now()
    where company_id = p_company
    returning * into b;
  end if;

  return jsonb_build_object(
    'allowed', v_as is not null,
    'counted_as', v_as,
    'reason', v_reason,
    'trial_left', greatest(cfg.trial_quotes - b.trial_used, 0),
    'credits', b.quote_credits,
    'plan', b.plan,
    'plan_until', b.plan_until);
end $$;

-- ---------------------------------------------------------------- payments
-- Called by the paymongo-webhook function once the signature is verified. Idempotent: a retried
-- event, or a second event for the same checkout, changes nothing. The amount must match.
create or replace function public.apply_payment(p_checkout text, p_event text, p_amount_php numeric, p_method text, p_livemode boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pay  billing_payments;
  prod billing_products;
  b    company_billing;
begin
  select * into pay from billing_payments where checkout_id = p_checkout for update;
  if not found then return jsonb_build_object('applied', false, 'reason', 'unknown checkout'); end if;
  if pay.status = 'paid' then return jsonb_build_object('applied', false, 'reason', 'already paid'); end if;
  if p_amount_php is distinct from pay.amount_php then
    update billing_payments set status = 'failed', provider_event = p_event, payment_method = p_method, livemode = p_livemode
      where id = pay.id;
    return jsonb_build_object('applied', false, 'reason', format('amount %s does not match %s', p_amount_php, pay.amount_php));
  end if;

  select * into prod from billing_products where code = pay.product_code;
  insert into company_billing (company_id) values (pay.company_id) on conflict do nothing;
  select * into b from company_billing where company_id = pay.company_id for update;

  if prod.kind = 'quotes' then
    update company_billing set quote_credits = quote_credits + prod.quotes, updated_at = now() where company_id = b.company_id;
  else
    -- Same plan still running: extend it. Otherwise the new plan starts now.
    update company_billing set
      plan = prod.plan,
      plan_until = (case when b.plan = prod.plan and b.plan_until > now() then b.plan_until else now() end)
                   + make_interval(months => prod.months),
      updated_at = now()
    where company_id = b.company_id;
  end if;

  update billing_payments set status = 'paid', paid_at = now(), provider_event = p_event,
    payment_method = p_method, livemode = p_livemode where id = pay.id;
  return jsonb_build_object('applied', true, 'company_id', pay.company_id, 'product', prod.code);
end $$;

revoke all on function public.claim_quote(uuid, uuid, uuid, boolean, boolean) from public, anon, authenticated;
revoke all on function public.apply_payment(text, text, numeric, text, boolean) from public, anon, authenticated;
revoke all on function public.create_company_billing() from public, anon, authenticated;
grant execute on function public.claim_quote(uuid, uuid, uuid, boolean, boolean) to service_role;
grant execute on function public.apply_payment(text, text, numeric, text, boolean) to service_role;
