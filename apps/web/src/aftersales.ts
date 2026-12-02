/**
 * After-sales (doc 01 module 11, Phase 3): what happens after handover for one client.
 *
 * - Warranties: panels, inverter, battery and workmanship, with serial numbers and years, starting on
 *   the commissioning date from the Installation tab. Years come from the saved record, else the quote's
 *   warranty text, else the datasheet table below, else blank (enter from the warranty card).
 * - Maintenance: a plan of repeating tasks for PH conditions (dust, typhoons, heat), each with a log
 *   of visits; the next due date is the last visit (or commissioning) plus the interval.
 * - Service tickets: what the client reported, status, photos, warranty claimed and the fix.
 *
 * Datasheet years checked on WARRANTY_SOURCES_CHECKED against the files in the project folder.
 */
import type { BatterySpec, InverterSpec, PanelSpec } from '@armino4/solar-engine';

export const WARRANTY_SOURCES_CHECKED = '2026-12-02';

/** Days before the end of a warranty when it shows as "ending soon". */
export const EXPIRY_WARN_DAYS = 90;
/** Days before a maintenance task is due when it shows as "due soon". */
export const DUE_WARN_DAYS = 14;

// ---------------------------------------------------------------- dates (yyyy-mm-dd, no time zones)

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (s: string) => new Date(`${s}T00:00:00Z`);

/** Adds whole months; the 31st becomes the last day of a shorter month. Fractions of a year round to months. */
export function addMonths(date: string, months: number): string {
  const d = parse(date);
  const m = Math.round(months);
  const y = d.getUTCFullYear();
  const target = d.getUTCMonth() + m;
  const last = new Date(Date.UTC(y, target + 1, 0)).getUTCDate();
  return isoDate(new Date(Date.UTC(y, target, Math.min(d.getUTCDate(), last))));
}
export const addYears = (date: string, years: number) => addMonths(date, years * 12);
export const daysBetween = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);

// ---------------------------------------------------------------- warranties

export type WarrantyCode = 'panels' | 'inverter' | 'battery' | 'workmanship' | string;

export interface WarrantyRecord {
  code: WarrantyCode;
  label: string;
  product: string | null;
  serials: string | null;
  /** Blank = commissioning date. */
  startOn: string | null;
  productYears: number | null;
  /** Panels: linear power output warranty. */
  performanceYears: number | null;
  registeredOn: string | null;
  notes: string | null;
  updatedAt?: string | null;
  /** Not in the database yet (a suggestion from the design). */
  unsaved?: boolean;
}

interface DatasheetWarranty {
  productYears: number;
  performanceYears?: number;
  source: string;
  note?: string;
}

/**
 * Warranty years printed on the datasheets in the project folder. Brands not listed here print no
 * warranty on their datasheet (or the sheet is a scan): enter the years from the warranty card.
 */
export const WARRANTY_SOURCES: { kind: 'panels' | 'inverter'; brand: string; w: DatasheetWarranty }[] = [
  { kind: 'panels', brand: 'JinKo', w: { productYears: 12, performanceYears: 30, source: 'JinKo Tiger Neo JKM605-630N-66HL4M-BDV and JKM570-590N-72HL4-V datasheets' } },
  { kind: 'panels', brand: 'Trina Solar', w: { productYears: 12, performanceYears: 30, source: 'Trina 650 W datasheet' } },
  { kind: 'panels', brand: 'LONGi', w: { productYears: 15, performanceYears: 30, source: 'LONGi 650-680 W datasheet' } },
  { kind: 'panels', brand: 'Seraphim', w: { productYears: 15, performanceYears: 30, source: 'Seraphim 625-650 W datasheet' } },
  {
    kind: 'panels',
    brand: 'AE Solar',
    w: { productYears: 15, performanceYears: 30, source: 'AE Solar 630-650 W datasheet', note: 'Datasheet: regular product warranty 15 years, up to 30 under conditions.' },
  },
  {
    kind: 'inverter',
    brand: 'Deye',
    w: { productYears: 5, source: 'Deye SG01LP1 / SG05LP1 / SG06 datasheets', note: 'Datasheet: 5 years, up to 10 depending on the country. Confirm the Philippine term with the distributor.' },
  },
];

