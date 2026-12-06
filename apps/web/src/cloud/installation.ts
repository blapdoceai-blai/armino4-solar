/** Installation tracker storage: job, stages, string readings (RLS: own company), photos in the private install-photos bucket. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StringReading } from '@armino4/solar-engine';
import type { JobRecord, JobStatus, StageRecord, StageStatus } from '../installation';
import { safeFileName } from '../permits';
import { uploadFile } from './storageUpload';

export interface InstallPhoto {
  id: string;
  stageCode: string;
  path: string;
  name: string;
  caption: string | null;
  createdAt: string;
  uploadedBy: string | null;
}

export interface StoredReading extends StringReading {
  measuredOn: string | null;
  notes: string | null;
}

const missing = (msg: string) => /install_(jobs|stages|readings|photos)/.test(msg) && /does not exist|schema cache/.test(msg);
export const NOT_SET_UP = 'The installation tracker is not set up yet: run migration 28 (installation) in the Supabase SQL Editor.';
const fail = (msg: string) => new Error(missing(msg) ? NOT_SET_UP : msg);
const num = (x: unknown) => (x == null ? null : Number(x));

export async function loadInstallation(
  db: SupabaseClient,
  clientId: string,
): Promise<{ job: JobRecord | null; stages: StageRecord[]; readings: StoredReading[]; photos: InstallPhoto[] }> {
  const [j, s, r, p] = await Promise.all([
    db
      .from('install_jobs')
      .select('option_label, status, start_on, end_on, crew_lead, crew, as_built_notes, earth_ohm, earth_tested_on, commissioned_on, commissioned_by, design_key, updated_at')
      .eq('client_id', clientId)
      .maybeSingle(),
    db.from('install_stages').select('code, status, done_on, checked, notes, updated_at').eq('client_id', clientId),
    db
      .from('install_readings')
      .select('string_key, voc_v, isc_a, module_temp_c, irradiance_wm2, riso_pos_mohm, riso_neg_mohm, polarity_ok, measured_on, notes')
      .eq('client_id', clientId),
    db.from('install_photos').select('id, stage_code, path, name, caption, created_at, uploaded_by').eq('client_id', clientId).order('created_at'),
  ]);
  const err = j.error ?? s.error ?? r.error ?? p.error;
  if (err) throw fail(err.message);
  const jr = j.data;
  return {
    job: jr
      ? {
          optionLabel: jr.option_label,
          status: jr.status as JobStatus,
          startOn: jr.start_on,
          endOn: jr.end_on,
          crewLead: jr.crew_lead,
          crew: jr.crew ?? [],
          asBuiltNotes: jr.as_built_notes,
          earthOhm: num(jr.earth_ohm),
          earthTestedOn: jr.earth_tested_on,
          commissionedOn: jr.commissioned_on,
          commissionedBy: jr.commissioned_by,
          designKey: jr.design_key,
          updatedAt: jr.updated_at,
        }
      : null,
    stages: (s.data ?? []).map((x) => ({ code: x.code, status: x.status as StageStatus, doneOn: x.done_on, checked: x.checked ?? [], notes: x.notes, updatedAt: x.updated_at })),
    readings: (r.data ?? []).map((x) => ({
      key: x.string_key,
      vocV: num(x.voc_v),
      iscA: num(x.isc_a),
      moduleTempC: num(x.module_temp_c),
      irradianceWm2: num(x.irradiance_wm2),
      risoPosMOhm: num(x.riso_pos_mohm),
      risoNegMOhm: num(x.riso_neg_mohm),
      polarityOk: x.polarity_ok,
      measuredOn: x.measured_on,
      notes: x.notes,
    })),
    photos: (p.data ?? []).map((x) => ({ id: x.id, stageCode: x.stage_code, path: x.path, name: x.name, caption: x.caption, createdAt: x.created_at, uploadedBy: x.uploaded_by })),
  };
}

export async function saveJob(db: SupabaseClient, clientId: string, j: JobRecord): Promise<void> {
  const { error } = await db.from('install_jobs').upsert(
    {
      client_id: clientId,
      option_label: j.optionLabel,
      status: j.status,
      start_on: j.startOn || null,
      end_on: j.endOn || null,
      crew_lead: j.crewLead?.trim() || null,
      crew: j.crew.map((c) => c.trim()).filter(Boolean).slice(0, 20),
      as_built_notes: j.asBuiltNotes?.trim() || null,
      earth_ohm: j.earthOhm,
      earth_tested_on: j.earthTestedOn || null,
      commissioned_on: j.commissionedOn || null,
      commissioned_by: j.commissionedBy?.trim() || null,
      design_key: j.designKey,
    },
    { onConflict: 'client_id' },
  );
  if (error) throw fail(error.message);
}

export async function saveStage(db: SupabaseClient, clientId: string, r: StageRecord): Promise<void> {
  const { error } = await db.from('install_stages').upsert(
    { client_id: clientId, code: r.code, status: r.status, done_on: r.doneOn || null, checked: r.checked, notes: r.notes?.trim() || null },
    { onConflict: 'client_id,code' },
  );
  if (error) throw fail(error.message);
}

export async function saveReading(db: SupabaseClient, clientId: string, r: StoredReading): Promise<void> {
  const { error } = await db.from('install_readings').upsert(
    {
      client_id: clientId,
      string_key: r.key,
      voc_v: r.vocV ?? null,
      isc_a: r.iscA ?? null,
      module_temp_c: r.moduleTempC ?? null,
      irradiance_wm2: r.irradianceWm2 == null ? null : Math.round(r.irradianceWm2),
      riso_pos_mohm: r.risoPosMOhm ?? null,
      riso_neg_mohm: r.risoNegMOhm ?? null,
      polarity_ok: r.polarityOk ?? null,
      measured_on: r.measuredOn || null,
      notes: r.notes?.trim() || null,
    },
    { onConflict: 'client_id,string_key' },
  );
  if (error) throw fail(error.message);
}

const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Shrinks a phone photo to at most `maxPx` on the long side as JPEG, so uploads work on site data.
 * Files that are not images, or already small, go up as they are.
 */
