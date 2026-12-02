/** Warranty claims storage (migration 46): claims, their log and files. Installer side by RLS; supplier side by RPC. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ClaimEvent, ClaimFile, ClaimInput, ClaimOutcome, ClaimRecord, ClaimStatus, ClaimTo, PartType } from '../claims';
import { safeFileName } from '../permits';
import { MAX_PHOTO_BYTES, shrinkPhoto } from './installation';
import { SUPPLIER_FILES_BUCKET, SUPPLIER_FILE_MAX_BYTES } from './suppliers';

export const CLAIMS_NOT_SET_UP = 'Warranty claims are not set up yet: run migration 46 (warranty claims) in the Supabase SQL Editor.';
const missing = (msg: string) => /warranty_claim|supplier_claims|supplier_update_claim|supplier_add_claim_file/.test(msg) && /does not exist|schema cache|Could not find/i.test(msg);
const fail = (msg: string) => new Error(missing(msg) ? CLAIMS_NOT_SET_UP : msg);
const num = (x: unknown) => (x == null ? null : Number(x));
const clean = (s: string | null | undefined, max: number) => s?.trim().slice(0, max) || null;
const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const toClaim = (x: any): ClaimRecord => ({
  id: x.id,
  seq: x.seq,
  ticketId: x.ticket_id ?? null,
  warrantyCode: x.warranty_code ?? null,
  partType: x.part_type as PartType,
  product: x.product,
  serials: x.serials ?? null,
  qty: x.qty ?? 1,
  installedOn: x.installed_on ?? null,
  warrantyEndOn: x.warranty_end_on ?? null,
  failedOn: x.failed_on ?? null,
  errorCode: x.error_code ?? null,
  symptoms: x.symptoms ?? null,
  checksDone: x.checks_done ?? null,
  claimTo: x.claim_to as ClaimTo,
  supplierId: x.supplier_id ?? null,
  contact: x.contact ?? null,
  status: x.status as ClaimStatus,
  outcome: (x.outcome ?? null) as ClaimOutcome | null,
  caseRef: x.case_ref ?? null,
  courier: x.courier ?? null,
  newSerials: x.new_serials ?? null,
  filedOn: x.filed_on ?? null,
  decidedOn: x.decided_on ?? null,
  shippedOn: x.shipped_on ?? null,
  receivedOn: x.received_on ?? null,
  closedOn: x.closed_on ?? null,
  followUpOn: x.follow_up_on ?? null,
  costPhp: num(x.cost_php),
  creditPhp: num(x.credit_php),
  notes: x.notes ?? null,
  supplierUpdatedAt: x.supplier_updated_at ?? null,
  createdAt: x.created_at,
  updatedAt: x.updated_at,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toEvent = (x: any, claimId?: string): ClaimEvent => ({
  id: x.id,
  claimId: x.claim_id ?? claimId,
  side: x.side,
  kind: x.kind,
  status: x.status ?? null,
  body: x.body ?? null,
  author: x.author ?? null,
  createdAt: x.created_at,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toFile = (x: any, claimId?: string): ClaimFile => ({
  id: x.id,
  claimId: x.claim_id ?? claimId,
  side: x.side,
  bucket: x.bucket,
  path: x.path,
  name: x.name,
  caption: x.caption ?? null,
  mime: x.mime ?? null,
  createdAt: x.created_at,
  uploadedBy: x.uploaded_by ?? null,
});

const row = (c: ClaimInput) => ({
  ticket_id: c.ticketId,
  warranty_code: c.warrantyCode,
  part_type: c.partType,
  product: c.product.trim().slice(0, 300),
  serials: clean(c.serials, 4000),
  qty: Math.max(1, Math.min(999, Math.round(c.qty || 1))),
  installed_on: c.installedOn || null,
  warranty_end_on: c.warrantyEndOn || null,
  failed_on: c.failedOn || null,
  error_code: clean(c.errorCode, 120),
  symptoms: clean(c.symptoms, 4000),
  checks_done: clean(c.checksDone, 4000),
  claim_to: c.claimTo,
  supplier_id: c.supplierId,
  contact: clean(c.contact, 300),
  status: c.status,
  outcome: c.outcome,
  case_ref: clean(c.caseRef, 80),
  courier: clean(c.courier, 200),
  new_serials: clean(c.newSerials, 4000),
  follow_up_on: c.followUpOn || null,
  cost_php: c.costPhp,
  credit_php: c.creditPhp,
  notes: clean(c.notes, 4000),
});

export async function loadClaims(db: SupabaseClient, clientId: string): Promise<{ claims: ClaimRecord[]; events: ClaimEvent[]; files: ClaimFile[] }> {
  const c = await db.from('warranty_claims').select('*').eq('client_id', clientId).order('seq', { ascending: false });
  if (c.error) throw fail(c.error.message);
  const ids = (c.data ?? []).map((x) => x.id as string);
  if (!ids.length) return { claims: [], events: [], files: [] };
  const [e, f] = await Promise.all([
    db.from('warranty_claim_events').select('*').in('claim_id', ids).order('created_at'),
    db.from('warranty_claim_files').select('*').in('claim_id', ids).order('created_at'),
  ]);
  if (e.error || f.error) throw fail((e.error ?? f.error)!.message);
  return { claims: (c.data ?? []).map(toClaim), events: (e.data ?? []).map((x) => toEvent(x)), files: (f.data ?? []).map((x) => toFile(x)) };
}

export async function createClaim(db: SupabaseClient, clientId: string, c: ClaimInput): Promise<ClaimRecord> {
  const { data, error } = await db.from('warranty_claims').insert({ client_id: clientId, ...row(c) }).select('*').single();
  if (error) throw fail(error.message);
  return toClaim(data);
}

export async function saveClaim(db: SupabaseClient, c: ClaimRecord): Promise<ClaimRecord> {
  const { data, error } = await db.from('warranty_claims').update(row(c)).eq('id', c.id).select('*').single();
  if (error) throw fail(error.message);
  return toClaim(data);
}

export async function removeClaim(db: SupabaseClient, c: ClaimRecord, files: ClaimFile[]): Promise<void> {
  const { error, count } = await db.from('warranty_claims').delete({ count: 'exact' }).eq('id', c.id);
  if (error) throw fail(error.message);
  if (!count) throw new Error('Only an engineer, sales or the owner can delete a claim.');
  const paths = files.filter((f) => f.claimId === c.id && f.bucket === 'install-photos').map((f) => f.path);
  if (paths.length) await db.storage.from('install-photos').remove(paths);
}

/** A note on the log (a registered supplier sees it) or a dated follow-up (internal). */
export async function addClaimNote(db: SupabaseClient, claimId: string, body: string, kind: 'note' | 'follow_up' = 'note'): Promise<void> {
  // The author is stamped by the database from the signed-in account.
  const { error } = await db.from('warranty_claim_events').insert({ claim_id: claimId, side: 'installer', kind, body: body.trim().slice(0, 2000) });
  if (error) throw fail(error.message);
}

