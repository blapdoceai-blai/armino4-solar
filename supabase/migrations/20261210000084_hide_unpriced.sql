-- 10 Dec 2026 (Billy): hide the panels, inverters and batteries that no supplier has priced. Accessories stay
-- (purchasing lists still need them, shown as "buy elsewhere"). Same idea as migration 83: hidden, not deleted.
--
--   catalog_items.hidden_no_price   new flag. Installers do not see a flagged product (select policy), so the
--                                   pickers and save-design skip it. The ARMINO4 team and suppliers still see it
--                                   (their lists show approved products), so a price list upload or a typed
--                                   supplier price can find and price it.
--   the 35 items                    every shared panel, inverter and battery with no current price (out of stock
--                                   does not count), approved or retired (migration 83 items too, so a datasheet
--                                   upload alone does not show an unpriced product).
--   new products                    a shared panel, inverter or battery added later (datasheet upload) starts
--                                   hidden until it has a price.
--   trigger supplier_prices_unhide  the first price saved for a product (not out of stock) clears the flag:
--                                   the product shows again with the same id, engine id and history.
--   retired_catalog_keys()          also returns the flagged products, so the web app drops them from its
--                                   built-in equipment lists after sign-in.
-- Re-runnable. Needs migration 83 first.

alter table public.catalog_items add column if not exists hidden_no_price boolean not null default false;
comment on column public.catalog_items.hidden_no_price is
  'Shared panel/inverter/battery with no supplier price: hidden from installers until a price is saved (migration 84).';

update public.catalog_items c
   set hidden_no_price = true,
       review_note = coalesce(c.review_note || ' · ', '') || 'Hidden 2026-12-10: no price. A supplier price brings it back.',
       updated_at = now()
 where c.company_id is null and c.type in ('panel', 'inverter', 'battery') and c.status in ('approved', 'retired')
   and not c.hidden_no_price
   and not exists (select 1 from supplier_prices p where p.catalog_item_id = c.id and p.stock is distinct from 'out_of_stock');

-- Installers see approved products that are not waiting for a price (migration 34 policy plus the flag).
drop policy if exists catalog_items_select on public.catalog_items;
create policy catalog_items_select on public.catalog_items for select to authenticated
  using ((company_id is null or company_id = public.current_company_id()) and public.is_staff() and status = 'approved'
         and not hidden_no_price);

-- New shared equipment starts hidden until priced.
create or replace function public.catalog_items_new_unpriced() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.company_id is null and new.type in ('panel', 'inverter', 'battery') then
    new.hidden_no_price := true;
  end if;
  return new;
end $$;
drop trigger if exists catalog_items_new_unpriced on public.catalog_items;
create trigger catalog_items_new_unpriced before insert on public.catalog_items
  for each row execute function public.catalog_items_new_unpriced();

-- A price (not out of stock) shows the product again.
create or replace function public.supplier_prices_unhide() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stock is distinct from 'out_of_stock' then
    update catalog_items c
       set hidden_no_price = false,
           review_note = coalesce(c.review_note || ' · ', '') || 'Priced on '
             || to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD') || ': shown again',
           updated_at = now()
     where c.id = new.catalog_item_id and c.hidden_no_price;
  end if;
  return new;
end $$;
drop trigger if exists supplier_prices_unhide on public.supplier_prices;
create trigger supplier_prices_unhide after insert or update of stock on public.supplier_prices
  for each row execute function public.supplier_prices_unhide();

create or replace function public.retired_catalog_keys() returns setof text
language sql stable security definer set search_path = public as $$
  select c.engine_key from catalog_items c
   where c.company_id is null and (c.status = 'retired' or c.hidden_no_price) and c.engine_key is not null and public.is_staff()
$$;
revoke all on function public.retired_catalog_keys() from public, anon;
grant execute on function public.retired_catalog_keys() to authenticated;

-- Checks: 35 approved products hidden for no price; every shown panel/inverter/battery has a price; triggers exist.
select
  (select count(*) from catalog_items where hidden_no_price and status = 'approved') = 35 as hidden_35,
  not exists (select 1 from catalog_items c where c.company_id is null and c.type in ('panel', 'inverter', 'battery')
                and c.status = 'approved' and not c.hidden_no_price
                and not exists (select 1 from supplier_prices p where p.catalog_item_id = c.id and p.stock is distinct from 'out_of_stock')) as all_shown_priced,
  exists (select 1 from pg_trigger where tgname = 'supplier_prices_unhide') as unhide_trigger,
  exists (select 1 from pg_trigger where tgname = 'catalog_items_new_unpriced') as new_hidden_trigger;
