-- Migration 90 (2026-12-15): the ARMINO4 team adds a new shared supplier from its price list.
-- Billy had Angel Solar New Energy Corp's price list but no row to put it on: "Upload price list" (migration 61)
-- only works on a typed-in supplier that already exists, and the team had no way to add one.
-- team_add_supplier makes a shared typed-in supplier (no account, listed for every installer), default area
-- Luzon / NCR like the other typed-in lists; the team changes it with "Change area". A name already in the
-- shared list is refused. Re-runnable.

create or replace function public.team_add_supplier(p_name text, p_address text default null, p_contact text default null,
  p_phone text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_id uuid;
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Only the ARMINO4 team adds shared suppliers'; end if;
  if length(v_name) < 2 then raise exception 'Type the supplier''s name.'; end if;
  if length(v_name) > 120 then raise exception 'The supplier''s name is too long (120 letters at most).'; end if;
  if exists (select 1 from suppliers s where s.company_id is null and lower(s.name) = lower(v_name)) then
    raise exception '% is already in the supplier list. Use Upload price list on its row.', v_name;
  end if;
  insert into suppliers (company_id, name, address, contact, phone, listed, island_group, regions_served)
  values (null, v_name, nullif(btrim(left(coalesce(p_address, ''), 300)), ''), nullif(btrim(left(coalesce(p_contact, ''), 200)), ''),
          nullif(btrim(left(coalesce(p_phone, ''), 60)), ''), true, 'luzon', array['NCR'])
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.team_add_supplier(text, text, text, text) from public, anon;
grant execute on function public.team_add_supplier(text, text, text, text) to authenticated;
