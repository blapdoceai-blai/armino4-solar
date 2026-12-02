/**
 * Site survey (2026-12-02, doc 01 module 2): what the installer measures and photographs at the
 * client's house, on a phone. Pure logic here (types, what is still missing, surfaces for the design,
 * the printed survey); storage is in cloud/survey.ts and the form in screens/SurveyScreen.tsx.
 */
import {
  defaultOrientationFactor,
  fitRectangle,
  FIT_CLEARANCE_MM,
  FIT_TYPHOON_CLEARANCE_MM,
  slopeLength,
  type Direction,
  type PanelSpec,
  type RectFit,
  type SupplyPhase,
  type SurfaceType,
} from '@armino4/solar-engine';
import type { DrawingInfo, SurfaceInput } from './state';

export type RoofMaterial = 'longspan' | 'corrugated' | 'tile' | 'concrete' | 'metal_deck' | 'other';
export type Shading = 'none' | 'morning' | 'midday' | 'afternoon' | 'all_day';
export type Condition = 'good' | 'fair' | 'poor';

export const MATERIAL_LABEL: Record<RoofMaterial, string> = {
  longspan: 'Long-span pre-painted (rib type)',
  corrugated: 'Corrugated GI sheet',
  tile: 'Roof tile (clay / concrete)',
  concrete: 'Concrete slab / roof deck',
  metal_deck: 'Metal deck',
  other: 'Other',
};
export const SHADING_LABEL: Record<Shading, string> = {
  none: 'No shade 9 am – 3 pm',
  morning: 'Shade in the morning',
  midday: 'Shade around noon',
  afternoon: 'Shade in the afternoon',
  all_day: 'Shaded most of the day',
};
export const CONDITION_LABEL: Record<Condition, string> = { good: 'Good', fair: 'Fair (minor rust / leaks)', poor: 'Poor (repair before install)' };

export interface SurveySurface {
  id: string;
  name: string;
  type: SurfaceType;
  material: RoofMaterial | null;
  direction: Direction;
  /** Slope, degrees (0 = flat). */
  tiltDeg: number | null;
  /** Along the eave (wall / carport: along the beam), mm. */
  lengthMm: number | null;
  /** Eave to ridge (wall: height; carport: depth), mm. */
  widthMm: number | null;
  /** 'roof' = taped on the surface itself; 'plan' = from a plan, so the depth is corrected for the slope. */
  measuredOn: 'roof' | 'plan';
  /** Edge clearance, mm; null = the default for the type (roof 300 / 500 typhoon-exposed, wall and carport 0). */
  clearanceMm: number | null;
  typhoonExposed: boolean;
  shading: Shading | null;
  shadeSource: string | null;
  condition: Condition | null;
  notes: string | null;
}

export interface SurveyRecord {
  status: 'in_progress' | 'done';
  surveyedOn: string | null;
  surveyedBy: string | null;
  surfaces: SurveySurface[];
  supplyPhase: SupplyPhase | null;
  serviceVoltageV: number | null;
  mainBreakerA: number | null;
  serviceDrop: 'overhead' | 'underground' | null;
  panelLocation: string | null;
  spareSlots: number | null;
  meterNumber: string | null;
  meterLocation: string | null;
  existingEarth: 'rod' | 'none' | 'unknown' | null;
  earthLocation: string | null;
  soil: 'soil' | 'clay' | 'sand' | 'rocky' | 'paved' | null;
  inverterLocation: string | null;
  batteryLocation: string | null;
  locationExposure: 'indoor' | 'covered' | 'exposed' | null;
  wifiSignal: 'good' | 'weak' | 'none' | null;
  pvRunM: number | null;
  batteryRunM: number | null;
  acRunM: number | null;
  earthRunM: number | null;
  storeys: number | null;
  roofAccess: string | null;
  notes: string | null;
  updatedAt?: string | null;
}

