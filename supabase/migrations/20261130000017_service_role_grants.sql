-- 30 Nov 2026: "permission denied for table quotes" when making a quote PDF on the hosted project.
-- The edge functions write some tables with the service role (create-quote inserts the quote row),
-- but migration 1 only granted table privileges to authenticated, and this project does not give
-- service_role default privileges on new tables. service_role is server-side only and bypasses RLS.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
