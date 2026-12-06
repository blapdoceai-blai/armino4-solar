/** Site survey storage: one row per client (RLS: own company's staff), photos in the private survey-photos bucket. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { preparePhoto } from '../bill-photo';
import { safeFileName } from '../permits';
import { emptySurvey, type PhotoSection, type SurveyRecord, type SurveySurface } from '../survey';
import { uploadFile } from './storageUpload';

export interface SurveyPhoto {
  id: string;
  section: PhotoSection;
  surfaceKey: string | null;
  path: string;
  name: string;
  caption: string | null;
  createdAt: string;
  uploadedBy: string | null;
}

export const NOT_SET_UP = 'The site survey is not set up yet: run migration 45 (site survey) in the Supabase SQL Editor.';
const missing = (msg: string) => /site_survey/.test(msg) && /does not exist|schema cache/.test(msg);
const fail = (msg: string) => new Error(missing(msg) ? NOT_SET_UP : msg);
const num = (x: unknown) => (x == null ? null : Number(x));
const txt = (x: string | null | undefined, max: number) => x?.trim().slice(0, max) || null;

const COLS =
  'status, surveyed_on, surveyed_by, surfaces, supply_phase, service_voltage_v, main_breaker_a, service_drop, panel_location, spare_slots, meter_number, meter_location, existing_earth, earth_location, soil, inverter_location, battery_location, location_exposure, wifi_signal, pv_run_m, battery_run_m, ac_run_m, earth_run_m, storeys, roof_access, notes, updated_at';

/** Keeps only the fields the app knows, so an odd row cannot break the form. */
function cleanSurface(x: Partial<SurveySurface>, i: number): SurveySurface {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    id: typeof x.id === 'string' && x.id ? x.id : `s${i + 1}`,
    name: typeof x.name === 'string' ? x.name : `Surface ${i + 1}`,
    type: x.type === 'wall' || x.type === 'carport' ? x.type : 'roof',
    material: x.material ?? null,
    direction: x.direction ?? 'unknown',
    tiltDeg: n(x.tiltDeg),
    lengthMm: n(x.lengthMm),
    widthMm: n(x.widthMm),
    measuredOn: x.measuredOn === 'plan' ? 'plan' : 'roof',
    clearanceMm: n(x.clearanceMm),
    typhoonExposed: !!x.typhoonExposed,
    shading: x.shading ?? null,
    shadeSource: x.shadeSource ?? null,
    condition: x.condition ?? null,
    notes: x.notes ?? null,
  };
}

export async function loadSurvey(db: SupabaseClient, clientId: string): Promise<{ record: SurveyRecord | null; photos: SurveyPhoto[] }> {
  const [s, p] = await Promise.all([
    db.from('site_surveys').select(COLS).eq('client_id', clientId).maybeSingle(),
    db.from('site_survey_photos').select('id, section, surface_key, path, name, caption, created_at, uploaded_by').eq('client_id', clientId).order('created_at'),
  ]);
  const err = s.error ?? p.error;
  if (err) throw fail(err.message);
  const r = s.data;
  return {
    record: r
      ? {
          ...emptySurvey(),
          status: r.status === 'done' ? 'done' : 'in_progress',
          surveyedOn: r.surveyed_on,
          surveyedBy: r.surveyed_by,
          surfaces: Array.isArray(r.surfaces) ? (r.surfaces as Partial<SurveySurface>[]).map(cleanSurface) : [],
          supplyPhase: r.supply_phase,
          serviceVoltageV: num(r.service_voltage_v),
          mainBreakerA: r.main_breaker_a,
          serviceDrop: r.service_drop,
          panelLocation: r.panel_location,
          spareSlots: r.spare_slots,
          meterNumber: r.meter_number,
          meterLocation: r.meter_location,
          existingEarth: r.existing_earth,
          earthLocation: r.earth_location,
          soil: r.soil,
          inverterLocation: r.inverter_location,
          batteryLocation: r.battery_location,
          locationExposure: r.location_exposure,
          wifiSignal: r.wifi_signal,
          pvRunM: num(r.pv_run_m),
          batteryRunM: num(r.battery_run_m),
          acRunM: num(r.ac_run_m),
          earthRunM: num(r.earth_run_m),
          storeys: r.storeys,
          roofAccess: r.roof_access,
          notes: r.notes,
          updatedAt: r.updated_at,
        }
      : null,
    photos: (p.data ?? []).map((x) => ({
      id: x.id,
      section: x.section as PhotoSection,
      surfaceKey: x.surface_key,
      path: x.path,
      name: x.name,
      caption: x.caption,
      createdAt: x.created_at,
      uploadedBy: x.uploaded_by,
    })),
  };
}

const int = (x: number | null, lo: number, hi: number) => (x == null || !Number.isFinite(x) ? null : Math.min(hi, Math.max(lo, Math.round(x))));
const dec = (x: number | null, lo: number, hi: number) => (x == null || !Number.isFinite(x) ? null : Math.min(hi, Math.max(lo, Math.round(x * 10) / 10)));

