-- 30 Nov 2026: Billy asked to remove FoxESS from the system. The EP6 datasheet shows a 192 V
-- high-voltage battery, and no inverter in the app takes high-voltage batteries.
-- Deletes the shared FoxESS catalog rows (their supplier prices go with them by cascade).
-- A row that a saved design or BOM line already points at is kept but marked avoid instead.
update public.catalog_items c set avoid = true
  where c.company_id is null and c.engine_key in ('foxess-5.76', 'foxess-11.52')
    and (exists (select 1 from public.designs d where d.battery_id = c.id)
      or exists (select 1 from public.bom_lines b where b.catalog_item_id = c.id));
delete from public.catalog_items c
  where c.company_id is null and c.engine_key in ('foxess-5.76', 'foxess-11.52') and c.avoid = false;
