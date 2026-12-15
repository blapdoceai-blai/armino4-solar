/**
 * Supplier accounts (migration 34). Installers send a link (/supplier/<token>); the supplier signs up,
 * registers its company and keeps its price list current. Every read and write goes through database
 * functions that keep suppliers away from installers' data and dealer prices away from other installers.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { ISLAND_GROUPS, type IslandGroup } from '@armino4/solar-engine';
import { uploadFile } from './storageUpload';
import { listedQueryTokens, listedRow, type ListedProduct } from '../listed-check';

export const SUPPLIER_FILES_BUCKET = 'supplier-files';
export const SUPPLIER_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const VAT = 0.12;

export type CatalogType = 'panel' | 'inverter' | 'battery' | 'mounting' | 'cable' | 'protection' | 'other';
export const CATALOG_TYPES: { id: CatalogType; name: string }[] = [
  { id: 'panel', name: 'Panels' },
  { id: 'inverter', name: 'Inverters' },
  { id: 'battery', name: 'Batteries' },
  { id: 'mounting', name: 'Mounting' },
  { id: 'cable', name: 'Cables and connectors' },
  { id: 'protection', name: 'Breakers and protection' },
  { id: 'other', name: 'Other' },
];

export type Stock = 'in_stock' | 'low' | 'out_of_stock' | 'on_order';
export const STOCK: { id: Stock; name: string }[] = [
  { id: 'in_stock', name: 'In stock' },
  { id: 'low', name: 'Low stock' },
  { id: 'on_order', name: 'On order' },
  { id: 'out_of_stock', name: 'Out of stock' },
];
export const stockName = (s: string | null | undefined) => STOCK.find((x) => x.id === s)?.name ?? 'In stock';

// ---------------------------------------------------------------- links

const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
const PENDING_KEY = 'armino4.supplierToken';

/** The token in /supplier/<token>, or null. */
export function supplierToken(pathname: string): string | null {
  const m = /^\/supplier\/([^/?#]+)\/?$/i.exec(pathname);
  return m && TOKEN_RE.test(m[1]!) ? m[1]! : null;
}

export const supplierLink = (origin: string, token: string) => `${origin.replace(/\/+$/, '')}/supplier/${token}`;

/** Keeps the link's token across sign-up (and the email link, if one is still sent, lands on the home page). */
export function rememberSupplierToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(PENDING_KEY, token);
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* private window: the supplier opens the link again after confirming */
  }
}
export function pendingSupplierToken(): string | null {
  try {
    const t = localStorage.getItem(PENDING_KEY);
    return t && TOKEN_RE.test(t) ? t : null;
  } catch {
    return null;
  }
}

/** The message an installer sends a supplier (Messenger, Viber, SMS or email). */
export function supplierInviteMessage(company: string, link: string, expiresAt: string): string {
  const until = new Date(expiresAt).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    `Hi! ${company} uses ARMINO4 Solar Edition for solar designs and quotes. Please put your price list there so our quotes use your latest prices:\n` +
    `${link}\n` +
    `Sign up, register your company, then type your prices (VAT in or out), stock and validity. It's free for suppliers. ` +
    `We never see your other customers, and you never see our clients. The link works once, until ${until}.`
  );
}

// ---------------------------------------------------------------- prices

/** VAT-inclusive price, as quotes use it (Billy 2026-11-30: VAT-adjusted). */
export const withVat = (price: number, vatIncluded: boolean) => Math.round((vatIncluded ? price : price * (1 + VAT)) * 100) / 100;

/** Today in Manila, YYYY-MM-DD. */
export const manilaToday = (now = Date.now()) => new Date(now + 8 * 3600_000).toISOString().slice(0, 10);

/** True when a valid-until date has passed (Manila). */
export const isExpired = (validUntil: string | null | undefined, today = manilaToday()) => !!validUntil && validUntil < today;

/** Days since a date (Manila); null when no date. */
export function daysOld(date: string | null | undefined, today = manilaToday()): number | null {
  if (!date) return null;
  return Math.round((Date.parse(today) - Date.parse(date.slice(0, 10))) / 86_400_000);
}

