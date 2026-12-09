-- 9 Dec 2026 (Billy): a distributor price list dropped into "Add products from a datasheet" is read as a price
-- list instead of being held. When that distributor is not in the app yet, the ARMINO4 team adds it here as a
-- typed-in shared supplier (no account, listed for every installer), so its prices can be saved (migration 61).
--
--   team_add_supplier(name)  ARMINO4 team only. Returns the id of the shared typed-in supplier with that name
--                            (same name ignoring case, spaces and punctuation), or adds a new one.
-- Re-runnable.

create or replace function public.team_add_supplier(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120);
  v_key text := lower(regexp_replace(coalesce(p_name, ''), '[^A-Za-z0-9]', '', 'g'));
  v_id uuid;
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Only the ARMINO4 team'; end if;
  if length(v_key) < 3 then raise exception 'Type the supplier''s company name'; end if;
  select s.id into v_id from suppliers s
   where s.company_id is null and lower(regexp_replace(s.name, '[^A-Za-z0-9]', '', 'g')) = v_key
   order by s.registered_at nulls first, s.created_at
   limit 1;
  if v_id is not null then
    if not public.is_typed_in_supplier(v_id) then
      raise exception 'This supplier has its own account and keeps its own price list in the app';
    end if;
    return v_id;
  end if;
  insert into suppliers (company_id, name, listed) values (null, v_name, true) returning id into v_id;
  return v_id;
end $$;

revoke all on function public.team_add_supplier(text) from public, anon;
grant execute on function public.team_add_supplier(text) to authenticated;

select exists (select 1 from pg_proc where proname = 'team_add_supplier') as team_add_supplier;