/** The row as stored; values are clamped to what the database accepts so a typo never blocks a save on site. */
export function surveyRow(clientId: string, r: SurveyRecord) {
  return {
    client_id: clientId,
    status: r.status,
    surveyed_on: r.surveyedOn || null,
    surveyed_by: txt(r.surveyedBy, 120),
    surfaces: r.surfaces.slice(0, 20).map((s) => ({
      ...s,
      name: s.name.slice(0, 80),
      tiltDeg: int(s.tiltDeg, 0, 90),
      lengthMm: int(s.lengthMm, 0, 200000),
      widthMm: int(s.widthMm, 0, 200000),
      clearanceMm: int(s.clearanceMm, 0, 3000),
      shadeSource: txt(s.shadeSource, 300),
      notes: txt(s.notes, 1000),
    })),
    supply_phase: r.supplyPhase,
    service_voltage_v: r.serviceVoltageV && r.serviceVoltageV > 0 ? dec(r.serviceVoltageV, 1, 999) : null,
    main_breaker_a: r.mainBreakerA && r.mainBreakerA > 0 ? int(r.mainBreakerA, 1, 2000) : null,
    service_drop: r.serviceDrop,
    panel_location: txt(r.panelLocation, 300),
    spare_slots: int(r.spareSlots, 0, 100),
    meter_number: txt(r.meterNumber, 60),
    meter_location: txt(r.meterLocation, 300),
    existing_earth: r.existingEarth,
    earth_location: txt(r.earthLocation, 300),
    soil: r.soil,
    inverter_location: txt(r.inverterLocation, 300),
    battery_location: txt(r.batteryLocation, 300),
    location_exposure: r.locationExposure,
    wifi_signal: r.wifiSignal,
    pv_run_m: dec(r.pvRunM, 0, 1000),
    battery_run_m: dec(r.batteryRunM, 0, 1000),
    ac_run_m: dec(r.acRunM, 0, 1000),
    earth_run_m: dec(r.earthRunM, 0, 1000),
    storeys: int(r.storeys, 1, 20),
    roof_access: txt(r.roofAccess, 500),
    notes: txt(r.notes, 8000),
  };
}

/** Saves the whole survey; returns the stored row's updated_at. */
export async function saveSurvey(db: SupabaseClient, clientId: string, r: SurveyRecord): Promise<string | null> {
  const { data, error } = await db.from('site_surveys').upsert(surveyRow(clientId, r), { onConflict: 'client_id' }).select('updated_at').maybeSingle();
  if (error) throw fail(error.message);
  return data?.updated_at ?? null;
}

// ---------------------------------------------------------------- unsaved edits on this phone

const DRAFT_KEY = (clientId: string) => `armino4-solar:survey-draft:${clientId}`;

/** Edits that could not be saved (no signal on the roof) stay on the phone until the next save works. */
export function keepDraft(clientId: string, r: SurveyRecord | null): void {
  try {
    if (r) localStorage.setItem(DRAFT_KEY(clientId), JSON.stringify(r));
    else localStorage.removeItem(DRAFT_KEY(clientId));
  } catch {
    /* storage unavailable */
  }
}

export function readDraft(clientId: string): SurveyRecord | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY(clientId));
    return raw ? ({ ...emptySurvey(), ...(JSON.parse(raw) as SurveyRecord) } as SurveyRecord) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- photos

const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

/**
 * Turns the photo upright and shrinks it (same as the bill scan), uploads it, and returns the
 * photo check's warnings (blurry / dark / small) so the form can ask for a retake.
 */
export async function uploadSurveyPhoto(
  db: SupabaseClient,
  ids: { companyId: string; clientId: string },
  section: PhotoSection,
  surfaceKey: string | null,
  file: File,
  caption: string | null,
): Promise<string[]> {
  const prepared = await preparePhoto(file);
  if (prepared.previewUrl) URL.revokeObjectURL(prepared.previewUrl);
  const f = prepared.file;
  if (f.size > MAX_PHOTO_BYTES) throw new Error(`${file.name} is larger than 15 MB.`);
  const path = `${ids.companyId}/${ids.clientId}/${section}/${randomId()}-${safeFileName(f.name)}`;
  const mime = f.type || 'application/octet-stream';
  const up = await uploadFile(db, 'survey-photos', path, f, mime);
  if (up.error) throw new Error(/bucket/i.test(up.error.message) ? NOT_SET_UP : up.error.message);
  const { error } = await db.from('site_survey_photos').insert({
    client_id: ids.clientId,
    section,
    surface_key: surfaceKey,
    path,
    name: f.name.slice(0, 200),
    caption: caption?.trim().slice(0, 300) || null,
    mime,
    size_bytes: f.size,
  });
  if (error) {
    await db.storage.from('survey-photos').remove([path]);
    throw fail(error.message);
  }
  return prepared.issues;
}

export async function removeSurveyPhoto(db: SupabaseClient, photo: SurveyPhoto): Promise<void> {
  const { error, count } = await db.from('site_survey_photos').delete({ count: 'exact' }).eq('id', photo.id);
  if (error) throw new Error(error.message);
  if (!count) throw new Error('Only the person who took the photo, or an engineer / the owner, can remove it.');
  await db.storage.from('survey-photos').remove([photo.path]);
}

/** Signed thumbnail URLs (1 hour). */
export async function surveyPhotoUrls(db: SupabaseClient, photos: SurveyPhoto[]): Promise<Record<string, string>> {
  if (!photos.length) return {};
  const { data, error } = await db.storage.from('survey-photos').createSignedUrls(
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

/** A small JPEG data URL of a photo for the printed survey (signed links would expire). */
export async function surveyPhotoDataUrl(db: SupabaseClient, photo: SurveyPhoto, maxPx = 640): Promise<string | null> {
  const { data, error } = await db.storage.from('survey-photos').download(photo.path);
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

/** The client's address for the printed survey header. */
export async function clientAddress(db: SupabaseClient, clientId: string): Promise<string | null> {
  const { data } = await db.from('clients').select('address').eq('id', clientId).maybeSingle();
  return data?.address ?? null;
}
