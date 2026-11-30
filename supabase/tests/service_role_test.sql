-- The edge functions use the service role for server-side writes (create-quote inserts into quotes).
set role service_role;
do $$ begin
  perform 1 from public.quotes limit 1;
  perform 1 from public.catalog_items limit 1;
  perform 1 from public.latest_prices limit 1;
  if not has_table_privilege('service_role', 'public.quotes', 'insert') then raise exception 'FAIL service_role can insert quotes'; end if;
  raise notice 'ok   service_role can read and insert quotes (migration 17)';
end $$;
reset role;