export const emptySurvey = (): SurveyRecord => ({
  status: 'in_progress',
  surveyedOn: null,
  surveyedBy: null,
  surfaces: [],
  supplyPhase: null,
  serviceVoltageV: null,
  mainBreakerA: null,
  serviceDrop: null,
  panelLocation: null,
  spareSlots: null,
  meterNumber: null,
  meterLocation: null,
  existingEarth: null,
  earthLocation: null,
  soil: null,
  inverterLocation: null,
  batteryLocation: null,
  locationExposure: null,
  wifiSignal: null,
  pvRunM: null,
  batteryRunM: null,
  acRunM: null,
  earthRunM: null,
  storeys: null,
  roofAccess: null,
  notes: null,
});

export function newSurveySurface(n: number, id: string = crypto.randomUUID()): SurveySurface {
  return {
    id,
    name: n === 1 ? 'Main roof' : `Surface ${n}`,
    type: 'roof',
    material: null,
    direction: 'unknown',
    tiltDeg: null,
    lengthMm: null,
    widthMm: null,
    measuredOn: 'roof',
    clearanceMm: null,
    typhoonExposed: false,
    shading: null,
    shadeSource: null,
    condition: null,
    notes: null,
  };
}

/** Photo sections, in the order the form asks for them. */
export const PHOTO_SECTIONS = ['site', 'roof', 'shading', 'main_panel', 'meter', 'earthing', 'equipment', 'route', 'other'] as const;
export type PhotoSection = (typeof PHOTO_SECTIONS)[number];
export const PHOTO_HINT: Record<PhotoSection, string> = {
  site: 'Front of the house from the street, with the house number if there is one.',
  roof: 'Each roof from the ground and from up close: sheets, purlins, rust, leaks.',
  shading: 'Trees, water tanks, taller buildings and antennas that shade the roof.',
  main_panel: 'Main panel board open: the main breaker label (amps) and the free slots.',
  meter: 'The Meralco meter face (meter number readable) and the service drop.',
  earthing: 'Where the earth rod goes, or the existing rod and its clamp.',
  equipment: 'The wall for the inverter and the floor for the battery, with space around them.',
  route: 'The cable route: roof entry, down the wall, into the panel board.',
  other: 'Anything else the engineer should see.',
};
/** Photos the labels must be readable on; these get the blur check. */
export const LABEL_SECTIONS: PhotoSection[] = ['main_panel', 'meter'];

export function defaultClearanceMm(s: Pick<SurveySurface, 'type' | 'typhoonExposed'>): number {
  if (s.type !== 'roof') return 0;
  return s.typhoonExposed ? FIT_TYPHOON_CLEARANCE_MM : FIT_CLEARANCE_MM;
}

/** The surface's depth on the surface itself, mm (a plan depth is corrected for the slope). */
export function depthOnSurfaceMm(s: SurveySurface): number | null {
  if (s.widthMm == null) return null;
  if (s.measuredOn === 'plan' && s.type === 'roof' && s.tiltDeg) return Math.round(slopeLength(s.widthMm, s.tiltDeg));
  return s.widthMm;
}

/** Panels of `panel` that fit the measured surface (doc 02 §7), or null until it is measured. */
export function surfaceFit(s: SurveySurface, panel: Pick<PanelSpec, 'lengthMm' | 'widthMm'>): RectFit | null {
  const depth = depthOnSurfaceMm(s);
  if (!s.lengthMm || !depth) return null;
  return fitRectangle({
    lengthMm: s.lengthMm,
    widthMm: depth,
    panelLengthMm: panel.lengthMm,
    panelWidthMm: panel.widthMm,
    clearanceMm: s.clearanceMm ?? defaultClearanceMm(s),
  });
}

export function fitText(f: RectFit | null): string {
  if (!f) return 'Enter the length and depth to see how many panels fit.';
  if (f.panels === 0) return 'No panel fits after the edge clearance.';
  const parts: string[] = [];
  if (f.portraitRows) parts.push(`${f.portraitRows} portrait row${f.portraitRows > 1 ? 's' : ''} of ${f.perPortraitRow}`);
  if (f.landscapeRows) parts.push(`${f.landscapeRows} landscape row${f.landscapeRows > 1 ? 's' : ''} of ${f.perLandscapeRow}`);
  return `${f.panels} panel${f.panels > 1 ? 's' : ''}: ${parts.join(' + ')}`;
}

