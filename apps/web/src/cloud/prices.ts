/**
 * Supplier prices from the database (Billy 2026-12-02: no price list in the website code).
 *
 * Same source and rules as the save-design function: each supplier's latest price per item from the
 * latest_prices view (RLS: owner, engineer and sales; crew and clients get nothing, migration 44),
 * and a company's own price for an item replaces the shared lists for that item.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PriceEntry } from '@armino4/solar-engine';
import { addCatalogSpecs, setOffers } from '../state';

export interface PriceRow {
  catalog_item_id: string;
  price_php: number | string;
  price_date: string;
  valid_until: string | null;
  supplier_name: string;
  company_id: string | null;
  description: string | null;
  min_qty: number | string | null;
}
export interface ItemRow {
  id: string;
  engine_key: string | null;
  brand: string | null;
  model: string | null;
  type?: string;
  specs?: unknown;
}

/** Database rows to the engine's price entries (mirrors supabase/functions/save-design/logic.ts). */
export function offersFromRows(prices: PriceRow[], items: ItemRow[]): PriceEntry[] {
  const keyOfId = new Map(items.filter((i) => i.engine_key).map((i) => [i.id, i.engine_key as string]));
  const modelOf = new Map(items.filter((i) => i.engine_key).map((i) => [i.engine_key as string, [i.brand, i.model].filter(Boolean).join(' ')]));
  const companyKeys = new Set(prices.filter((p) => p.company_id).map((p) => keyOfId.get(p.catalog_item_id)));
  return prices.flatMap((p) => {
    const key = keyOfId.get(p.catalog_item_id);
    if (!key || (companyKeys.has(key) && !p.company_id)) return [];
    const description = p.description || modelOf.get(key) || key;
    return [
      {
        itemId: key,
        description,
        unitPricePhp: Number(p.price_php),
        supplier: p.supplier_name,
        priceDate: p.price_date,
        ...(p.valid_until ? { validUntil: p.valid_until } : {}),
        ...(p.min_qty ? { minQty: Number(p.min_qty) } : {}),
      },
    ];
  });
}

/** All rows in one request (125 prices on 2026-12-02; the API caps a request at 1,000 rows, so say so if reached). */
async function all<T>(db: SupabaseClient, table: string, columns: string): Promise<T[]> {
  const { data, error } = await db.from(table).select(columns).range(0, 4999);
  if (error) throw new Error(`Could not load supplier prices: ${error.message}`);
  if ((data?.length ?? 0) >= 1000) console.warn(`${table}: ${data!.length} rows, check the API row limit`);
  return (data ?? []) as T[];
}

let loading: Promise<number> | null = null;

/**
 * Loads the prices once per sign-in and hands them to the app. Resolves to the number of prices
 * (0 for crew, or before migration 44 for nobody). Call reset() on sign-out.
 */
export function ensurePrices(db: SupabaseClient): Promise<number> {
  loading ??= (async () => {
    const [items, prices] = await Promise.all([
      all<ItemRow>(db, 'catalog_items', 'id, engine_key, brand, model, type, specs'),
      all<PriceRow>(db, 'latest_prices', 'catalog_item_id, price_php, price_date, valid_until, supplier_name, company_id, description, min_qty'),
    ]);
    // Supplier products whose datasheets were read (migration 50) join the equipment lists.
    addCatalogSpecs(items.map((i) => ({ type: i.type ?? '', engine_key: i.engine_key, specs: i.specs })));
    const offers = offersFromRows(prices, items);
    setOffers(offers);
    return offers.length;
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

export function resetPrices(): void {
  loading = null;
  setOffers([]);
}