const sameBrand = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export function datasheetWarranty(kind: 'panels' | 'inverter', brand: string): DatasheetWarranty | null {
  return WARRANTY_SOURCES.find((x) => x.kind === kind && sameBrand(x.brand, brand))?.w ?? null;
}

/** "12 years product, 30 years output" → 12 and 30; "2 years on installation" → 2. */
export function yearsFromText(text: string | undefined | null): { first: number | null; second: number | null } {
  const ys = [...(text ?? '').matchAll(/(\d{1,2}(?:\.\d)?)\s*-?\s*(?:years?|yrs?|y\b)/gi)].map((m) => Number(m[1]));
  return { first: ys[0] ?? null, second: ys[1] ?? null };
}

/** "GoodWe" + "GoodWe ES Uniq 10 kW" reads once. */
export const named = (brand: string, model: string) => (model.toLowerCase().startsWith(brand.toLowerCase()) ? model : `${brand} ${model}`);

export interface WarrantyContext {
  panel: PanelSpec;
  panels: number;
  inverter: InverterSpec;
  battery: BatterySpec | null;
  batteryCount: number;
  /** Warranty text typed on the Quote tab. */
  quote?: { panels?: string; inverter?: string; battery?: string; workmanship?: string };
}

export const WARRANTY_ORDER = ['panels', 'inverter', 'battery', 'workmanship'];

/** The four standard warranties for the installed design, filled from the quote text or the datasheets. */
export function suggestedWarranties(ctx: WarrantyContext): WarrantyRecord[] {
  const q = ctx.quote ?? {};
  const base = { serials: null, startOn: null, registeredOn: null, unsaved: true };
  const fromQuoteOr = (text: string | undefined, ds: DatasheetWarranty | null, withPerf: boolean) => {
    const t = yearsFromText(text);
    if (t.first != null) return { productYears: t.first, performanceYears: withPerf ? t.second : null, notes: `From the quote: ${text!.trim()}` };
    if (ds) return { productYears: ds.productYears, performanceYears: withPerf ? (ds.performanceYears ?? null) : null, notes: [`From the ${ds.source}.`, ds.note].filter(Boolean).join(' ') };
    return { productYears: null, performanceYears: null, notes: null };
  };
  const out: WarrantyRecord[] = [
    {
      ...base,
      code: 'panels',
      label: 'Solar panels',
      product: `${ctx.panels} × ${named(ctx.panel.brand, ctx.panel.model)}`,
      ...fromQuoteOr(q.panels, datasheetWarranty('panels', ctx.panel.brand), true),
    },
    {
      ...base,
      code: 'inverter',
      label: 'Inverter',
      product: named(ctx.inverter.brand, ctx.inverter.model),
      ...fromQuoteOr(q.inverter, datasheetWarranty('inverter', ctx.inverter.brand), false),
    },
  ];
  if (ctx.battery && ctx.batteryCount > 0) {
    const b = ctx.battery;
    out.push({
      ...base,
      code: 'battery',
      label: 'Battery',
      product: `${ctx.batteryCount} × ${named(b.brand, b.model)}`,
      ...fromQuoteOr(q.battery, b.warrantyYears ? { productYears: b.warrantyYears, source: `${b.brand} datasheet (catalog)` } : null, false),
    });
  }
  const wm = yearsFromText(q.workmanship);
  out.push({
    ...base,
    code: 'workmanship',
    label: 'Workmanship (installer)',
    product: 'Installation, wiring, mounting and roof penetrations',
    productYears: wm.first,
    performanceYears: null,
    notes: wm.first != null ? `From the quote: ${q.workmanship!.trim()}` : null,
  });
  return out;
}

