/**
 * Typed-in equipment (migration 89, Billy 13 Dec 2026): installers add a panel, inverter or battery by typing it,
 * with price, supplier name and address. See typed-equipment.ts for the form rules.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { listedQueryTokens } from '../listed-check';
import type { TypedKind } from '../typed-equipment';
import { uploadFile } from './storageUpload';
import { SUPPLIER_FILES_BUCKET, datasheetProblem, safeFileName } from './suppliers';

const call = async <T>(db: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    if (/Could not find the function|does not exist/i.test(error.message))
      throw new Error('Not ready yet: the ARMINO4 team still has to switch this on (migration 89).');
    throw new Error(error.message);
  }
  return data as T;
};

export interface FoundEquipment {
  id: string;
  type: TypedKind;
  name: string;
  /** The company's own typed product (else a listed one). */
  mine: boolean;
  /** Has every spec the safety checks need. */
  specsOk: boolean;
  specsReview: string;
  myPrice: number | null;
  mySupplier: string | null;
  myPriceDate: string | null;
  exact: boolean;
}

export async function findEquipment(db: SupabaseClient, type: TypedKind, query: string): Promise<FoundEquipment[]> {
  const tokens = listedQueryTokens(query);
  if (!tokens.length) return [];
  const rows = await call<Record<string, unknown>[]>(db, 'typed_equipment_find', { p_type: type, p_tokens: tokens });
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    type: r.type as TypedKind,
    name: r.name as string,
    mine: r.mine === true,
    specsOk: r.specs_ok === true,
    specsReview: (r.specs_review as string) ?? 'none',
    myPrice: r.my_price == null ? null : Number(r.my_price),
    mySupplier: (r.my_supplier as string | null) ?? null,
    myPriceDate: (r.my_price_date as string | null) ?? null,
    exact: r.exact === true,
  }));
}

export interface TypedSave {
  /** A product picked from the list; else type/brand/model/specs for a new one. */
  itemId?: string | null;
  type?: TypedKind;
  brand?: string;
  model?: string;
  specs?: Record<string, unknown> | null;
  price: number;
  supplier: string;
  address: string;
}

export async function saveTypedEquipment(db: SupabaseClient, s: TypedSave): Promise<{ itemId: string; name: string; action: string }> {
  const rows = await call<Record<string, unknown>[]>(db, 'add_typed_equipment', {
    p_item: s.itemId ?? null,
    p_type: s.type ?? null,
    p_brand: s.brand ?? null,
    p_model: s.model ?? null,
    p_specs: s.specs ?? null,
    p_price: s.price,
    p_supplier: s.supplier,
    p_address: s.address,
  });
  const r = rows?.[0];
  if (!r) throw new Error('Nothing was saved. Try again.');
  return {
    itemId: r.item_id as string,
    name: r.name as string,
    action: r.action as string,
  };
}

export interface TypedItem {
  id: string;
  type: TypedKind;
  name: string;
  specsReview: string;
  hasDatasheet: boolean;
  datasheetPath: string | null;
  pricePhp: number | null;
  priceDate: string | null;
  supplierName: string | null;
  supplierAddress: string | null;
}

export async function listTypedEquipment(db: SupabaseClient): Promise<TypedItem[]> {
  const rows = await call<Record<string, unknown>[]>(db, 'typed_equipment_list');
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    type: r.type as TypedKind,
    name: r.name as string,
    specsReview: (r.specs_review as string) ?? 'none',
    hasDatasheet: r.has_datasheet === true,
    datasheetPath: (r.datasheet_path as string | null) ?? null,
    pricePhp: r.price_php == null ? null : Number(r.price_php),
    priceDate: (r.price_date as string | null) ?? null,
    supplierName: (r.supplier_name as string | null) ?? null,
    supplierAddress: (r.supplier_address as string | null) ?? null,
  }));
}

/** The datasheet that follows: uploaded to supplier-files/installer-<company>/ and linked to the typed product. */
export async function attachTypedDatasheet(db: SupabaseClient, companyId: string, itemId: string, file: File): Promise<void> {
  const bad = datasheetProblem(file);
  if (bad) throw new Error(bad);
  const path = `installer-${companyId}/${Date.now()}-${safeFileName(file.name)}`;
  const up = await uploadFile(db, SUPPLIER_FILES_BUCKET, path, file, file.type);
  if (up.error) throw new Error(up.error.message);
  await call(db, 'attach_typed_datasheet', { p_item: itemId, p_path: path });
}

export interface TypedQueueRow {
  id: string;
  type: TypedKind;
  name: string;
  companyName: string;
  datasheetPath: string | null;
  createdAt: string;
}

/** ARMINO4 team: installers' typed products, those with a datasheet first. */
export async function typedEquipmentQueue(db: SupabaseClient): Promise<TypedQueueRow[]> {
  const rows = await call<Record<string, unknown>[]>(db, 'typed_equipment_queue');
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    type: r.type as TypedKind,
    name: r.name as string,
    companyName: r.company_name as string,
    datasheetPath: (r.datasheet_path as string | null) ?? null,
    createdAt: r.created_at as string,
  }));
}
