/**
 * A price list dropped into "Add products from a datasheet" (9 Dec 2026, Billy): instead of holding it, the
 * ARMINO4 team reads its prices for a typed-in supplier, the same read and review as the Suppliers tab upload.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPPLIER_FILES_BUCKET } from './suppliers';

/** Company name without case, spaces, punctuation or "Inc./Corp./Co." endings, for matching suppliers. */
export function supplierKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(inc|incorporated|corp|corporation|co|company|ltd|opc|enterprises?|trading)\b/g, ' ')
    .replace(/\s+/g, '');
}

/** The listed supplier whose name matches the one printed on the price list, or null. */
export function matchSupplier<T extends { name: string }>(printed: string, suppliers: T[]): T | null {
  const k = supplierKey(printed);
  if (k.length < 3) return null;
  return suppliers.find((s) => supplierKey(s.name) === k) ?? suppliers.find((s) => {
    const sk = supplierKey(s.name);
    return sk.length >= 5 && (sk.startsWith(k) || k.startsWith(sk));
  }) ?? null;
}

/** ARMINO4 team: the shared typed-in supplier with this name, added when it isn't in the app yet (migration 82). */
export async function teamAddSupplier(db: SupabaseClient, name: string): Promise<string> {
  const { data, error } = await db.rpc('team_add_supplier', { p_name: name });
  if (error) {
    if (/Could not find the function|does not exist/i.test(error.message)) throw new Error('Paste migration 82 in the SQL Editor first.');
    throw new Error(error.message);
  }
  return data as string;
}

/** An uploaded file back from supplier-files, to read it again as a price list. */
export async function supplierFile(db: SupabaseClient, path: string): Promise<File> {
  const { data, error } = await db.storage.from(SUPPLIER_FILES_BUCKET).download(path);
  if (error || !data) throw new Error(error?.message ?? 'Could not open the file');
  const name = path.split('/').pop()!.replace(/^\d+-/, '');
  return new File([data], name, { type: data.type || (/\.pdf$/i.test(name) ? 'application/pdf' : /\.png$/i.test(name) ? 'image/png' : 'image/jpeg') });
}