/** Saved rows win; the suggestions fill in the standard warranties not saved yet. */
export function mergeWarranties(saved: WarrantyRecord[], suggested: WarrantyRecord[]): WarrantyRecord[] {
  const byCode = new Map(saved.map((w) => [w.code, w]));
  const std = suggested.map((s) => byCode.get(s.code) ?? s);
  const extra = saved.filter((w) => !suggested.some((s) => s.code === w.code));
  const rank = (c: string) => (WARRANTY_ORDER.includes(c) ? WARRANTY_ORDER.indexOf(c) : 99);
  return [...std, ...extra].sort((a, b) => rank(a.code) - rank(b.code) || a.label.localeCompare(b.label));
}

export type CoverStatus = 'active' | 'ending' | 'expired' | 'no_start' | 'no_years';

export const COVER_LABEL: Record<CoverStatus, string> = {
  active: 'Covered',
  ending: 'Ending soon',
  expired: 'Expired',
  no_start: 'Not commissioned',
  no_years: 'Years not entered',
};

export interface WarrantyView {
  w: WarrantyRecord;
  start: string | null;
  productEnd: string | null;
  performanceEnd: string | null;
  status: CoverStatus;
  /** Days left on the product warranty (negative = days since it ended). */
  daysLeft: number | null;
}

export function warrantyView(w: WarrantyRecord, commissionedOn: string | null, today: string): WarrantyView {
  const start = w.startOn || commissionedOn || null;
  const productEnd = start && w.productYears ? addYears(start, w.productYears) : null;
  const performanceEnd = start && w.performanceYears ? addYears(start, w.performanceYears) : null;
  if (!start) return { w, start, productEnd, performanceEnd, status: 'no_start', daysLeft: null };
  if (!productEnd) return { w, start, productEnd, performanceEnd, status: 'no_years', daysLeft: null };
  const daysLeft = daysBetween(today, productEnd);
  const status: CoverStatus = daysLeft < 0 ? 'expired' : daysLeft <= EXPIRY_WARN_DAYS ? 'ending' : 'active';
  return { w, start, productEnd, performanceEnd, status, daysLeft };
}

// ---------------------------------------------------------------- maintenance

export interface TaskDef {
  code: string;
  title: string;
  /** Default interval, months. */
  everyMonths: number;
  /** What the visit covers. */
  steps: string[];
  /** Only with a battery. */
  battery?: boolean;
}

/**
 * Default plan for a home system in Metro Manila conditions (dust and soot, habagat and typhoon season
 * June to November, hot roofs). The installer can change how often each task repeats, or switch it off.
 */
export const TASKS: TaskDef[] = [
  {
    code: 'monitoring_review',
    title: 'Production review (remote)',
    everyMonths: 3,
    steps: [
      'Compare the app’s kWh with the expected production for the season; a drop over 10 % needs a visit',
      'Check the inverter log for alarms, grid trips and offline days',
      'Ask the client about brownouts and anything unusual',
    ],
  },
  {
    code: 'panel_cleaning',
    title: 'Panel cleaning',
    everyMonths: 6,
    steps: [
      'Clean with soft brush and clean water in the early morning; no pressure washer, soap or walking on panels',
      'Look for cracked glass, hot spots, browning and bird nests under the array',
    ],
  },
  {
    code: 'inverter_battery_check',
    title: 'Inverter and battery check',
    everyMonths: 6,
    steps: [
      'Clear dust from vents and fans; check clearances are still free',
      'Read alarms and firmware version; update if the maker advises',
      'Battery (if any): state of health, cell voltages and temperature from the BMS; no swelling or smell',
    ],
  },
  {
    code: 'pre_typhoon_inspection',
    title: 'Roof and mounting inspection (before typhoon season)',
    everyMonths: 12,
    steps: [
      'Clamps, rails and anchors tight; no rust or missing bolts',
      'Roof penetrations still sealed, no leaks inside',
      'PV cables clipped and off the roof sheet; MC4 connectors not cracked or discoloured',
    ],
  },
  {
    code: 'electrical_test',
    title: 'Electrical check and earth test',
    everyMonths: 12,
    steps: [
      'String Voc and Isc against the commissioning report (Installation tab)',
      'Terminals and breakers re-torqued; no heat marks (thermal camera if available)',
      'SPD indicators green; isolators and labels intact',
      'Earth resistance with a 3-pole tester, under 5 Ω',
    ],
  },
];

