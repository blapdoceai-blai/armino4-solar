/**
 * Supplier prices from the database (Billy 2026-12-02: no price list in the website code).
 *
 * Same source and rules as the save-design function: each supplier's latest price per item from the
 * latest_prices view (RLS: owner, engineer and sales; crew and clients get nothing, migration 44),
 * and a company's own price for an item replaces the shared lists for that item.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PriceEntry, SupplierArea } from '@armino4/solar-engine';
import { addCatalogSpecs, removeRetired, setOffers } from '../state';

export interface PriceRow {
  catalog_item_id: string;
  price_php: number | string;
  price_date: string;
  valid_until: string | null;
  supplier_name: string;
  company_id: string | null;
  description: string | null;
  min_qty: number | string | null;
  /** Where the supplier delivers (migration 62); absent before it. */
  supplier_island?: string | null;
  supplier_regions?: string[] | null;
  supplier_nationwide?: boolean | null;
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
        ...(p.supplier_island !== undefined || p.supplier_nationwide !== undefined
          ? { area: { island: (p.supplier_island as SupplierArea['island']) ?? null, regions: p.supplier_regions ?? [], nationwide: p.supplier_nationwide === true } }
          : {}),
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

const PRICE_COLUMNS = 'catalog_item_id, price_php, price_date, valid_until, supplier_name, company_id, description, min_qty';

let loading: Promise<number> | null = null;
/** What the sign-in load returned: kept so a client's prices can be swapped in and out (migration 77). */
let baseItems: ItemRow[] = [];
let baseRows: PriceRow[] = [];
let clientShown: string | null = null;

/**
 * Loads the prices once per sign-in and hands them to the app. Resolves to the number of prices
 * (0 for crew, or before migration 44 for nobody). Call reset() on sign-out.
 */
export function ensurePrices(db: SupabaseClient): Promise<number> {
  loading ??= (async () => {
    const [items, prices, retired] = await Promise.all([
      all<ItemRow>(db, 'catalog_items', 'id, engine_key, brand, model, type, specs'),
      // Supplier areas (migration 62); before it, the prices without them (every supplier counts).
      all<PriceRow>(db, 'latest_prices', `${PRICE_COLUMNS}, supplier_island, supplier_regions, supplier_nationwide`).catch(() =>
        all<PriceRow>(db, 'latest_prices', PRICE_COLUMNS),
      ),
      // Hidden products (migration 83 no datasheet, 84 no price, 87 only old prices); before 83 the RPC is missing and nothing is hidden.
      db.rpc('retired_catalog_keys').then((r) => (r.error ? [] : ((r.data ?? []) as unknown[]).filter((k): k is string => typeof k === 'string'))),
    ]);
    removeRetired(retired);
    // Supplier products whose datasheets were read (migration 50) join the equipment lists, except the hidden ones
    // (migration 87: products whose every price is older than the company's limit are still readable, not shown).
    const hidden = new Set(retired);
    addCatalogSpecs(
      items.filter((i) => !i.engine_key || !hidden.has(i.engine_key)).map((i) => ({ type: i.type ?? '', engine_key: i.engine_key, specs: i.specs })),
    );
    baseItems = items;
    baseRows = prices;
    clientShown = null;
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
  baseItems = [];
  baseRows = [];
  clientShown = null;
  setOffers([]);
}

/**
 * Migration 77 (8 Dec 2026): without a plan, the shared supplier prices reach the browser only for a client
 * whose purchasing list is open (public.client_prices). Locked clients, and no client, use the sign-in load
 * (with a plan: every price; without: only the company's own typed-in prices). Resolves to true when this
 * client's prices are in use. Call after ensurePrices.
 */
export async function applyClientPrices(db: SupabaseClient, clientId: string | null, open: boolean): Promise<boolean> {
  if (loading) await loading;
  if (clientId && open) {
    const { data, error } = await db.rpc('client_prices', { p_client: clientId });
    if (!error) {
      clientShown = clientId;
      setOffers(offersFromRows((data ?? []) as PriceRow[], baseItems));
      return true;
    }
  }
  if (clientShown !== null) {
    clientShown = null;
    setOffers(offersFromRows(baseRows, baseItems));
  }
  return false;
}