/** Short status for an installer looking at a supplier's prices. */
export function freshness(s: { latestPriceDate: string | null; expiredCount: number; priceCount: number }, today = manilaToday()): { ok: boolean; text: string } {
  if (!s.priceCount) return { ok: false, text: 'No prices yet' };
  const age = daysOld(s.latestPriceDate, today);
  if (s.expiredCount) return { ok: false, text: `${s.expiredCount} price${s.expiredCount === 1 ? '' : 's'} past valid-until` };
  if (age != null && age > 60) return { ok: false, text: `Prices ${age} days old` };
  return { ok: true, text: 'Current' };
}

// ---------------------------------------------------------------- calls

const rpc = async <T>(db: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    if (/Could not find the function|does not exist/i.test(error.message)) throw new Error('Run the supplier accounts migration (34) first.');
    throw new Error(error.message);
  }
  return data as T;
};

export interface InstallerSupplier {
  id: string;
  name: string;
  address: string | null;
  contact: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  /** Signed up in the app and keeps its own list. */
  registered: boolean;
  /** Shown to every installer (the ARMINO4 team approved it). */
  listed: boolean;
  /** This installer invited it. */
  linked: boolean;
  /** The installer's own private supplier. */
  own: boolean;
  priceCount: number;
  dealerCount: number;
  latestPriceDate: string | null;
  expiredCount: number;
  pricesUpdatedAt: string | null;
}

export async function installerSuppliers(db: SupabaseClient): Promise<InstallerSupplier[]> {
  const rows = await rpc<Record<string, unknown>[]>(db, 'installer_suppliers');
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    address: (r.address as string | null) ?? null,
    contact: (r.contact as string | null) ?? null,
    phone: (r.phone as string | null) ?? null,
    email: (r.email as string | null) ?? null,
    website: (r.website as string | null) ?? null,
    registered: !!r.registered,
    listed: !!r.listed,
    linked: !!r.linked,
    own: !!r.own,
    priceCount: Number(r.price_count ?? 0),
    dealerCount: Number(r.dealer_count ?? 0),
    latestPriceDate: (r.latest_price_date as string | null) ?? null,
    expiredCount: Number(r.expired_count ?? 0),
    pricesUpdatedAt: (r.prices_updated_at as string | null) ?? null,
  }));
}

export interface SupplierInvite {
  id: string;
  token: string;
  note: string | null;
  createdAt: string;
  expiresAt: string;
}

export async function listSupplierInvites(db: SupabaseClient): Promise<SupplierInvite[]> {
  const { data, error } = await db
    .from('supplier_invites')
    .select('id, token, note, created_at, expires_at')
    .is('accepted_at', null)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) {
    if (/supplier_invites/.test(error.message)) return [];
    throw new Error(error.message);
  }
  return (data ?? []).map((r) => ({ id: r.id, token: r.token, note: r.note, createdAt: r.created_at, expiresAt: r.expires_at }));
}

export async function inviteSupplier(db: SupabaseClient, note: string): Promise<SupplierInvite> {
  const rows = await rpc<{ id: string; token: string; expires_at: string }[]>(db, 'invite_supplier', { p_note: note.trim() || null });
  const r = rows?.[0];
  if (!r) throw new Error('No link was made');
  return { id: r.id, token: r.token, note: note.trim() || null, createdAt: new Date().toISOString(), expiresAt: r.expires_at };
}
export const revokeSupplierInvite = (db: SupabaseClient, id: string) => rpc<void>(db, 'revoke_supplier_invite', { p_id: id });

// ---------------------------------------------------------------- supplier side

export interface InviteInfo {
  companyName: string;
  status: 'open' | 'used' | 'expired' | 'cancelled';
  expiresAt: string;
}

export async function supplierInviteInfo(db: SupabaseClient, token: string): Promise<InviteInfo | null> {
  const rows = await rpc<{ company_name: string; status: InviteInfo['status']; expires_at: string }[]>(db, 'supplier_invite_info', { p_token: token });
  const r = rows?.[0];
  return r ? { companyName: r.company_name, status: r.status, expiresAt: r.expires_at } : null;
}

export interface SupplierDetails {
  name: string;
  address: string;
  contact: string;
  phone: string;
  email: string;
  tin: string;
  website: string;
  fullName: string;
}

