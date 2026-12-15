/**
 * Supplier price list upload (migration 60, 2026-12-04). The supplier drops in its usual price list: a PDF, a
 * photo, or an Excel file (turned into CSV text here, so the reader gets plain rows). read-datasheet reads it once
 * and matches each priced line to a listed product; nothing is saved until the supplier reviews and saves.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPPLIER_FILE_MAX_BYTES, SUPPLIER_FILES_BUCKET, type CatalogType, type Stock } from './suppliers';
import { isQuickPriceList, parseQuickPriceList, type QuickPriceListResult } from './quickPriceList';
import { uploadFile } from './storageUpload';
import { isSupplierForm, parseSupplierForm, type FormLine, type SupplierFormResult } from './supplierForm';

export interface PriceListLine {
  text: string;
  category: CatalogType;
  brand: string;
  model: string;
  price: number;
  unit: string;
  /** true = includes 12% VAT, false = without VAT, null = the list doesn't say. */
  vatIncluded: boolean | null;
  minQty: number | null;
  /** The listed product this line is for, or null when it isn't listed yet. */
  match: { id: string; type: CatalogType; name: string; status: string } | null;
  /** Set when the line came from the ARMINO4 supplier price form: its datasheet values and notes. */
  form?: FormLine;
  /** Stock and price note from the ARMINO4 Quick Price List. */
  stock?: Stock;
  note?: string;
}

export interface PriceListResult {
  supplierName: string;
  /** The date printed on the list (YYYY-MM-DD), or null. */
  priceDate: string | null;
  notes: string[];
  lines: PriceListLine[];
  /** Set when the file was the ARMINO4 supplier price form (read cell by cell, no AI read). */
  form?: Pick<SupplierFormResult, 'formId' | 'supplier' | 'validUntil'>;
  /** Set when the file was the ARMINO4 Quick Price List (read cell by cell, matched by brand + model code). */
  quick?: { validUntil: string | null };
}

const EXCEL = /\.(xlsx|xlsm)$/i;

/** What the upload box accepts. */
export const PRICE_LIST_ACCEPT =
  'application/pdf,image/png,image/jpeg,.xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function priceListFileProblem(f: { name: string; type: string; size: number }): string | null {
  const ok = ['application/pdf', 'image/png', 'image/jpeg', 'text/csv'].includes(f.type) || EXCEL.test(f.name) || /\.csv$/i.test(f.name);
  if (/\.xls$/i.test(f.name)) return 'Old .xls files cannot be read: open it in Excel and save as .xlsx, or save as PDF.';
  if (!ok) return 'Use a PDF, a photo (PNG or JPG) or an Excel file (.xlsx).';
  if (f.size > SUPPLIER_FILE_MAX_BYTES) return 'The file must be 10 MB or smaller. Upload it in parts.';
  return null;
}

// ---------------------------------------------------------------- Excel (.xlsx) to CSV, without a library

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files inside a .zip (an .xlsx is one), by name. */
export async function unzip(buf: ArrayBuffer, want: (name: string) => boolean): Promise<Map<string, string>> {
  const b = new Uint8Array(buf);
  const v = new DataView(buf);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--)
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Error('This Excel file could not be opened. Save it again as .xlsx or as PDF.');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out = new Map<string, string>();
  const dec = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = b.subarray(start, start + size);
    out.set(name, dec.decode(method === 8 ? await inflateRaw(raw) : raw));
  }
  return out;
}

