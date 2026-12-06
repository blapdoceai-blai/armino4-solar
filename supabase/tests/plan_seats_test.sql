-- Plan seats (migration 33): the plan sets companies.max_users; Team is on sale; re-runnable.
\set ON_ERROR_STOP 1
\ir ../migrations/20261202000033_plan_seats.sql
\ir ../migrations/20261202000033_plan_seats.sql

insert into auth.users (id, email, email_confirmed_at) values ('e0000000-0000-0000-0000-000000000001', 'owner@e.ph', now());
select set_config('request.jwt.claim.sub', 'e0000000-0000-0000-0000-000000000001', false);
set role authenticated;
do $$
declare co uuid;
begin
  co := public.start_company('E Solar', 'Owner E');
  if (select max_users from public.companies where id = co) <> 1 then raise exception 'FAIL new company gets the trial limit of 1 (migration 67)'; end if;
  raise notice 'ok   migration 33 applies twice; a new company (signed-up user) starts with 1 user (trial, migration 67)';
  if (select count(*) from public.billing_products where active and plan = 'team') <> 2 then raise exception 'FAIL Team on sale'; end if;
  raise notice 'ok   Team month and year are on sale';
  begin
    update public.companies set max_users = 50 where id = co;
    raise exception 'FAIL owner raised the limit';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  raise notice 'ok   the owner still cannot change the limit';
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
declare co uuid := (select id from public.companies where name = 'E Solar');
begin
  insert into public.billing_payments (company_id, product_code, amount_php, checkout_id) values
    (co, 'solo_month', 1990, 'cs_solo'), (co, 'team_month', 4990, 'cs_team');
  perform public.apply_payment('cs_solo', 'evt_s', 1990, 'gcash', false);
  if (select max_users from public.companies where id = co) <> 1 then raise exception 'FAIL Solo = 1 user'; end if;
  perform public.apply_payment('cs_team', 'evt_t', 4990, 'card', false);
  if (select max_users from public.companies where id = co) <> 3 then raise exception 'FAIL Team = 3 users'; end if;
  update public.company_billing set extra_users = 2 where company_id = co;
  if (select max_users from public.companies where id = co) <> 5 then raise exception 'FAIL Team + 2 extra = 5'; end if;
  update public.company_billing set plan = 'enterprise', plan_until = null where company_id = co;
  if (select max_users from public.companies where id = co) is not null then raise exception 'FAIL Enterprise = no limit'; end if;
  raise notice 'ok   paying for Solo sets 1 user, Team 3, extra users add on, Enterprise has no limit';
end $$;

-- Owner on Solo with 1 member cannot invite.
do $$
declare co uuid := (select id from public.companies where name = 'E Solar');
begin
  update public.company_billing set plan = 'solo' where company_id = co;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', 'e0000000-0000-0000-0000-000000000001', false);
do $$
begin
  begin
    perform public.invite_member('colleague@e.ph', 'sales');
    raise exception 'FAIL Solo owner invited a colleague';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok   (blocked) Solo owner inviting a colleague: %', sqlerrm;
  end;
  begin
    update public.company_billing set plan = 'team';
    raise exception 'FAIL owner changed own plan';
  exception when insufficient_privilege then null;
  end;
  raise notice 'ok   the owner cannot change the plan';
end $$;
reset role;