export interface TaskRecord {
  code: string;
  everyMonths: number;
  enabled: boolean;
  notes: string | null;
  unsaved?: boolean;
}

export interface VisitRecord {
  id: string;
  taskCode: string;
  doneOn: string;
  doneBy: string | null;
  notes: string | null;
  createdBy?: string | null;
}

export type DueStatus = 'ok' | 'due_soon' | 'overdue' | 'no_start' | 'off';

export const DUE_LABEL: Record<DueStatus, string> = {
  ok: 'On schedule',
  due_soon: 'Due soon',
  overdue: 'Overdue',
  no_start: 'After commissioning',
  off: 'Off',
};

export interface TaskView {
  def: TaskDef;
  record: TaskRecord;
  lastDone: VisitRecord | null;
  nextDue: string | null;
  status: DueStatus;
  /** Days until due (negative = overdue by). */
  daysLeft: number | null;
  visits: VisitRecord[];
}

export function taskViews(records: TaskRecord[], visits: VisitRecord[], hasBattery: boolean, commissionedOn: string | null, today: string): TaskView[] {
  return TASKS.filter((t) => !t.battery || hasBattery).map((def) => {
    const record = records.find((r) => r.code === def.code) ?? { code: def.code, everyMonths: def.everyMonths, enabled: true, notes: null, unsaved: true };
    const mine = visits.filter((x) => x.taskCode === def.code).sort((a, b) => b.doneOn.localeCompare(a.doneOn));
    const lastDone = mine[0] ?? null;
    const from = lastDone?.doneOn ?? commissionedOn;
    const nextDue = from ? addMonths(from, record.everyMonths) : null;
    const daysLeft = nextDue ? daysBetween(today, nextDue) : null;
    const status: DueStatus = !record.enabled ? 'off' : daysLeft == null ? 'no_start' : daysLeft < 0 ? 'overdue' : daysLeft <= DUE_WARN_DAYS ? 'due_soon' : 'ok';
    return { def, record, lastDone, nextDue, status, daysLeft, visits: mine };
  });
}

// ---------------------------------------------------------------- service tickets

export type TicketStatus = 'open' | 'scheduled' | 'in_progress' | 'waiting_parts' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'urgent';

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  scheduled: 'Visit scheduled',
  in_progress: 'Being fixed',
  waiting_parts: 'Waiting for parts',
  resolved: 'Resolved',
  closed: 'Closed',
};
export const TICKET_STATUSES = Object.keys(TICKET_STATUS_LABEL) as TicketStatus[];
export const PRIORITY_LABEL: Record<TicketPriority, string> = { low: 'Low', normal: 'Normal', urgent: 'Urgent' };

export const CATEGORIES: { code: string; label: string; warranty?: WarrantyCode }[] = [
  { code: 'no_power', label: 'No solar power / system off' },
  { code: 'low_output', label: 'Lower production than expected', warranty: 'panels' },
  { code: 'inverter_alarm', label: 'Inverter alarm or error code', warranty: 'inverter' },
  { code: 'battery', label: 'Battery not charging or backup not working', warranty: 'battery' },
  { code: 'monitoring', label: 'App / monitoring offline' },
  { code: 'roof_leak', label: 'Roof leak', warranty: 'workmanship' },
  { code: 'damage', label: 'Physical damage (typhoon, impact, animals)' },
  { code: 'breaker_trip', label: 'Breaker or SPD tripping', warranty: 'workmanship' },
  { code: 'other', label: 'Other' },
];
export const categoryLabel = (code: string) => CATEGORIES.find((c) => c.code === code)?.label ?? code;

