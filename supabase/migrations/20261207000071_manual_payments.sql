-- 7 Dec 2026: plan payments by GCash or bank transfer while PayMongo takes test payments only.
--
-- The company owner presses "I've paid" on Plan & billing with the GCash / bank reference number
-- (request_manual_payment). That adds a pending billing_payments row (provider 'manual'). The ARMINO4
-- team (platform_admins) sees it on the Payments tab (list_manual_payments), checks GCash, and presses
-- Confirm received (confirm_manual_payment), which credits it through apply_payment exactly like a
-- PayMongo webhook, or Not received (reject_manual_payment). Safe to run twice.

alter table public.billing_payments add column if not exists payer_ref   text;        -- GCash / bank reference no. typed by the owner
alter table public.billing_payments add column if not exists payer_name  text;        -- name on the sending account (optional)
alter table public.billing_payments add column if not exists reviewed_by uuid references auth.users (id) on delete set null;
alter table public.billing_payments add column if not exists reviewed_at timestamptz;
alter table public.billing_payments add column if not exists review_note text;        -- shown to the owner, e.g. why it was not received

-- ---------------------------------------------------------------- owner: "I've paid"
create or replace function public.request_manual_payment(p_product text, p_payer_ref text, p_method text default 'gcash', p_payer_name text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_company uuid := public.current_company_id();
  prod      billing_products;
  v_ref     text := btrim(coalesce(p_payer_ref, ''));
  v_limit   integer;
  v_users   integer;
  v_id      uuid := gen_random_uuid();
begin
  if v_company is null or not public.current_role_is('owner') then
    raise exception 'Only the company owner can pay' using errcode = '42501';
  end if;
  if p_method not in ('gcash', 'bank') then raise exception 'Payment method must be GCash or bank transfer'; end if;
  if length(v_ref) < 4 or length(v_ref) > 60 then
    raise exception 'Type the reference number from your GCash or bank receipt';
  end if;
  select * into prod from billing_products where code = p_product and active;
  if not found then raise exception 'That plan or pack is not on sale'; end if;
  -- Same rule as billing-checkout: no plan for fewer users than the team already has.
  if prod.kind = 'plan' then
    v_limit := public.plan_max_users(prod.plan, 0);
    select count(*) into v_users from profiles where company_id = v_company and role <> 'client';
    if v_limit is not null and v_users > v_limit then
      raise exception '% is for % user(s), and your team has %. Choose Team, or remove users first.', prod.name, v_limit, v_users;
    end if;
  end if;
  if (select count(*) from billing_payments where company_id = v_company and provider = 'manual' and status = 'pending') >= 5 then
    raise exception 'You already have 5 payments waiting to be confirmed. Please wait for ARMINO4 to check them.';
  end if;
  if exists (select 1 from billing_payments where provider = 'manual' and status <> 'failed' and lower(payer_ref) = lower(v_ref)) then
    raise exception 'That reference number was already sent';
  end if;

  insert into billing_payments (id, company_id, product_code, amount_php, provider, checkout_id, payment_method, payer_ref, payer_name, created_by)
  values (v_id, v_company, prod.code, prod.price_php, 'manual', 'manual-' || v_id, p_method, v_ref,
          nullif(btrim(coalesce(p_payer_name, '')), ''), auth.uid());
  return v_id;
end $$;

-- ---------------------------------------------------------------- ARMINO4 team
create or replace function public.list_manual_payments(p_status text default null)
returns table (id uuid, company_id uuid, company_name text, owner_email text, product_code text, product_name text,
               amount_php numeric, payment_method text, payer_ref text, payer_name text, status text, created_at timestamptz,
               reviewed_at timestamptz, review_note text, plan text, plan_until timestamptz, quote_credits integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'ARMINO4 team only' using errcode = '42501'; end if;
  return query
    select p.id, p.company_id, c.name, u.email::text, p.product_code, bp.name, p.amount_php, p.payment_method, p.payer_ref,
           p.payer_name, p.status, p.created_at, p.reviewed_at, p.review_note, b.plan, b.plan_until, b.quote_credits
    from billing_payments p
    join companies c on c.id = p.company_id
    join billing_products bp on bp.code = p.product_code
    left join company_billing b on b.company_id = p.company_id
    left join auth.users u on u.id = p.created_by
    where p.provider = 'manual' and (p_status is null or p.status = p_status)
    order by (p.status = 'pending') desc, p.created_at desc
    limit 200;
end $$;

create or replace function public.confirm_manual_payment(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pay billing_payments;
  r   jsonb;
begin
  if not public.is_platform_admin() then raise exception 'ARMINO4 team only' using errcode = '42501'; end if;
  select * into pay from billing_payments where id = p_id and provider = 'manual' for update;
  if not found then raise exception 'Payment not found'; end if;
  if pay.status <> 'pending' then raise exception 'This payment is already %', case pay.status when 'paid' then 'confirmed' else 'marked not received' end; end if;
  r := public.apply_payment(pay.checkout_id, 'manual-confirm-' || pay.id, pay.amount_php, pay.payment_method, true);
  update billing_payments set reviewed_by = auth.uid(), reviewed_at = now() where id = pay.id;
  return r;
end $$;

create or replace function public.reject_manual_payment(p_id uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'ARMINO4 team only' using errcode = '42501'; end if;
  update billing_payments set status = 'failed', reviewed_by = auth.uid(), reviewed_at = now(),
    review_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Payment not received')
  where id = p_id and provider = 'manual' and status = 'pending';
  if not found then raise exception 'Only a payment waiting to be confirmed can be marked not received'; end if;
end $$;

revoke all on function public.request_manual_payment(text, text, text, text) from public, anon;
revoke all on function public.list_manual_payments(text) from public, anon;
revoke all on function public.confirm_manual_payment(uuid) from public, anon;
revoke all on function public.reject_manual_payment(uuid, text) from public, anon;
grant execute on function public.request_manual_payment(text, text, text, text) to authenticated;
grant execute on function public.list_manual_payments(text) to authenticated;
grant execute on function public.confirm_manual_payment(uuid) to authenticated;
grant execute on function public.reject_manual_payment(uuid, text) to authenticated;