export async function shrinkPhoto(file: File, maxPx = 1600, quality = 0.8): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size < 600 * 1024 || typeof createImageBitmap !== 'function') return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export async function uploadPhoto(db: SupabaseClient, ids: { companyId: string; clientId: string }, stageCode: string, file: File, caption: string | null): Promise<void> {
  const blob = await shrinkPhoto(file);
  if (blob.size > MAX_PHOTO_BYTES) throw new Error(`${file.name} is larger than 15 MB.`);
  const shrunk = blob !== file;
  const name = shrunk ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name;
  const path = `${ids.companyId}/${ids.clientId}/${stageCode}/${randomId()}-${safeFileName(name)}`;
  const mime = blob.type || 'application/octet-stream';
  const up = await uploadFile(db, 'install-photos', path, blob, mime);
  if (up.error) throw new Error(/bucket/i.test(up.error.message) ? NOT_SET_UP : up.error.message);
  const { error } = await db.from('install_photos').insert({
    client_id: ids.clientId,
    stage_code: stageCode,
    path,
    name: name.slice(0, 200),
    caption: caption?.trim().slice(0, 300) || null,
    mime,
    size_bytes: blob.size,
  });
  if (error) {
    await db.storage.from('install-photos').remove([path]);
    throw fail(error.message);
  }
}

export async function removePhoto(db: SupabaseClient, photo: InstallPhoto): Promise<void> {
  const { error, count } = await db.from('install_photos').delete({ count: 'exact' }).eq('id', photo.id);
  if (error) throw new Error(error.message);
  if (!count) throw new Error('Only the person who took the photo, or an engineer / the owner, can remove it.');
  await db.storage.from('install-photos').remove([photo.path]);
}

/** Signed thumbnail URLs for a set of photos (1 hour). */
export async function photoUrls(db: SupabaseClient, photos: InstallPhoto[]): Promise<Record<string, string>> {
  if (!photos.length) return {};
  const { data, error } = await db.storage.from('install-photos').createSignedUrls(
    photos.map((p) => p.path),
    3600,
  );
  if (error || !data) return {};
  const out: Record<string, string> = {};
  data.forEach((d, i) => {
    if (d.signedUrl) out[photos[i]!.id] = d.signedUrl;
  });
  return out;
}

/** A small JPEG data URL of a photo, for the printed report (signed links would expire). */
export async function photoDataUrl(db: SupabaseClient, photo: InstallPhoto, maxPx = 640): Promise<string | null> {
  const { data, error } = await db.storage.from('install-photos').download(photo.path);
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

/** Permit steps the installation links to (read only here; edited on the Permits tab). */
export async function loadPermitStatus(db: SupabaseClient, clientId: string): Promise<Record<string, { status: string; approvedOn: string | null }>> {
  const { data, error } = await db.from('permit_steps').select('code, status, approved_on').eq('client_id', clientId);
  if (error) return {};
  return Object.fromEntries((data ?? []).map((r) => [r.code, { status: r.status, approvedOn: r.approved_on }]));
}
