-- Checks catalog clean-ups made by migrations.
do $$ begin
  if exists (select 1 from public.catalog_items where engine_key like 'foxess-%') then raise exception 'FAIL FoxESS rows removed (migration 15)'; end if;
  raise notice 'ok   FoxESS rows removed (migration 15)';
  if not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'goodwe-hybrid-6k' and specs <> '{}'::jsonb) then raise exception 'FAIL GoodWe 6 kW has specs'; end if;
  raise notice 'ok   GoodWe 6 kW has specs';
end $$;
do $$ begin
  if (select count(*) from public.catalog_items where company_id is null and engine_key like 'deye-sun-%-sg05lp1') <> 3 then raise exception 'FAIL Deye hybrids added (migration 16)'; end if;
  raise notice 'ok   Deye hybrids added (migration 16)';
end $$;
do $$ begin
  if (select count(*) from public.catalog_items where company_id is null and engine_key like 'deye-sun-1_k-sg01lp1' and (specs->>'mpptCount')::int = 3) <> 3 then raise exception 'FAIL Deye 12-16 kW hybrids added (migration 18)'; end if;
  raise notice 'ok   Deye 12-16 kW hybrids added (migration 18)';
end $$;
do $$ begin
  if not exists (select 1 from public.catalog_items where company_id is null and type = 'panel' and engine_key = 'jinko-tiger-neo-590' and (specs->>'watts')::int = 590) then raise exception 'FAIL JinKo 590 W added (migration 19)'; end if;
  raise notice 'ok   JinKo 590 W added (migration 19)';
end $$;
