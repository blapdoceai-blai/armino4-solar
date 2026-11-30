-- Checks catalog clean-ups made by migrations.
do $$ begin
  if exists (select 1 from public.catalog_items where engine_key like 'foxess-%') then raise exception 'FAIL FoxESS rows removed (migration 15)'; end if;
  raise notice 'ok   FoxESS rows removed (migration 15)';
  if not exists (select 1 from public.catalog_items where company_id is null and engine_key = 'goodwe-hybrid-6k' and specs <> '{}'::jsonb) then raise exception 'FAIL GoodWe 6 kW has specs'; end if;
  raise notice 'ok   GoodWe 6 kW has specs';
end $$;
