/** Permit tracker storage: step rows and filed documents (RLS: own company), files in the private permit-docs bucket. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { safeFileName, type FiledDoc, type PermitStatus, type StepRecord } from '../permits';
import { uploadFile } from './storageUpload';

export interface PermitDoc extends FiledDoc {
  bucket: 'permit-docs' | 'quote-pdfs';
  path: string;
  quoteId: string | null;
  mime: string | null;
  sizeBytes: number | null;
  detail: { option?: string; revision?: string; issueDate?: string; sha256?: string; quoteNo?: string };
  createdAt: string;
}

const missing = (msg: string) => /permit_(steps|documents)/.test(msg) && /does not exist|schema cache/.test(msg);
export const NOT_SET_UP = 'The permit tracker is not set up yet: run migration 27 (permits) in the Supabase SQL Editor.';

export async function loadPermits(db: SupabaseClient, clientId: string): Promise<{ steps: StepRecord[]; docs: PermitDoc[] }> {
  const [s, d] = await Promise.all([
    db.from('permit_steps').select('code, status, submitted_on, approved_on, reference_no, notes, checked, updated_at').eq('client_id', clientId),
    db
      .from('permit_documents')
      .select('id, step_code, req_code, kind, name, bucket, path, quote_id, mime, size_bytes, detail, created_at')
      .eq('client_id', clientId)
      .order('created_at', { ascending: false }),
  ]);
  const err = s.error ?? d.error;
  if (err) throw new Error(missing(err.message) ? NOT_SET_UP : err.message);
  return {
    steps: (s.data ?? []).map((r) => ({
      code: r.code,
      status: r.status as PermitStatus,
      submittedOn: r.submitted_on,
      approvedOn: r.approved_on,
      referenceNo: r.reference_no,
      notes: r.notes,
      checked: r.checked ?? [],
      updatedAt: r.updated_at,
    })),
    docs: (d.data ?? []).map((r) => ({
      id: r.id,
      stepCode: r.step_code,
      reqCode: r.req_code,
      kind: r.kind,
      name: r.name,
      bucket: r.bucket,
      path: r.path,
      quoteId: r.quote_id,
      mime: r.mime,
      sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes),
      detail: r.detail ?? {},
      createdAt: r.created_at,
    })),
  };
}

/** Creates or updates one step for the client (one row per client and step). */
export async function saveStep(db: SupabaseClient, clientId: string, r: StepRecord): Promise<void> {
  const { error } = await db.from('permit_steps').upsert(
    {
      client_id: clientId,
      code: r.code,
      status: r.status,
      submitted_on: r.submittedOn || null,
      approved_on: r.approvedOn || null,
      reference_no: r.referenceNo?.trim() || null,
      notes: r.notes?.trim() || null,
      checked: r.checked,
    },
    { onConflict: 'client_id,code' },
  );
  if (error) throw new Error(missing(error.message) ? NOT_SET_UP : error.message);
}

const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Uploads a file into <company>/<client>/ and files it against a step (and requirement). */
export async function uploadPermitFile(
  db: SupabaseClient,
  ids: { companyId: string; clientId: string },
  stepCode: string,
  reqCode: string | null,
  file: Blob,
  name: string,
  kind: 'upload' | 'drawing_set' | 'net_metering_pack' = 'upload',
  detail: PermitDoc['detail'] = {},
): Promise<void> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`${name} is larger than 25 MB.`);
  const path = `${ids.companyId}/${ids.clientId}/${randomId()}-${safeFileName(name)}`;
  const mime = file.type || 'application/octet-stream';
  const up = await uploadFile(db, 'permit-docs', path, file, mime);
  if (up.error) throw new Error(/bucket/i.test(up.error.message) ? NOT_SET_UP : up.error.message);
  const { error } = await db.from('permit_documents').insert({
    client_id: ids.clientId,
    step_code: stepCode,
    req_code: reqCode,
    kind,
    name: name.slice(0, 200),
    bucket: 'permit-docs',
    path,
    mime,
    size_bytes: file.size,
    detail,
  });
  if (error) {
    await db.storage.from('permit-docs').remove([path]);
    throw new Error(missing(error.message) ? NOT_SET_UP : error.message);
  }
}

/** Files a quote PDF that create-quote already stored (no copy is made). */
export async function attachQuote(
  db: SupabaseClient,
  clientId: string,
  stepCode: string,
  reqCode: string,
  q: { id: string; quoteNo: string | null; pdfPath: string; option: string },
): Promise<void> {
  const { error } = await db.from('permit_documents').insert({
    client_id: clientId,
    step_code: stepCode,
    req_code: reqCode,
    kind: 'quote',
    name: `Quote ${q.quoteNo ?? ''} (${q.option}).pdf`.replace('  ', ' '),
    bucket: 'quote-pdfs',
    path: q.pdfPath,
    quote_id: q.id,
    mime: 'application/pdf',
    detail: { quoteNo: q.quoteNo ?? undefined, option: q.option },
  });
  if (error) throw new Error(missing(error.message) ? NOT_SET_UP : error.message);
}

/** Removes a filed document; uploaded files are deleted from storage too (a quote PDF stays with its quote). */
export async function removePermitDoc(db: SupabaseClient, doc: PermitDoc): Promise<void> {
  const { error } = await db.from('permit_documents').delete().eq('id', doc.id);
  if (error) throw new Error(error.message);
  if (doc.bucket === 'permit-docs') await db.storage.from('permit-docs').remove([doc.path]);
}

/** Opens a filed document. The drawing set is HTML, so it opens as a page the browser can print to PDF. */
export async function openPermitDoc(db: SupabaseClient, doc: PermitDoc): Promise<void> {
  const tab = window.open('', '_blank');
  try {
    if (doc.kind === 'drawing_set' || doc.kind === 'net_metering_pack' || doc.mime === 'text/html') {
      const { data, error } = await db.storage.from(doc.bucket).download(doc.path);
      if (error || !data) throw new Error(error?.message ?? 'Could not open the file');
      const url = URL.createObjectURL(new Blob([await data.text()], { type: 'text/html' }));
      if (tab) tab.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return;
    }
    const { data, error } = await db.storage.from(doc.bucket).createSignedUrl(doc.path, 3600);
    if (error || !data) throw new Error(error?.message ?? 'Could not open the file');
    if (tab) tab.location.href = data.signedUrl;
  } catch (e) {
    tab?.close();
    throw e;
  }
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
