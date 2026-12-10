-- 10 Dec 2026 (Billy): hide the panels, inverters and batteries that have no datasheet at all. Billy will add
-- them again by uploading their datasheets (Suppliers tab, datasheet-only add).
--
--   catalog_items.status 'retired'  new: hidden from installers (the select policy shows only 'approved'),
--                                   so pickers and save-design no longer offer it. The row is NOT deleted:
--                                   old purchasing lists, quotes and designs keep pointing at it, and its
--                                   supplier prices stay.
--   the 6 items                     Tianneng 5 kWh, Tianneng 16 kWh, GoodWe GW12K-ET, TCL 615 W,
--                                   Dyness PowerBrick Max20, JinKo Tiger Neo 565 W.
--   catalog_same_model              as migration 56, plus: when no product has the same model code, a retired
--                                   product of the same brand whose name holds the code as whole words
--                                   ("JinKo Tiger Neo JKM565N-72HL4-(V) 565 W ..." for "JKM565N-72HL4-(V)").
--                                   So the upload finds the old product instead of making a second one.
--   trigger catalog_items_revive    a retired product that gets a datasheet file is approved again, with
--                                   the same id, engine id and prices.
--   retired_catalog_keys()          engine ids of retired products; the web app drops them from its
--                                   built-in equipment lists after sign-in.
-- Re-runnable.

alter table public.catalog_items drop constraint if exists catalog_items_status_check;
alter table public.catalog_items add constraint catalog_items_status_check
  check (status in ('approved', 'pending', 'rejected', 'retired'));

update public.catalog_items
   set status = 'retired',
       review_note = coalesce(review_note || ' · ', '') || 'Hidden 2026-12-10: no datasheet. Upload its datasheet to bring it back.',
       updated_at = now()
 where company_id is null and status = 'approved' and coalesce(datasheet_path, '') = ''
   and engine_key in ('tianneng-5kwh', 'tianneng-16kwh', 'goodwe-gw12k-et', 'tcl-615', 'dyness-powerbrick-max20', 'jinko-tiger-neo-565');

-- A product name as words: lower case, only letters, digits and spaces, padded with spaces ("JKM565N-72HL4-(V)"
-- -> " jkm565n72hl4v "). With p_drop, that word is taken out of the name too ("TCL-MI615..." without "tcl").
create or replace function public.catalog_name_words(p_name text, p_drop text default null) returns text
language sql immutable set search_path = public as $$
  select ' ' || btrim(regexp_replace(
           case when p_drop is null or p_drop = '' then lower(regexp_replace(coalesce(p_name, ''), '[^a-zA-Z0-9 ]', '', 'g'))
                else replace(lower(regexp_replace(coalesce(p_name, ''), '[^a-zA-Z0-9 ]', '', 'g')), p_drop, '') end,
           '\s+', ' ', 'g')) || ' '
$$;

create or replace function public.catalog_same_model(p_brand text, p_model text, p_except uuid default null)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c.id from catalog_items c
      where c.company_id is null and c.status <> 'rejected' and c.id is distinct from p_except
        and public.catalog_brand_key(c.brand) = public.catalog_brand_key(p_brand)
        and length(public.catalog_model_key(p_brand, p_model)) >= 3
        and public.catalog_model_key(c.brand, c.model) = public.catalog_model_key(p_brand, p_model)
      order by (c.status = 'approved') desc, (c.specs_review = 'checked') desc, c.created_at
      limit 1),
    -- A retired product whose name holds the model code as whole words ("JinKo" vs "Jinko Solar" too;
    -- "PowerBrick Max" does not match "PowerBrick Max20").
    (select c.id from catalog_items c
      where c.company_id is null and c.status = 'retired' and c.id is distinct from p_except
        and (public.catalog_brand_key(c.brand) like public.catalog_brand_key(p_brand) || '%'
             or public.catalog_brand_key(p_brand) like public.catalog_brand_key(c.brand) || '%')
        and length(btrim(public.catalog_name_words(p_model))) >= 6
        and (position(public.catalog_name_words(p_model) in public.catalog_name_words(c.model)) > 0
             or position(public.catalog_name_words(p_model) in public.catalog_name_words(c.model, split_part(lower(c.brand), ' ', 1))) > 0)
      order by c.created_at
      limit 1))
$$;
revoke all on function public.catalog_same_model(text, text, uuid) from public, anon, authenticated;

create or replace function public.catalog_items_revive() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status = 'retired' and new.status = 'retired'
     and coalesce(old.datasheet_path, '') = '' and coalesce(new.datasheet_path, '') <> '' then
    new.status := 'approved';
    new.review_note := coalesce(new.review_note || ' · ', '') || 'Back on '
      || to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD') || ': datasheet uploaded';
  end if;
  return new;
end $$;
drop trigger if exists catalog_items_revive on public.catalog_items;
create trigger catalog_items_revive before update of datasheet_path on public.catalog_items
  for each row execute function public.catalog_items_revive();

create or replace function public.retired_catalog_keys() returns setof text
language sql stable security definer set search_path = public as $$
  select c.engine_key from catalog_items c
   where c.company_id is null and c.status = 'retired' and c.engine_key is not null and public.is_staff()
$$;
revoke all on function public.retired_catalog_keys() from public, anon;
grant execute on function public.retired_catalog_keys() to authenticated;

-- Checks: 6 hidden, the JinKo 565 code finds the hidden product, the keys function exists.
select
  (select count(*) from catalog_items where status = 'retired' and engine_key in
     ('tianneng-5kwh', 'tianneng-16kwh', 'goodwe-gw12k-et', 'tcl-615', 'dyness-powerbrick-max20', 'jinko-tiger-neo-565')) = 6 as six_hidden,
  (select engine_key from catalog_items where id = public.catalog_same_model('Jinko Solar', 'JKM565N-72HL4-(V)')) = 'jinko-tiger-neo-565' as reupload_finds_it,
  public.catalog_same_model('Dyness', 'PowerBrick Max') is distinct from
    (select id from catalog_items where engine_key = 'dyness-powerbrick-max20') as max_not_max20,
  exists (select 1 from pg_proc where proname = 'retired_catalog_keys') as keys_fn;