export interface MySupplier extends SupplierDetails {
  id: string;
  listed: boolean;
  registeredAt: string | null;
  pricesUpdatedAt: string | null;
  linked: { id: string; name: string }[];
}

const str = (x: unknown) => (typeof x === 'string' ? x : '');

/** The signed-in supplier account, or null (an installer, or no account yet). Null before migration 34. */
export async function mySupplier(db: SupabaseClient): Promise<MySupplier | null> {
  const { data, error } = await db.rpc('my_supplier');
  if (error) return null;
  const r = (data as Record<string, unknown>[] | null)?.[0];
  if (!r) return null;
  return {
    id: r.id as string,
    name: str(r.name),
    address: str(r.address),
    contact: str(r.contact),
    phone: str(r.phone),
    email: str(r.email),
    tin: str(r.tin),
    website: str(r.website),
    fullName: str(r.full_name),
    listed: !!r.listed,
    registeredAt: (r.registered_at as string | null) ?? null,
    pricesUpdatedAt: (r.prices_updated_at as string | null) ?? null,
    linked: Array.isArray(r.linked) ? (r.linked as { id: string; name: string }[]) : [],
  };
}

export const registerSupplier = (db: SupabaseClient, token: string, d: SupplierDetails) =>
  rpc<string>(db, 'register_supplier', {
    p_token: token,
    p_name: d.name,
    p_full_name: d.fullName,
    p_address: d.address,
    p_contact: d.contact,
    p_phone: d.phone,
    p_email: d.email,
    p_tin: d.tin,
    p_website: d.website,
  });
export const acceptSupplierLink = (db: SupabaseClient, token: string) => rpc<string>(db, 'accept_supplier_link', { p_token: token });
export const updateMySupplier = (db: SupabaseClient, d: SupplierDetails) =>
  rpc<void>(db, 'update_my_supplier', {
    p_name: d.name,
    p_address: d.address,
    p_contact: d.contact,
    p_phone: d.phone,
    p_email: d.email,
    p_tin: d.tin,
    p_website: d.website,
    p_full_name: d.fullName,
  });

export interface CatalogEntry {
  id: string;
  type: CatalogType;
  brand: string;
  model: string;
  status: 'approved' | 'pending' | 'rejected';
  reviewNote: string | null;
  hasSpecs: boolean;
  datasheetPath: string | null;
}

export async function supplierCatalog(db: SupabaseClient): Promise<CatalogEntry[]> {
  const rows = await rpc<Record<string, unknown>[]>(db, 'supplier_catalog');
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    type: r.type as CatalogType,
    brand: str(r.brand),
    model: str(r.model),
    status: r.status as CatalogEntry['status'],
    reviewNote: (r.review_note as string | null) ?? null,
    hasSpecs: !!r.has_specs,
    datasheetPath: (r.datasheet_path as string | null) ?? null,
  }));
}

export interface MyPrice {
  itemId: string;
  /** Dealer price for one installer; null = the public price. */
  forCompanyId: string | null;
  pricePhp: number;
  enteredPrice: number;
  vatIncluded: boolean;
  minQty: number | null;
  stock: Stock;
  priceDate: string;
  validUntil: string | null;
  description: string | null;
}

export async function mySupplierPrices(db: SupabaseClient): Promise<MyPrice[]> {
  return toMyPrices(await rpc<Record<string, unknown>[]>(db, 'my_supplier_prices'));
}

/** ARMINO4 team: a typed-in supplier's current shared prices (migration 61). */
export async function teamSupplierPrices(db: SupabaseClient, supplierId: string): Promise<MyPrice[]> {
  return toMyPrices(await rpc<Record<string, unknown>[]>(db, 'team_supplier_prices', { p_supplier: supplierId }));
}