/** A measured surface becomes a design surface; it keeps the survey's id so using it again updates it. */
export function toDesignSurface(s: SurveySurface, panel: Pick<PanelSpec, 'lengthMm' | 'widthMm'>): SurfaceInput | null {
  const f = surfaceFit(s, panel);
  if (!f || f.panels === 0) return null;
  return {
    id: s.id,
    name: s.name.trim() || 'Surface',
    type: s.type,
    direction: s.direction,
    orientationFactor: defaultOrientationFactor(s.type, s.direction),
    maxPanels: f.panels,
    panelsPerRow: Math.max(1, f.panelsPerRow),
  };
}

export interface DesignUpdate {
  surfaces: SurfaceInput[];
  /** Surveyed surfaces left out (not measured, or nothing fits), by name. */
  skipped: string[];
  supplyPhase: SupplyPhase | null;
  drawing: Pick<DrawingInfo, 'pvStringM' | 'batteryM' | 'acM'>;
}

/** What "Use in design" changes: the surfaces, the supply phase and the cable runs for the drawings. */
export function designFromSurvey(r: SurveyRecord, panel: Pick<PanelSpec, 'lengthMm' | 'widthMm'>): DesignUpdate {
  const surfaces: SurfaceInput[] = [];
  const skipped: string[] = [];
  for (const s of r.surfaces) {
    const d = toDesignSurface(s, panel);
    if (d) surfaces.push(d);
    else skipped.push(s.name.trim() || 'Surface');
  }
  const drawing: DesignUpdate['drawing'] = {};
  if (r.pvRunM != null) drawing.pvStringM = r.pvRunM;
  if (r.batteryRunM != null) drawing.batteryM = r.batteryRunM;
  if (r.acRunM != null) drawing.acM = r.acRunM;
  return { surfaces, skipped, supplyPhase: r.supplyPhase, drawing };
}

export interface SurveyItem {
  code: string;
  label: string;
  done: boolean;
  /** What is still missing, in plain words. */
  missing?: string;
}

const has = (x: unknown) => x != null && x !== '';

/** The checklist at the top of the survey: what the engineer needs before designing. */
export function surveyChecklist(r: SurveyRecord, photos: Partial<Record<PhotoSection, number>>): SurveyItem[] {
  const n = (s: PhotoSection) => photos[s] ?? 0;
  const unmeasured = r.surfaces.filter((s) => !s.lengthMm || !s.widthMm).map((s) => s.name || 'Surface');
  const unfaced = r.surfaces.filter((s) => s.direction === 'unknown').map((s) => s.name || 'Surface');
  const unshaded = r.surfaces.filter((s) => !s.shading).map((s) => s.name || 'Surface');
  const item = (code: string, label: string, gaps: string[]): SurveyItem => ({ code, label, done: gaps.length === 0, ...(gaps.length ? { missing: gaps.join('; ') } : {}) });
  return [
    item('site', 'Photo of the house', n('site') ? [] : ['a photo from the street']),
    item('surfaces', 'Roofs measured', [
      ...(r.surfaces.length ? [] : ['add at least one roof, wall or carport']),
      ...(unmeasured.length ? [`length and depth of ${unmeasured.join(', ')}`] : []),
      ...(unfaced.length ? [`which way ${unfaced.join(', ')} faces`] : []),
    ]),
    item('roof_photos', 'Roof photos', n('roof') ? [] : ['photos of the roof']),
    item('shading', 'Shading noted', r.surfaces.length ? (unshaded.length ? [`shade on ${unshaded.join(', ')}`] : []) : ['shade on each roof']),
    item('main_panel', 'Main panel board', [
      ...(r.supplyPhase ? [] : ['single or three phase']),
      ...(r.mainBreakerA ? [] : ['main breaker amps']),
      ...(n('main_panel') ? [] : ['a photo of the panel board']),
    ]),
    item('meter', 'Meralco meter', has(r.meterNumber) || n('meter') ? [] : ['the meter number or a photo of the meter']),
    item('earthing', 'Earthing', [...(r.existingEarth ? [] : ['existing earth rod?']), ...(has(r.earthLocation) ? [] : ['where the earth rod goes'])]),
    item('equipment', 'Inverter and battery spot', [...(has(r.inverterLocation) ? [] : ['where the inverter goes']), ...(n('equipment') ? [] : ['a photo of the spot'])]),
    item('runs', 'Cable runs', [...(r.pvRunM != null ? [] : ['roof to inverter (m)']), ...(r.acRunM != null ? [] : ['inverter to panel board (m)'])]),
  ];
}

