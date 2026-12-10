-- Free trial = 3 clients and 1 DRAFT quote a day (migration 88). Paid plans unchanged.
\set ON_ERROR_STOP 1
insert into auth.users (id, email, email_confirmed_at) values
  ('e9000000-0000-0000-0000-000000000001', 'own@trial3.ph', now()), ('e9000000-0000-0000-0000-000000000002', 'own@solo3.ph', now());
insert into public.companies (id, name) values ('e9100000-0000-0000-0000-000000000000', 'Trial Co'), ('e9200000-0000-0000-0000-000000000000', 'Solo Co');
insert into public.profiles (user_id, company_id, role) values
  ('e9000000-0000-0000-0000-000000000001', 'e9100000-0000-0000-0000-000000000000', 'owner'),
  ('e9000000-0000-0000-0000-000000000002', 'e9200000-0000-0000-0000-000000000000', 'owner');
insert into public.company_billing (company_id, plan, plan_until) values
  ('e9200000-0000-0000-0000-000000000000', 'solo', now() + interval '30 days')
  on conflict (company_id) do update set plan = excluded.plan, plan_until = excluded.plan_until;
update public.company_billing set plan = 'trial', trial_until = now() + interval '20 days', trial_used = 0, quote_credits = 0,
  trial_clients_added = 0 where company_id = 'e9100000-0000-0000-0000-000000000000';
grant select, insert, delete on public.clients to authenticated;

-- Trial owner: 3 clients go in, the 4th is refused with the upgrade message; a delete does not free a slot.
select set_config('request.jwt.claim.sub', 'e9000000-0000-0000-0000-000000000001', false);
set role authenticated;
insert into public.clients (name) values ('A'), ('B'), ('C');
do $$
declare r jsonb := public.my_trial_clients();
begin
  if (r->>'room')::int <> 0 or (r->>'added')::int <> 3 then raise exception 'FAIL: room after 3 %', r; end if;
  begin
    insert into public.clients (name) values ('D');
    raise exception 'FAIL: 4th client was added';
  exception when raise_exception then
    if sqlerrm not like '%free trial includes 3 clients%' or sqlerrm not like '%Solo%' or sqlerrm not like '%₱250%' then
      raise exception 'FAIL: message %', sqlerrm;
    end if;
  end;
end $$;
delete from public.clients where name = 'C';
do $$
begin
  insert into public.clients (name) values ('E');
  raise exception 'FAIL: delete freed a slot';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
end $$;
reset role;

-- A prepaid ₱250 quote opens one more client, and stays counted after it is spent on that client.
do $$
declare co uuid := 'e9100000-0000-0000-0000-000000000000'; r jsonb; cl uuid;
begin
  update public.company_billing set quote_credits = 1 where company_id = co;
  r := public.trial_client_room(co);
  if (r->>'room')::int <> 1 then raise exception 'FAIL: credit room %', r; end if;
end $$;
set role authenticated;
insert into public.clients (name) values ('F');
reset role;
do $$
declare co uuid := 'e9100000-0000-0000-0000-000000000000'; r jsonb; cl uuid;
begin
  select id into cl from public.clients where company_id = co and name = 'F';
  update public.company_billing set trial_used = 3 where company_id = co;
  r := public.claim_quote(co, cl, null, false);
  if r->>'counted_as' <> 'credit' then raise exception 'FAIL: credit quote %', r; end if;
  r := public.trial_client_room(co);
  if (r->>'room')::int <> 0 or (r->>'limit')::int <> 4 then raise exception 'FAIL: after credit spent %', r; end if;
end $$;

-- Drafts: 1 per Manila day on the trial with no prepaid quotes; the dry run does not count.
do $$
declare co uuid := 'e9100000-0000-0000-0000-000000000000'; r jsonb;
begin
  r := public.claim_quote(co, null, null, true, true);
  if not (r->>'allowed')::boolean then raise exception 'FAIL: dry-run draft refused %', r; end if;
  r := public.claim_quote(co, null, null, true);
  if r->>'counted_as' <> 'draft' or (r->>'drafts_left_today')::int <> 0 then raise exception 'FAIL: first draft %', r; end if;
  r := public.claim_quote(co, null, null, true, true);
  if (r->>'allowed')::boolean or r->>'reason' not like '%1 draft quote a day%' then raise exception 'FAIL: 2nd draft %', r; end if;
  -- Tomorrow: allowed again.
  update public.company_billing set trial_draft_day = public.manila_today() - 1 where company_id = co;
  r := public.claim_quote(co, null, null, true);
  if r->>'counted_as' <> 'draft' then raise exception 'FAIL: next day draft %', r; end if;
  -- With a prepaid quote: drafts are not limited.
  update public.company_billing set quote_credits = 1 where company_id = co;
  r := public.claim_quote(co, null, null, true);
  if r->>'counted_as' <> 'draft' or r->'drafts_left_today' <> 'null'::jsonb then raise exception 'FAIL: prepaid draft %', r; end if;
  update public.company_billing set quote_credits = 0 where company_id = co;

  -- A trial restart gives 3 new clients and resets the draft count.
  update public.company_billing set trial_until = now() - interval '61 days' where company_id = co;
  if not public.restart_trial_if_due(co) then raise exception 'FAIL: no restart'; end if;
  r := public.trial_client_room(co);
  if (r->>'room')::int <> 3 then raise exception 'FAIL: restart room %', r; end if;
end $$;

-- Solo: no client limit, unlimited drafts.
select set_config('request.jwt.claim.sub', 'e9000000-0000-0000-0000-000000000002', false);
set role authenticated;
insert into public.clients (name) select 'S' || n from generate_series(1, 5) n;
reset role;
do $$
declare co uuid := 'e9200000-0000-0000-0000-000000000000'; r jsonb;
begin
  if public.trial_client_room(co) is not null then raise exception 'FAIL: Solo has a client limit'; end if;
  r := public.claim_quote(co, null, null, true);
  r := public.claim_quote(co, null, null, true);
  if r->>'counted_as' <> 'draft' then raise exception 'FAIL: Solo 2nd draft %', r; end if;
end $$;

-- Team SQL (no signed-in user) is not limited.
select set_config('request.jwt.claim.sub', '', false);
insert into public.clients (company_id, name) select 'e9100000-0000-0000-0000-000000000000', 'X' || n from generate_series(1, 5) n;

select 'trial 3 clients + 1 draft a day OK';
