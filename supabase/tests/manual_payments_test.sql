-- Manual GCash / bank payments (migration 70): owner sends a request, ARMINO4 team confirms or rejects.
\set ON_ERROR_STOP 1
\ir ../migrations/20261207000070_manual_payments.sql
insert into auth.users (id, email) values ('c0000000-0000-0000-0000-000000000001', 'owner@sun.test'), ('c0000000-0000-0000-0000-000000000002', null),
  ('d0000000-0000-0000-0000-000000000001', null), ('ad000000-0000-0000-0000-000000000001', null);
insert into public.companies (id, name) values ('c1000000-0000-0000-0000-000000000000', 'Sun Co'), ('d1000000-0000-0000-0000-000000000000', 'Other Co');
insert into public.profiles (user_id, company_id, role) values
  ('c0000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000000', 'owner'),
  ('c0000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000000', 'sales'),
  ('d0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000000', 'owner');
insert into public.platform_admins (user_id) values ('ad000000-0000-0000-0000-000000000001');

set role authenticated;
-- Sales cannot send a payment.
set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000002';
do $$ begin
  perform public.request_manual_payment('quote_10', '1234567890123');
  raise exception 'FAIL sales sent a payment';
exception when insufficient_privilege then raise notice 'ok   only the owner can send a payment'; end $$;

-- Owner sends two; a blank or repeated reference is refused; Solo for a team of 2 is refused.
set request.jwt.claim.sub = 'c0000000-0000-0000-0000-000000000001';
select set_config('t.a', public.request_manual_payment('quote_10', ' 1234567890123 ', 'gcash', 'Juan')::text, false);
select set_config('t.b', public.request_manual_payment('quote_1', 'BDO-998877', 'bank')::text, false);
do $$ begin
  perform public.request_manual_payment('quote_1', '  ');
  raise exception 'FAIL blank reference accepted';
exception when raise_exception then
  if sqlerrm not like 'Type the reference%' then raise; end if;
end $$;
do $$ begin
  perform public.request_manual_payment('quote_1', '1234567890123');
  raise exception 'FAIL repeated reference accepted';
exception when raise_exception then
  if sqlerrm not like 'That reference number%' then raise; end if;
end $$;
do $$ begin
  perform public.request_manual_payment('solo_month', 'X-1111');
  raise exception 'FAIL Solo for 2 users accepted';
exception when raise_exception then
  if sqlerrm not like 'Solo, 1 month is for 1 user%' then raise; end if;
end $$;
do $$ begin
  if (select count(*) from public.billing_payments where status = 'pending' and provider = 'manual') <> 2 then raise exception 'FAIL owner sees 2 pending'; end if;
  raise notice 'ok   owner sends payments; blank, repeated and too-small-plan requests are refused';
end $$;

-- Installers cannot list, confirm or reject.
do $$ begin
  perform * from public.list_manual_payments();
  raise exception 'FAIL owner listed all payments';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform public.confirm_manual_payment(current_setting('t.a')::uuid);
  raise exception 'FAIL owner confirmed own payment';
exception when insufficient_privilege then raise notice 'ok   installers cannot list or confirm payments'; end $$;

-- Another company's owner sees nothing of Sun Co.
set request.jwt.claim.sub = 'd0000000-0000-0000-0000-000000000001';
do $$ begin
  if exists (select 1 from public.billing_payments) then raise exception 'FAIL other company sees payments'; end if;
  raise notice 'ok   other companies see none of it';
end $$;

-- The ARMINO4 team lists, confirms one (10 credits) and rejects the other.
set request.jwt.claim.sub = 'ad000000-0000-0000-0000-000000000001';
do $$
declare r jsonb;
begin
  if (select count(*) from public.list_manual_payments('pending')) <> 2 then raise exception 'FAIL team lists 2 pending'; end if;
  if (select owner_email from public.list_manual_payments() where id = current_setting('t.a')::uuid) <> 'owner@sun.test' then raise exception 'FAIL owner email'; end if;
  r := public.confirm_manual_payment(current_setting('t.a')::uuid);
  if not (r->>'applied')::boolean then raise exception 'FAIL confirm: %', r; end if;
  begin
    perform public.confirm_manual_payment(current_setting('t.a')::uuid);
    raise exception 'FAIL confirmed twice';
  exception when raise_exception then if sqlerrm not like 'This payment is already confirmed' then raise; end if; end;
  perform public.reject_manual_payment(current_setting('t.b')::uuid, 'No BDO transfer with that number');
  raise notice 'ok   team confirms once and rejects';
end $$;
reset role;
do $$ begin
  if (select quote_credits from public.company_billing where company_id = 'c1000000-0000-0000-0000-000000000000') <> 10 then raise exception 'FAIL 10 credits'; end if;
  if (select status from public.billing_payments where id = current_setting('t.a')::uuid) <> 'paid' then raise exception 'FAIL paid'; end if;
  if (select status || '|' || review_note from public.billing_payments where id = current_setting('t.b')::uuid) <> 'failed|No BDO transfer with that number' then raise exception 'FAIL rejected'; end if;
  raise notice 'ok   confirmed payment adds the credits; rejected one shows the reason';
end $$;