export interface TicketRecord {
  id: string;
  title: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  description: string | null;
  reportedOn: string;
  reportedBy: string | null;
  visitOn: string | null;
  assignedTo: string | null;
  warrantyCode: string | null;
  resolution: string | null;
  resolvedOn: string | null;
  costPhp: number | null;
  chargeable: boolean;
  createdAt?: string;
  updatedAt?: string | null;
  /** 'portal' = the client reported it on their portal link (migration 30). */
  source?: 'staff' | 'portal';
  /** Mobile number the client typed on the portal. */
  reporterContact?: string | null;
}

export const isOpen = (t: Pick<TicketRecord, 'status'>) => t.status !== 'resolved' && t.status !== 'closed';

/** Days a ticket has been open (or took to resolve). */
export const ticketAge = (t: Pick<TicketRecord, 'reportedOn' | 'resolvedOn'>, today: string) => daysBetween(t.reportedOn, t.resolvedOn ?? today);

/** Status rules when a ticket changes: resolving stamps the date; reopening clears it; a visit date schedules it. */
export function nextTicket(cur: TicketRecord, patch: Partial<TicketRecord>, today: string): TicketRecord {
  const n = { ...cur, ...patch };
  if (patch.status && !isOpen(n) && !n.resolvedOn) n.resolvedOn = today < n.reportedOn ? n.reportedOn : today;
  if (patch.status && isOpen(n)) n.resolvedOn = null;
  if (patch.visitOn && n.status === 'open') n.status = 'scheduled';
  return n;
}

// ---------------------------------------------------------------- alerts

export interface Alert {
  level: 'fail' | 'warn';
  kind: 'warranty' | 'maintenance' | 'ticket' | 'claim';
  text: string;
}

const inDays = (d: number) => (d === 0 ? 'today' : d > 0 ? `in ${d} day${d === 1 ? '' : 's'}` : `${-d} day${d === -1 ? '' : 's'} ago`);

export function alerts(warranties: WarrantyView[], tasks: TaskView[], tickets: TicketRecord[], today: string): Alert[] {
  const out: Alert[] = [];
  for (const t of tickets.filter(isOpen)) {
    const age = ticketAge(t, today);
    if (t.priority === 'urgent') out.push({ level: 'fail', kind: 'ticket', text: `Urgent ticket open ${age} day${age === 1 ? '' : 's'}: ${t.title}` });
    else if (age > 7 && !t.visitOn) out.push({ level: 'warn', kind: 'ticket', text: `Ticket open ${age} days with no visit set: ${t.title}` });
  }
  for (const t of tasks) {
    if (t.status === 'overdue') out.push({ level: 'fail', kind: 'maintenance', text: `${t.def.title} overdue since ${t.nextDue}` });
    else if (t.status === 'due_soon') out.push({ level: 'warn', kind: 'maintenance', text: `${t.def.title} due ${inDays(t.daysLeft!)} (${t.nextDue})` });
  }
  for (const w of warranties) {
    if (w.status === 'ending') out.push({ level: 'warn', kind: 'warranty', text: `${w.w.label} warranty ends ${inDays(w.daysLeft!)} (${w.productEnd})` });
    else if (w.status === 'expired' && w.daysLeft! > -365) out.push({ level: 'warn', kind: 'warranty', text: `${w.w.label} warranty ended ${w.productEnd}` });
  }
  return out;
}

// ---------------------------------------------------------------- after-sales record (A4)

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const yrs = (n: number | null) => (n == null ? '—' : `${n} yr${n === 1 ? '' : 's'}`);
const peso = (n: number) => `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface RecordInput {
  clientName: string;
  siteAddress: string;
  companyName?: string;
  systemText: string;
  commissionedOn: string | null;
  warranties: WarrantyView[];
  tasks: TaskView[];
  tickets: TicketRecord[];
  printedOn: string;
  photos: { ticket: string; caption: string; src: string }[];
}

export function afterSalesRecordHtml(r: RecordInput): string {
  const title = `After-sales record · ${r.clientName || 'Client'}`;
  const wRows = r.warranties
    .map(
      (v) => `<tr class="${v.status}"><td><strong>${esc(v.w.label)}</strong><br>${esc(v.w.product ?? '—')}</td>