// ---------------------------------------------------------------- printed survey (A4)

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const dash = (x: unknown, unit = '') => (x == null || x === '' ? '—' : `${esc(x)}${unit}`);
const mm = (x: number | null) => (x == null ? '—' : `${(x / 1000).toLocaleString('en-PH', { maximumFractionDigits: 2 })} m`);

export interface SurveyReportInput {
  companyName: string;
  clientName: string;
  address: string | null;
  record: SurveyRecord;
  panel: Pick<PanelSpec, 'lengthMm' | 'widthMm'> & { label: string };
  checklist: SurveyItem[];
  photos: { section: PhotoSection; caption: string | null; src: string }[];
  printedOn: string;
}

const SECTION_TITLE: Record<PhotoSection, string> = {
  site: 'House',
  roof: 'Roof',
  shading: 'Shading',
  main_panel: 'Main panel board',
  meter: 'Meter',
  earthing: 'Earthing',
  equipment: 'Inverter / battery location',
  route: 'Cable route',
  other: 'Other',
};

export function surveyReportHtml(x: SurveyReportInput): string {
  const r = x.record;
  const rows = (pairs: [string, string][]) => pairs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('');
  const surfaces = r.surfaces
    .map((s) => {
      const f = surfaceFit(s, x.panel);
      return `<tr><td>${esc(s.name)}</td><td>${esc(s.type)}</td><td>${s.material ? esc(MATERIAL_LABEL[s.material]) : '—'}</td><td>${esc(s.direction)}</td><td>${dash(s.tiltDeg, '°')}</td>
        <td>${mm(s.lengthMm)} × ${mm(s.widthMm)}${s.measuredOn === 'plan' ? ' (plan)' : ''}</td><td>${s.clearanceMm ?? defaultClearanceMm(s)} mm</td>
        <td>${s.shading ? esc(SHADING_LABEL[s.shading]) : '—'}${s.shadeSource ? `: ${esc(s.shadeSource)}` : ''}</td><td>${s.condition ? esc(CONDITION_LABEL[s.condition]) : '—'}</td><td>${esc(fitText(f))}</td></tr>`;
    })
    .join('');
  const missing = x.checklist.filter((i) => !i.done);
  const photos = PHOTO_SECTIONS.flatMap((sec) => x.photos.filter((p) => p.section === sec))
    .map((p) => `<figure><img src="${p.src}" alt=""><figcaption>${esc(SECTION_TITLE[p.section])}${p.caption ? `: ${esc(p.caption)}` : ''}</figcaption></figure>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Site survey · ${esc(x.clientName)}</title><style>
@page { size: A4 portrait; margin: 14mm 12mm 16mm; @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 9px Arial; } }
body { font: 11px/1.35 Arial, Helvetica, sans-serif; color: #111; background: #fff; margin: 0; }
h1 { font-size: 18px; margin: 0 0 2px; } h2 { font-size: 13px; margin: 14px 0 4px; border-bottom: 1px solid #999; padding-bottom: 2px; }
table { width: 100%; border-collapse: collapse; } th, td { border: 1px solid #bbb; padding: 3px 5px; text-align: left; vertical-align: top; }
table.kv th { width: 34%; background: #f3f3f3; font-weight: 600; } thead th { background: #f3f3f3; }
.muted { color: #555; } .warn { color: #8a5a00; }
.photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; } figure { margin: 0; break-inside: avoid; }
figure img { width: 100%; height: 150px; object-fit: cover; border: 1px solid #bbb; } figcaption { font-size: 9px; color: #333; }
.foot { margin-top: 14px; font-size: 9px; color: #444; }
</style></head><body>
<h1>Site survey</h1>
<div class="muted">${esc(x.companyName)} · ${esc(x.clientName)}${x.address ? ` · ${esc(x.address)}` : ''}</div>
<div class="muted">Surveyed ${dash(r.surveyedOn)} by ${dash(r.surveyedBy)} · ${r.status === 'done' ? 'Survey complete' : 'Survey in progress'} · Printed ${esc(x.printedOn)}</div>
${missing.length ? `<p class="warn"><strong>Still to collect:</strong> ${missing.map((i) => `${esc(i.label)} (${esc(i.missing ?? '')})`).join('; ')}</p>` : ''}
<h2>Roofs, walls and carports</h2>
<p class="muted">Panels that fit use ${esc(x.panel.label)} (${x.panel.lengthMm} × ${x.panel.widthMm} mm), 20 mm gaps and the edge clearance shown (doc 02 §7). Length is along the eave; depth is eave to ridge, on the roof itself.</p>
${r.surfaces.length ? `<table><thead><tr><th>Surface</th><th>Type</th><th>Material</th><th>Faces</th><th>Tilt</th><th>Length × depth</th><th>Clearance</th><th>Shade</th><th>Condition</th><th>Panels that fit</th></tr></thead><tbody>${surfaces}</tbody></table>` : '<p>No surfaces recorded.</p>'}
<h2>Service entrance and meter</h2>
<table class="kv">${rows([
    ['Supply', r.supplyPhase ? (r.supplyPhase === 'single' ? 'Single phase' : 'Three phase') : '—'],
    ['Voltage measured', dash(r.serviceVoltageV, ' V')],
    ['Main breaker', dash(r.mainBreakerA, ' A')],
    ['Service drop', dash(r.serviceDrop)],
    ['Panel board location', dash(r.panelLocation)],
    ['Spare breaker slots', dash(r.spareSlots)],
    ['Meter number', dash(r.meterNumber)],
    ['Meter location', dash(r.meterLocation)],
  ])}</table>
<h2>Earthing</h2>
<table class="kv">${rows([
    ['Existing earth rod', r.existingEarth === 'rod' ? 'Yes' : r.existingEarth === 'none' ? 'None' : r.existingEarth === 'unknown' ? 'Not known' : '—'],
    ['Earth rod location', dash(r.earthLocation)],
    ['Ground at the rod', dash(r.soil)],
  ])}</table>
<h2>Inverter and battery location</h2>
<table class="kv">${rows([
    ['Inverter', dash(r.inverterLocation)],
    ['Battery', dash(r.batteryLocation)],
    ['Exposure', r.locationExposure === 'indoor' ? 'Indoors' : r.locationExposure === 'covered' ? 'Outdoors, covered' : r.locationExposure === 'exposed' ? 'Outdoors, exposed to sun and rain' : '—'],
    ['Wi-Fi at the inverter', dash(r.wifiSignal)],
  ])}</table>
<h2>Cable runs (one way)</h2>
<table class="kv">${rows([
    ['Roof to inverter (PV)', dash(r.pvRunM, ' m')],
    ['Inverter to battery', dash(r.batteryRunM, ' m')],
    ['Inverter to panel board (AC)', dash(r.acRunM, ' m')],
    ['Earth rod to panel board', dash(r.earthRunM, ' m')],
  ])}</table>
<h2>Access and notes</h2>
<table class="kv">${rows([
    ['Storeys', dash(r.storeys)],
    ['Roof access', dash(r.roofAccess)],
    ['Notes', r.notes ? esc(r.notes).replace(/\n/g, '<br>') : '—'],
  ])}</table>
${photos ? `<h2>Photos</h2><div class="photos">${photos}</div>` : ''}
<p class="foot">Site survey for design only. Prepared for review — must be signed and sealed by a licensed PEE before permit submission.</p>
</body></html>`;
}