function toMyPrices(rows: Record<string, unknown>[] | null): MyPrice[] {
  return (rows ?? []).map((r) => ({
    itemId: r.catalog_item_id as string,
    forCompanyId: (r.for_company_id as string | null) ?? null,
    pricePhp: Number(r.price_php),
    enteredPrice: Number(r.entered_price ?? r.price_php),
    vatIncluded: r.vat_included == null ? true : !!r.vat_included,
    minQty: r.min_qty == null ? null : Number(r.min_qty),
    stock: ((r.stock as Stock | null) ?? 'in_stock') as Stock,
    priceDate: str(r.price_date),
    validUntil: (r.valid_until as string | null) ?? null,
    description: (r.description as string | null) ?? null,
  }));
}

export interface PriceInput {
  itemId: string;
  forCompanyId: string | null;
  price: number;
  vatIncluded: boolean;
  minQty: number | null;
  stock: Stock;
  priceDate: string;
  validUntil: string | null;
  description: string;
}

/** Checks a price row before saving; returns the problem, or null. */
export function priceProblem(p: Pick<PriceInput, 'price' | 'minQty' | 'priceDate' | 'validUntil'>, today = manilaToday()): string | null {
  if (!Number.isFinite(p.price) || p.price <= 0) return 'Enter a price above zero.';
  if (p.price > 10_000_000) return 'That price looks too high.';
  if (p.minQty != null && (!Number.isInteger(p.minQty) || p.minQty < 1)) return 'Minimum order must be a whole number, 1 or more.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.priceDate)) return 'Set the price date.';
  if (p.priceDate > today) return 'The price date cannot be in the future.';
  if (p.validUntil && p.validUntil < p.priceDate) return 'Valid-until must be on or after the price date.';
  return null;
}

export const saveMyPrice = (db: SupabaseClient, p: PriceInput) =>
  rpc<void>(db, 'save_my_price', {
    p_item: p.itemId,
    p_for_company: p.forCompanyId,
    p_price: p.price,
    p_vat_included: p.vatIncluded,
    p_min_qty: p.minQty,
    p_stock: p.stock,
    p_price_date: p.priceDate,
    p_valid_until: p.validUntil,
    p_description: p.description.trim() || null,
  });
/** ARMINO4 team: saves a price from an uploaded list as a typed-in supplier's shared price (migration 61). */
export const teamSaveSupplierPrice = (db: SupabaseClient, supplierId: string, p: PriceInput) =>
  rpc<void>(db, 'team_save_supplier_price', {
    p_supplier: supplierId,
    p_item: p.itemId,
    p_price: p.price,
    p_vat_included: p.vatIncluded,
    p_min_qty: p.minQty,
    p_stock: p.stock,
    p_price_date: p.priceDate,
    p_valid_until: p.validUntil,
    p_description: p.description.trim() || null,
  });
export const removeMyPrice = (db: SupabaseClient, itemId: string, forCompanyId: string | null) =>
  rpc<void>(db, 'remove_my_price', { p_item: itemId, p_for_company: forCompanyId });

/** Checks a datasheet file before upload; returns the problem, or null. */
export function datasheetProblem(f: { type: string; size: number }): string | null {
  if (!['application/pdf', 'image/png', 'image/jpeg'].includes(f.type)) return 'Use a PDF, PNG or JPG file.';
  if (f.size > SUPPLIER_FILE_MAX_BYTES) return 'The file must be 10 MB or smaller.';
  return null;
}

/** Safe file name for storage: letters, digits, dot, dash. */
export const safeFileName = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(-80) || 'datasheet';

/**
 * A product already in the list (migration 56): the same model code, or a product using the same datasheet
 * file. Same model = adding is refused; same file = a warning (one series sheet covers several models).
 */
export interface DuplicateProduct {
  id: string;
  type: CatalogType;
  name: string;
  status: 'approved' | 'pending' | 'rejected';
  specsReview: 'none' | 'unverified' | 'checked';
  /** series = a series name already split into one product per model (migration 57). */
  match: 'model' | 'file' | 'series';
}

export async function findDuplicates(db: SupabaseClient, brand: string, model: string, datasheetPath: string | null = null): Promise<DuplicateProduct[]> {
  const rows = await rpc<Record<string, unknown>[]>(db, 'find_duplicate_products', { p_brand: brand.trim(), p_model: model.trim(), p_datasheet_path: datasheetPath });
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    type: r.type as CatalogType,
    name: String(r.name ?? ''),
    status: r.status as DuplicateProduct['status'],
    specsReview: r.specs_review as DuplicateProduct['specsReview'],
    match: r.match as DuplicateProduct['match'],
  }));
}