const unescapeXml = (s: string) =>
  s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
    e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'amp' ? '&' : e === 'quot' ? '"' : e === 'apos' ? "'" : String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)),
  );
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1]!)).join('');
const colIndex = (ref: string) => [...(ref.match(/^[A-Z]+/)?.[0] ?? 'A')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const csvCell = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** One sheet of an .xlsx: its name and its non-empty rows (row number from 1, cells by column from A). */
export interface XlsxSheet {
  name: string;
  rows: { n: number; cells: string[] }[];
}

/** Every sheet of an .xlsx, in workbook order, empty rows left out. Cell values as stored (numbers unformatted). */
export async function xlsxSheets(buf: ArrayBuffer): Promise<XlsxSheet[]> {
  const files = await unzip(
    buf,
    (n) => n === 'xl/sharedStrings.xml' || n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n),
  );
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]!));
  const tags = [...(files.get('xl/workbook.xml') ?? '').matchAll(/<sheet\s[^>]*>/g)].map((m) => m[0]);
  const names = tags.map((t) => unescapeXml(t.match(/\bname="([^"]*)"/)?.[1] ?? ''));
  // Sheet file of each tab from the workbook relationships (Excel doesn't always number files in tab order).
  const rels = new Map(
    [...(files.get('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\s[^>]*>/g)].map((m) => [
      m[0].match(/\bId="([^"]*)"/)?.[1] ?? '',
      (m[0].match(/\bTarget="([^"]*)"/)?.[1] ?? '').replace(/^\/?(xl\/)?/, 'xl/'),
    ]),
  );
  const byRel = tags.map((t) => rels.get(t.match(/\br:id="([^"]*)"/)?.[1] ?? '') ?? '');
  const numbered = [...files.keys()].filter((n) => n.startsWith('xl/worksheets/')).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const sheets = byRel.length && byRel.every((p) => files.has(p)) ? byRel : numbered;
  return sheets.map((n, i) => {
    const rows: XlsxSheet['rows'] = [];
    let next = 1;
    for (const row of files.get(n)!.matchAll(/<row([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rn = Number(row[1]!.match(/\br="(\d+)"/)?.[1] ?? next);
      next = rn + 1;
      const cells: string[] = [];
      for (const c of row[2]!.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1]!;
        const body = c[2] ?? '';
        const ref = attrs.match(/\br="([A-Z]+)\d+"/)?.[1] ?? '';
        const t = attrs.match(/\bt="(\w+)"/)?.[1];
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        const value = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? texts(body) : unescapeXml(v ?? '');
        const at = ref ? colIndex(ref) : cells.length;
        while (cells.length < at) cells.push('');
        cells[at] = value.trim();
      }
      if (cells.some(Boolean)) rows.push({ n: rn, cells });
    }
    return { name: names[i] ?? `Sheet ${i + 1}`, rows };
  });
}

/** Every sheet of an .xlsx as CSV text (sheet name as a heading), empty rows left out. */
export async function xlsxToCsv(buf: ArrayBuffer): Promise<string> {
  const parts = (await xlsxSheets(buf))
    .filter((s) => s.rows.length)
    .map((s) => `# Sheet: ${s.name}\n${s.rows.map((r) => r.cells.map(csvCell).join(',')).join('\n')}`);
  if (!parts.length) throw new Error('This Excel file has no rows.');
  return parts.join('\n\n');
}

// ---------------------------------------------------------------- upload and read

/** Storage folder for a price list: the supplier's own folder, or armino4/<supplier id> when the ARMINO4 team uploads a typed-in supplier's list (migration 61). */
export const priceListFolder = (supplierId: string, team: boolean) => (team ? `armino4/${supplierId}` : supplierId);

/** Uploads the price list (Excel turned into CSV) and reads it: about a minute. Nothing is saved yet. */
export async function readPriceListFile(db: SupabaseClient, folder: string, file: File): Promise<PriceListResult> {
  const bad = priceListFileProblem(file);
  if (bad) throw new Error(bad);
  const base = file.name.replace(/[^A-Za-z0-9._-]+/g, '-').slice(-80);
  let body: Blob = file;
  let name = base;
  let type = /\.csv$/i.test(file.name) ? 'text/csv' : file.type;
  if (EXCEL.test(file.name)) {
    const buf = await file.arrayBuffer();
    const sheets = await xlsxSheets(buf);
    if (isQuickPriceList(sheets)) return readQuickPriceList(db, parseQuickPriceList(sheets));
    if (isSupplierForm(sheets)) return readSupplierForm(db, parseSupplierForm(sheets));
    body = new Blob([await xlsxToCsv(buf)], { type: 'text/csv' });
    name = base.replace(EXCEL, '.csv');
    type = 'text/csv';
  }
  const path = `${folder}/price-lists/${Date.now()}-${name}`;
  const up = await uploadFile(db, SUPPLIER_FILES_BUCKET, path, body, type);
  if (up.error) throw new Error(up.error.message);
  const { data, error } = await db.functions.invoke('read-datasheet', { body: { price_list_path: path } });
  if (!error && data?.price_list) {
    const r = data.price_list as { supplier_name?: string; price_date?: string | null; notes?: string[]; lines?: PriceListLine[] };
    return { supplierName: r.supplier_name ?? '', priceDate: r.price_date ?? null, notes: r.notes ?? [], lines: r.lines ?? [] };
  }
  let msg = error?.message ?? 'The reader did not answer';
  try {
    const b = await (error as { context?: Response } | null)?.context?.json();
    if (b?.error) msg = b.error as string;
  } catch {
    if (msg.includes('Failed to send') || msg.includes('non-2xx')) msg = 'The reader is not available right now. Try again later.';
  }
  throw new Error(msg);
}

/** Exact matches by brand + model code (match_price_list, migration 60): line number from 1 -> product. */
async function matchLines(db: SupabaseClient, lines: { brand: string; model: string }[]) {
  const { data, error } = lines.length ? await db.rpc('match_price_list', { p_lines: lines.map((l) => ({ brand: l.brand, model: l.model })) }) : { data: [], error: null };
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as { idx: number; id: string; type: CatalogType; name: string; status: string }[]).map((m) => [m.idx, m]));
}

/** The ARMINO4 Quick Price List: already read cell by cell, only matched here. Nothing is saved yet. */
export async function readQuickPriceList(db: SupabaseClient, q: QuickPriceListResult): Promise<PriceListResult> {
  if (q.lines.length > 400) throw new Error('At most 400 lines per upload: split the list into two files.');
  const matches = await matchLines(db, q.lines);
  return {
    supplierName: q.supplierName,
    priceDate: q.priceDate,
    notes: q.notes,
    quick: { validUntil: q.validUntil },
    lines: q.lines.map((l, i) => {
      const m = matches.get(i + 1);
      return {
        text: `${l.where}: ${l.brand} ${l.model}${l.size ? ` (${l.size})` : ''}`,
        category: m?.type ?? l.category,
        brand: l.brand,
        model: l.model,
        price: l.price,
        unit: 'pc',
        vatIncluded: l.vatIncluded,
        minQty: l.minQty,
        stock: l.stock,
        note: [l.listPrice ? 'list price' : '', l.remarks].filter(Boolean).join('; ').slice(0, 200),
        match: m ? { id: m.id, type: m.type, name: m.name, status: m.status } : null,
      };
    }),
  };
}

/**
 * The ARMINO4 supplier price form: already read cell by cell, so only the matching to listed products is asked
 * of the database (match_price_list, migration 60). Nothing is saved yet.
 */
export async function readSupplierForm(db: SupabaseClient, f: SupplierFormResult): Promise<PriceListResult> {
  const { data, error } = f.lines.length
    ? await db.rpc('match_price_list', { p_lines: f.lines.map((l) => ({ brand: l.brand, model: l.model })) })
    : { data: [], error: null };
  if (error) throw new Error(error.message);
  const matches = new Map(((data ?? []) as { idx: number; id: string; type: CatalogType; name: string; status: string }[]).map((m) => [m.idx, m]));
  return {
    supplierName: f.supplier.name,
    priceDate: f.priceDate,
    notes: f.notes,
    form: { formId: f.formId, supplier: f.supplier, validUntil: f.validUntil },
    lines: f.lines.map((l, i) => {
      const m = matches.get(i + 1);
      return {
        text: `${l.where}: ${l.brand} ${l.model}`.trim(),
        category: l.category,
        brand: l.brand,
        model: l.model,
        price: l.price,
        unit: 'pc',
        vatIncluded: l.vatIncluded,
        minQty: l.minQty,
        match: m ? { id: m.id, type: m.type, name: m.name, status: m.status } : null,
        form: l,
      };
    }),
  };
}
