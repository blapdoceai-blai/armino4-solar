import type { SupabaseClient } from '@supabase/supabase-js';
import type { EquipmentKind, EquipmentRow } from '../equipment-monitor';

/** ARMINO4 team only (the server refuses everyone else): every shared panel, inverter and battery (migration 85). */
export async function listEquipment(db: SupabaseClient): Promise<EquipmentRow[]> {
  const { data, error } = await db.rpc('list_equipment_monitor');
  if (error) {
    if (/list_equipment_monitor/.test(error.message) && /not find|does not exist/i.test(error.message)) {
      throw new Error('Paste migration85_equipment_monitor.sql in Supabase first.');
    }
    throw new Error(error.message);
  }
  const n = (v: unknown) => (v == null ? 0 : Number(v));
  const s = (v: unknown) => (v == null ? null : String(v));
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    type: r.type as EquipmentKind,
    brand: (r.brand as string) ?? '',
    model: (r.model as string) ?? '',
    engineKey: s(r.engine_key),
    status: (r.status as string) ?? 'approved',
    hiddenNoPrice: !!r.hidden_no_price,
    reviewNote: s(r.review_note),
    datasheetPath: s(r.datasheet_path),
    specsSource: s(r.specs_source),
    specsReview: (r.specs_review as string) ?? 'none',
    tier1: !!r.tier1,
    createdAt: r.created_at as string,
    pricePhp: r.price_php == null ? null : Number(r.price_php),
    priceDate: s(r.price_date),
    priceSupplier: s(r.price_supplier),
    pricedSuppliers: n(r.priced_suppliers),
    otherPrices: n(r.other_prices),
    designs: n(r.designs),
    quotes: n(r.quotes),
    lastQuotedAt: s(r.last_quoted_at),
  }));
}