<td class="serials">${v.w.serials ? esc(v.w.serials).replace(/\n/g, '<br>') : '—'}</td>
<td class="nw">${v.start ?? '—'}</td><td class="r">${yrs(v.w.productYears)}</td><td class="nw">${v.productEnd ?? '—'}</td>
<td class="nw">${v.w.performanceYears ? `${yrs(v.w.performanceYears)}<br>to ${v.performanceEnd ?? '—'}` : '—'}</td>
<td>${COVER_LABEL[v.status]}${v.w.registeredOn ? `<br><small>registered ${v.w.registeredOn}</small>` : ''}</td></tr>${
        v.w.notes ? `<tr class="note"><td></td><td colspan="6">${esc(v.w.notes)}</td></tr>` : ''
      }`,
    )
    .join('');
  const tRows = r.tasks
    .map(
      (t) => `<tr class="${t.status}"><td><strong>${esc(t.def.title)}</strong><br><small>${t.def.steps.map(esc).join('; ')}</small></td>
<td class="nw">${t.record.enabled ? `every ${t.record.everyMonths} mo` : 'off'}</td><td class="nw">${t.lastDone?.doneOn ?? '—'}</td>
<td class="nw">${t.record.enabled ? (t.nextDue ?? '—') : '—'}</td><td>${DUE_LABEL[t.status]}</td></tr>`,
    )
    .join('');
  const visits = r.tasks
    .flatMap((t) => t.visits.map((x) => ({ ...x, title: t.def.title })))
    .sort((a, b) => b.doneOn.localeCompare(a.doneOn))
    .slice(0, 40);
  const vRows = visits.map((x) => `<tr><td class="nw">${x.doneOn}</td><td>${esc(x.title)}</td><td>${esc(x.doneBy ?? '—')}</td><td>${esc(x.notes ?? '')}</td></tr>`).join('');
  const kRows = [...r.tickets]
    .sort((a, b) => b.reportedOn.localeCompare(a.reportedOn))
    .map(
      (t) => `<tr><td class="nw">${t.reportedOn}</td><td><strong>${esc(t.title)}</strong><br><small>${esc(categoryLabel(t.category))}${
        t.warrantyCode ? ` · warranty claim: ${esc(r.warranties.find((w) => w.w.code === t.warrantyCode)?.w.label ?? t.warrantyCode)}` : ''
      }</small>${t.description ? `<br>${esc(t.description)}` : ''}</td>
<td>${TICKET_STATUS_LABEL[t.status]}${t.priority === 'urgent' ? '<br><strong>Urgent</strong>' : ''}</td><td class="nw">${t.resolvedOn ?? '—'}</td>
<td>${t.resolution ? esc(t.resolution) : '—'}${t.costPhp != null ? `<br><small>${peso(t.costPhp)}${t.chargeable ? ', charged to client' : ', no charge'}</small>` : ''}</td></tr>`,
    )
    .join('');
  const photos = r.photos.length
    ? `<h2>Service photos</h2><div class="photos">${r.photos
        .map((p) => `<figure><img src="${p.src}" alt=""><figcaption>${esc(p.ticket)}${p.caption ? ` · ${esc(p.caption)}` : ''}</figcaption></figure>`)
        .join('')}</div>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page { size: A4 portrait; margin: 14mm 12mm 16mm;
  @bottom-left { content: "${esc(title).replace(/"/g, '')}"; font: 8pt Arial, sans-serif; color: #555; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, sans-serif; color: #555; } }
