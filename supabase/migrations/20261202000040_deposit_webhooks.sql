-- 2 Dec 2026: deposits on the proposal link are confirmed automatically.
--
-- Until now a deposit paid through PayMongo showed as paid only when the client came back to the
-- proposal page, or someone opened it, or staff pressed "Check payment". If the client paid and closed
-- the browser, the installer never heard of it.
--
-- Now, when an owner connects PayMongo (proposal function, save_key), the app registers a webhook in
-- THAT installer's own PayMongo account pointing at
--   https://<project>.supabase.co/functions/v1/paymongo-webhook?company=<company_id>
-- and keeps the webhook's signing secret here. PayMongo calls it the moment the deposit is paid; the
-- function checks the signature with that company's secret and calls apply_deposit_payment().
-- Deposits still go to the installer's own account, never to ARMINO4.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------- per-company webhook
alter table public.company_payment_keys add column if not exists webhook_id text
  check (webhook_id is null or webhook_id ~ '^hook_[A-Za-z0-9]+$');
alter table public.company_payment_keys add column if not exists webhook_secret text
  check (webhook_secret is null or webhook_secret ~ '^whsk_[A-Za-z0-9]+$');
alter table public.company_payment_keys add column if not exists webhook_error text
  check (webhook_error is null or length(webhook_error) <= 500);
alter table public.company_payment_keys add column if not exists webhook_checked_at timestamptz;
comment on column public.company_payment_keys.webhook_secret is 'Signing secret of the webhook the app registered in the installer''s PayMongo account (service role only)';

-- A payment PayMongo reports with the wrong amount is kept on record but does not mark the deposit paid.
alter table public.proposal_events drop constraint if exists proposal_events_kind_check;
alter table public.proposal_events add constraint proposal_events_kind_check
  check (kind in ('created','viewed','accepted','checkout','paid','marked_paid','withdrawn','payment_mismatch'));

-- ---------------------------------------------------------------- apply a paid deposit (webhook)
-- Called only by the paymongo-webhook function (service role) after the signature checked out with the
-- company's own webhook secret. Finds the proposal by the id the app put in the checkout's metadata
-- (or by the checkout id), and marks it paid once. Duplicate or late events change nothing.
create or replace function public.apply_deposit_payment(
  p_company    uuid,
  p_proposal   uuid,
  p_checkout   text,
  p_event      text,
  p_amount_php numeric,
  p_method     text,
  p_livemode   boolean,
  p_paid_at    timestamptz
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k  company_payment_keys;
  p  proposals;
begin
  select * into k from company_payment_keys where company_id = p_company;
  if not found then return jsonb_build_object('applied', false, 'reason', 'company has no PayMongo key'); end if;
  if k.livemode is distinct from p_livemode then
    return jsonb_build_object('applied', false, 'reason', case when p_livemode then 'live payment but the company uses a test key' else 'test payment but the company uses a live key' end);
  end if;

  if p_proposal is not null then
    select * into p from proposals where id = p_proposal and company_id = p_company for update;
  else
    select * into p from proposals where checkout_id = p_checkout and company_id = p_company for update;
  end if;
  if not found then return jsonb_build_object('applied', false, 'reason', 'unknown proposal'); end if;

  if exists (select 1 from proposal_events where proposal_id = p.id and kind in ('paid', 'payment_mismatch') and detail->>'event_id' = p_event) then
    return jsonb_build_object('applied', false, 'reason', 'event already handled', 'proposal_id', p.id);
  end if;
  if p.status = 'paid' then return jsonb_build_object('applied', false, 'reason', 'already paid', 'proposal_id', p.id); end if;
  if p.status <> 'accepted' then return jsonb_build_object('applied', false, 'reason', 'proposal is ' || p.status, 'proposal_id', p.id); end if;

  if p_amount_php is null or p.deposit_php is null or p_amount_php + 0.005 < p.deposit_php then
    insert into proposal_events (proposal_id, company_id, kind, detail)
    values (p.id, p.company_id, 'payment_mismatch', jsonb_build_object('via', 'webhook', 'event_id', p_event, 'checkout_id', p_checkout,
            'amount_php', p_amount_php, 'deposit_php', p.deposit_php, 'method', p_method));
    return jsonb_build_object('applied', false, 'reason', 'amount is less than the deposit', 'proposal_id', p.id);
  end if;

  update proposals
     set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_amount_php = p_amount_php, paid_method = p_method,
         checkout_id = coalesce(p_checkout, checkout_id)
   where id = p.id;
  insert into proposal_events (proposal_id, company_id, kind, detail)
  values (p.id, p.company_id, 'paid', jsonb_build_object('via', 'webhook', 'event_id', p_event, 'checkout_id', p_checkout,
          'amount_php', p_amount_php, 'method', p_method));
  return jsonb_build_object('applied', true, 'proposal_id', p.id);
end $$;

revoke all on function public.apply_deposit_payment(uuid, uuid, text, text, numeric, text, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_deposit_payment(uuid, uuid, text, text, numeric, text, boolean, timestamptz) to service_role;

-- Check after pasting (all true):
--   select exists (select 1 from information_schema.columns where table_name = 'company_payment_keys' and column_name = 'webhook_secret') as has_webhook_secret,
--          exists (select 1 from pg_proc where proname = 'apply_deposit_payment') as has_function,
--          not has_function_privilege('authenticated', 'public.apply_deposit_payment(uuid, uuid, text, text, numeric, text, boolean, timestamptz)', 'execute') as staff_cannot_call;