/** The uploaded datasheet is the same file another product already uses; nothing was added. */
export class SameDatasheetError extends Error {
  constructor(public readonly products: DuplicateProduct[]) {
    super(`This datasheet is already uploaded for ${products.map((p) => p.name).join(', ')}.`);
  }
}

/** One line per duplicate for the add forms. */
export function duplicateText(d: DuplicateProduct): string {
  const state = d.status === 'pending' ? ' (waiting for the ARMINO4 team)' : d.specsReview === 'checked' ? ' (specs checked)' : '';
  return `${d.name}${state}`;
}

/**
 * Uploads the datasheet and, unless `allowSameFile`, stops with SameDatasheetError (upload removed) when the
 * same file is already used by another product.
 */
export async function uploadCheckedDatasheet(
  db: SupabaseClient,
  folder: string,
  file: File,
  who: { brand: string; model: string; except?: string },
  allowSameFile: boolean,
): Promise<string> {
  const bad = datasheetProblem(file);
  if (bad) throw new Error(bad);
  const path = `${folder}/${Date.now()}-${safeFileName(file.name)}`;
  const up = await uploadFile(db, SUPPLIER_FILES_BUCKET, path, file, file.type);
  if (up.error) throw new Error(up.error.message);
  if (!allowSameFile) {
    const same = (await findDuplicates(db, who.brand, who.model, path).catch(() => [])).filter((d) => d.match === 'file' && d.id !== who.except);
    if (same.length) {
      await db.storage.from(SUPPLIER_FILES_BUCKET).remove([path]);
      throw new SameDatasheetError(same);
    }
  }
  return path;
}

export async function submitProduct(
  db: SupabaseClient,
  supplierId: string,
  p: { type: CatalogType; brand: string; model: string; note: string },
  file: File | null,
  allowSameFile = false,
): Promise<string> {
  const path = file ? await uploadCheckedDatasheet(db, supplierId, file, p, allowSameFile) : null;
  try {
    return await rpc<string>(db, 'submit_supplier_product', { p_type: p.type, p_brand: p.brand, p_model: p.model, p_datasheet_path: path, p_note: p.note.trim() || null });
  } catch (e) {
    if (path) await db.storage.from(SUPPLIER_FILES_BUCKET).remove([path]);
    throw e;
  }
}

/** A short-lived link to open a supplier file (the bucket is private). */
export async function supplierFileUrl(db: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await db.storage.from(SUPPLIER_FILES_BUCKET).createSignedUrl(path, 600);
  if (error || !data) throw new Error(error?.message ?? 'Could not open the file');
  return data.signedUrl;
}

// ---------------------------------------------------------------- ARMINO4 team review

export const isPlatformAdmin = async (db: SupabaseClient): Promise<boolean> => {
  const { data, error } = await db.rpc('is_platform_admin');
  return !error && data === true;
};

export interface AdminSupplier {
  id: string;
  name: string;
  address: string | null;
  contact: string | null;
  phone: string | null;
  email: string | null;
  tin: string | null;
  registeredAt: string | null;
  listed: boolean;
  linkedCompanies: number;
  priceCount: number;
}

export async function adminSuppliers(db: SupabaseClient): Promise<AdminSupplier[]> {
  const rows = await rpc<Record<string, unknown>[]>(db, 'admin_suppliers');
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    name: str(r.name),
    address: (r.address as string | null) ?? null,
    contact: (r.contact as string | null) ?? null,
    phone: (r.phone as string | null) ?? null,
    email: (r.email as string | null) ?? null,
    tin: (r.tin as string | null) ?? null,
    registeredAt: (r.registered_at as string | null) ?? null,
    listed: !!r.listed,
    linkedCompanies: Number(r.linked_companies ?? 0),
    priceCount: Number(r.price_count ?? 0),
  }));
}
/** ARMINO4 team: add a new shared typed-in supplier (migration 90), then upload its price list on its row. */
export async function teamAddSupplier(db: SupabaseClient, name: string, address: string, contact: string, phone: string): Promise<string> {
  const { data, error } = await db.rpc('team_add_supplier', { p_name: name, p_address: address, p_contact: contact, p_phone: phone });
  if (error) {
    if (/Could not find the function|does not exist/i.test(error.message)) throw new Error('Paste migration 90 (team_add_supplier) in Supabase first.');
    throw new Error(error.message);
  }
  return data as string;
}