const okFile = (f: File) => f.type.startsWith('image/') || f.type === 'application/pdf';

export async function uploadClaimFile(db: SupabaseClient, ids: { companyId: string; clientId: string }, claimId: string, file: File, caption: string | null): Promise<void> {
  if (!okFile(file)) throw new Error('Use a photo or a PDF.');
  const blob = await shrinkPhoto(file);
  if (blob.size > MAX_PHOTO_BYTES) throw new Error(`${file.name} is larger than 15 MB.`);
  const name = blob !== file ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name;
  const path = `${ids.companyId}/${ids.clientId}/claims/${claimId}/${randomId()}-${safeFileName(name)}`;
  const mime = blob.type || file.type || 'application/octet-stream';
  const up = await db.storage.from('install-photos').upload(path, blob, { contentType: mime, upsert: false });
  if (up.error) throw new Error(/bucket/i.test(up.error.message) ? 'The photo store is not set up yet: run migration 28 (installation) first.' : up.error.message);
  const { error } = await db
    .from('warranty_claim_files')
    .insert({ claim_id: claimId, bucket: 'install-photos', path, name: name.slice(0, 200), caption: clean(caption, 300), mime, size_bytes: blob.size });
  if (error) {
    await db.storage.from('install-photos').remove([path]);
    throw fail(error.message);
  }
}

export async function removeClaimFile(db: SupabaseClient, f: ClaimFile): Promise<void> {
  const { error, count } = await db.from('warranty_claim_files').delete({ count: 'exact' }).eq('id', f.id);
  if (error) throw fail(error.message);
  if (!count) throw new Error('Only the person who added the file, or an engineer / the owner, can remove it.');
  await db.storage.from('install-photos').remove([f.path]);
}