html, body { background: #fff; color: #000; margin: 0; font: 9pt Arial, Helvetica, sans-serif; }
h1 { font-size: 15pt; margin: 0 0 2mm; } h2 { font-size: 11pt; margin: 5mm 0 2mm; border-bottom: 0.4mm solid #000; break-after: avoid; }
.meta { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 1mm 4mm; }
.meta span { color: #555; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th, td { border: 0.3mm solid #999; padding: 1.2mm 1.5mm; text-align: left; vertical-align: top; }
th { background: #eee; font-size: 8pt; }
td.r { text-align: right; } td.nw { white-space: nowrap; } td.serials { font-family: monospace; font-size: 7.5pt; }
tr { break-inside: avoid; }
tr.expired td:last-child, tr.overdue td:last-child { color: #b00; font-weight: bold; }
tr.ending td:last-child, tr.due_soon td:last-child { color: #a60; font-weight: bold; }
tr.note td { font-size: 8pt; color: #444; border-top: 0; }
small { color: #444; }
.photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
figure { margin: 0; break-inside: avoid; } figure img { width: 100%; height: 45mm; object-fit: cover; border: 0.3mm solid #999; }
figcaption { font-size: 7.5pt; color: #444; }
.sign { margin-top: 10mm; display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; }
.sign div { border-top: 0.3mm solid #000; padding-top: 1mm; color: #555; }
.foot { margin-top: 4mm; color: #444; font-size: 8pt; }
</style></head><body>
<h1>After-sales record</h1>
<div class="meta">
<span>Client</span><strong>${esc(r.clientName || 'Client')}</strong>
<span>Installer</span><strong>${esc(r.companyName ?? '—')}</strong>
<span>Site</span><strong>${esc(r.siteAddress || '—')}</strong>
<span>Commissioned</span><strong>${r.commissionedOn ?? 'not yet'}</strong>
<span>System</span><strong>${esc(r.systemText)}</strong>
<span>Printed</span><strong>${r.printedOn}</strong>
</div>
<h2>Warranties</h2>
<table><thead><tr><th>Item</th><th>Serial numbers</th><th>Starts</th><th>Product</th><th>Ends</th><th>Power output</th><th>Status</th></tr></thead><tbody>${wRows}</tbody></table>
<p class="foot">Warranties start on the commissioning date unless another start date is shown. Terms are the maker’s warranty card; some makers need the product registered within a set time. Keep this record and the warranty cards together.</p>
<h2>Maintenance plan</h2>
<table><thead><tr><th>Task</th><th>How often</th><th>Last done</th><th>Next due</th><th>Status</th></tr></thead><tbody>${tRows}</tbody></table>
${vRows ? `<h2>Maintenance visits</h2><table><thead><tr><th>Date</th><th>Task</th><th>By</th><th>Notes</th></tr></thead><tbody>${vRows}</tbody></table>` : ''}
<h2>Service tickets</h2>
${kRows ? `<table><thead><tr><th>Reported</th><th>Issue</th><th>Status</th><th>Resolved</th><th>Resolution</th></tr></thead><tbody>${kRows}</tbody></table>` : '<p>No service tickets.</p>'}
${photos}
<div class="sign"><div>For the installer / date</div><div>Client / date</div></div>
<p class="foot">Do not open the inverter, battery or DC boxes yourself; switch off the AC breaker and the DC isolators and call the installer. Warranty years checked against datasheets ${WARRANTY_SOURCES_CHECKED}.</p>
</body></html>`;
}

/** Alerts for every client with after-sales records or a commissioning date, worst first (Clients list). */
export function companyAlerts(
  clients: Record<string, { commissionedOn: string | null; warranties: WarrantyRecord[]; tasks: TaskRecord[]; visits: VisitRecord[]; tickets: TicketRecord[]; hasBattery: boolean }>,
  now: Date,
): { clientId: string; alerts: Alert[] }[] {
  const today = isoDate(now);
  return Object.entries(clients)
    .map(([clientId, x]) => {
      const ws = x.warranties.map((w) => warrantyView(w, x.commissionedOn, today));
      const ts = x.commissionedOn || x.visits.length ? taskViews(x.tasks, x.visits, x.hasBattery, x.commissionedOn, today) : [];
      return { clientId, alerts: alerts(ws, ts, x.tickets, today) };
    })
    .filter((x) => x.alerts.length > 0)
    .sort((a, b) => b.alerts.filter((y) => y.level === 'fail').length - a.alerts.filter((y) => y.level === 'fail').length || b.alerts.length - a.alerts.length);
}