export const adminSetListed = (db: SupabaseClient, id: string, listed: boolean) => rpc<void>(db, 'admin_set_supplier_listed', { p_supplier: id, p_listed: listed });

export interface PendingProduct {
  id: string;
  type: CatalogType;
  brand: string;
  model: string;
  supplierName: string | null;
  datasheetPath: string | null;
  note: string | null;
  knownBrand: boolean;
}

export async function adminPendingProducts(db: SupabaseClient): Promise<PendingProduct[]> {
  const rows = await rpc<Record<string, unknown>[]>(db, 'admin_pending_products');
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    type: r.type as CatalogType,
    brand: str(r.brand),
    model: str(r.model),
    supplierName: (r.supplier_name as string | null) ?? null,
    datasheetPath: (r.datasheet_path as string | null) ?? null,
    note: (r.review_note as string | null) ?? null,
    knownBrand: !!r.known_brand,
  }));
}
export const adminReviewProduct = (db: SupabaseClient, id: string, approve: boolean, note: string) =>
  rpc<void>(db, 'admin_review_product', { p_item: id, p_approve: approve, p_note: note.trim() || null });

// ---------------------------------------------------------------- delivery areas (migration 62)

/** Where a supplier delivers (supplier regions, Billy 2026-12-04). */
export interface SupplierAreaInfo {
  island: IslandGroup | null;
  /** Region codes; empty = the whole island group. */
  regions: string[];
  /** Free text, e.g. "Cebu City, Mandaue, Lapu-Lapu". Shown only; prices match by region. */
  cities: string;
  nationwide: boolean;
}

/** Areas of the suppliers this account can see, by supplier id. Empty before migration 62. */
export async function supplierAreas(db: SupabaseClient): Promise<Map<string, SupplierAreaInfo>> {
  const { data, error } = await db.from('suppliers').select('id, island_group, regions_served, cities_served, delivers_nationwide');
  if (error) return new Map();
  return new Map(
    (data ?? []).map((r) => [
      r.id as string,
      {
        island: (r.island_group as IslandGroup | null) ?? null,
        regions: (r.regions_served as string[] | null) ?? [],
        cities: str(r.cities_served),
        nationwide: r.delivers_nationwide === true,
      },
    ]),
  );
}

/** A supplier its own area; an installer its own typed-in suppliers; the ARMINO4 team any typed-in supplier. */
export const setSupplierArea = (db: SupabaseClient, supplierId: string, a: SupplierAreaInfo) =>
  rpc<void>(db, 'set_supplier_area', {
    p_supplier: supplierId,
    p_island: a.island,
    p_regions: a.regions,
    p_cities: a.cities.trim() || null,
    p_nationwide: a.nationwide,
  });

/** "Luzon: NCR, IV-A · Metro Manila" / "Delivers nationwide" / "Area not set". */
export function areaText(a: SupplierAreaInfo | undefined): string {
  if (!a) return 'Area not set';
  const island = ISLAND_GROUPS.find((g) => g.code === a.island)?.name;
  const base = a.nationwide
    ? `Delivers nationwide${island ? ` from ${island}` : ''}`
    : island
      ? `${island}: ${a.regions.length ? a.regions.join(', ') : 'whole island group'}`
      : 'Area not set';
  return a.cities.trim() ? `${base} · ${a.cities.trim()}` : base;
}

/** "Is it already listed?" before a datasheet upload (migration 86). Empty when nothing useful was typed. */
export async function checkListed(db: SupabaseClient, query: string): Promise<ListedProduct[]> {
  const tokens = listedQueryTokens(query);
  if (!tokens.length) return [];
  const rows = await rpc<Record<string, unknown>[]>(db, 'check_listed_equipment', { p_tokens: tokens });
  return (rows ?? []).map(listedRow);
}