/** Signed links for claim files from both buckets (installer photos and supplier documents). */
export async function claimFileUrls(db: SupabaseClient, files: ClaimFile[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const bucket of ['install-photos', SUPPLIER_FILES_BUCKET] as const) {
    const mine = files.filter((f) => f.bucket === bucket);
    if (!mine.length) continue;
    const { data } = await db.storage.from(bucket).createSignedUrls(
      mine.map((f) => f.path),
      3600,
    );
    data?.forEach((d, i) => {
      if (d.signedUrl) out[mine[i]!.id] = d.signedUrl;
    });
  }
  return out;
}

/** A small JPEG data URL of a claim photo for the printed form (signed links would expire). */
export async function claimPhotoDataUrl(db: SupabaseClient, f: ClaimFile, maxPx = 640): Promise<string | null> {
  if (!(f.mime ?? '').startsWith('image/')) return null;
  const { data, error } = await db.storage.from(f.bucket).download(f.path);
  if (error || !data) return null;
  try {
    const bmp = await createImageBitmap(data);
    const scale = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return canvas.toDataURL('image/jpeg', 0.7);
  } catch {
    return null;
  }
}

/** Open claims of the whole company, for the Clients list alerts. Null when migration 46 is not run. */
export async function loadCompanyClaims(db: SupabaseClient): Promise<(ClaimRecord & { clientId: string })[] | null> {
  const { data, error } = await db.from('warranty_claims').select('*').not('status', 'in', '(closed,rejected)');
  if (error) return null;
  return (data ?? []).map((x) => ({ ...toClaim(x), clientId: x.client_id as string }));
}

// ---------------------------------------------------------------- supplier side

export interface SupplierClaim
  extends Pick<
    ClaimRecord,
    | 'id'
    | 'partType'
    | 'product'
    | 'serials'
    | 'qty'
    | 'installedOn'
    | 'warrantyEndOn'
    | 'failedOn'
    | 'errorCode'
    | 'symptoms'
    | 'checksDone'
    | 'status'
    | 'outcome'
    | 'caseRef'
    | 'courier'
    | 'newSerials'
    | 'filedOn'
    | 'decidedOn'
    | 'shippedOn'
    | 'receivedOn'
    | 'closedOn'
    | 'updatedAt'
  > {
  claimNo: string;
  companyName: string;
  files: ClaimFile[];
  events: ClaimEvent[];
}

export async function supplierClaims(db: SupabaseClient): Promise<SupplierClaim[]> {
  const { data, error } = await db.rpc('supplier_claims');
  if (error) throw fail(error.message);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((data ?? []) as any[]).map((x) => ({
    ...toClaim(x),
    claimNo: x.claim_no,
    companyName: x.company_name,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    files: ((x.files ?? []) as any[]).map((f) => toFile(f, x.id)),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    events: ((x.events ?? []) as any[]).map((e) => toEvent(e, x.id)),
  }));
}

export interface SupplierAnswer {
  status: ClaimStatus | null;
  caseRef: string;
  courier: string;
  newSerials: string;
  note: string;
}

export async function supplierUpdateClaim(db: SupabaseClient, claimId: string, a: SupplierAnswer): Promise<void> {
  const { error } = await db.rpc('supplier_update_claim', {
    p_claim: claimId,
    p_status: a.status,
    p_case_ref: a.caseRef.trim() || null,
    p_courier: a.courier.trim() || null,
    p_new_serials: a.newSerials.trim() || null,
    p_note: a.note.trim() || null,
  });
  if (error) throw fail(error.message);
}

export async function supplierUploadClaimFile(db: SupabaseClient, supplierId: string, claimId: string, file: File, caption: string | null): Promise<void> {
  if (!['application/pdf', 'image/png', 'image/jpeg'].includes(file.type)) throw new Error('Use a PDF, PNG or JPG file.');
  if (file.size > SUPPLIER_FILE_MAX_BYTES) throw new Error('The file must be 10 MB or smaller.');
  const path = `${supplierId}/claims/${claimId}/${Date.now()}-${safeFileName(file.name)}`;
  const up = await db.storage.from(SUPPLIER_FILES_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(up.error.message);
  const { error } = await db.rpc('supplier_add_claim_file', {
    p_claim: claimId,
    p_path: path,
    p_name: file.name.slice(0, 200),
    p_mime: file.type,
    p_size: file.size,
    p_caption: caption?.trim() || null,
  });
  if (error) {
    await db.storage.from(SUPPLIER_FILES_BUCKET).remove([path]);
    throw fail(error.message);
  }
}
