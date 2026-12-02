/**
 * Net-metering paperwork pack (doc 01 module 9, doc 05 "Meralco"): everything an installer files with
 * Meralco for one client, filled in from the saved design. Pure functions, like the drawing set: the
 * web app prints the HTML to PDF (A4 portrait), and a server can render the same pages later.
 *
 * What Meralco asks for was read on MERALCO_NM_CHECKED from Meralco's "RE Net-Metering Application"
 * page and the two June 2026 PDFs it links (Net Metering Application Form for Solar PV Systems and
 * Documentary Requirements Checklist). Meralco's own form must still be used: the pack is the
 * filled-in data to copy onto it, plus the authorization letter, a technical summary and a checklist.
 *
 * Where doc 05 and Meralco's June 2026 checklist differ, the pack lists both and says so
 * (DOC05_CONFLICTS); it does not pick one.
 */
import { namedStrings, type DrawingSurface } from './drawings/index.js';
import { panelCode } from './production.js';
import { PEE_DISCLAIMER } from './quote.js';
import type { DesignOption } from './sizing.js';
import type { SupplyPhase } from './types.js';

export const MERALCO_NM_CHECKED = '2026-12-02';

const MERALCO_PAGE = 'https://www.meralco.com.ph/residential/energy-solutions/solar-and-renewables/re-net-metering-application';

/** The forms on Meralco's page, as read on MERALCO_NM_CHECKED. */
export const MERALCO_NM_FORMS = [
  {
    code: 'application_form',
    name: 'Net Metering Application Form for Solar PV Systems',
    version: 'June 2026',
    url: 'https://www.meralco.com.ph/uploads/documents/legacy-documents/v3/net-metering/3b/meralco-doc-3b89fc1f6f585fa6.pdf',
  },
  {
    code: 'req_checklist',
    name: 'Documentary Requirements Checklist',
    version: 'June 2026',
    url: 'https://www.meralco.com.ph/uploads/documents/legacy-documents/v3/net-metering/d1/meralco-doc-d16de1e97a4937d1.pdf',
  },
  {
    code: 'annex',
    name: 'Application Annex (several panel, inverter or battery models)',
    version: 'June 2026',
    url: 'https://www.meralco.com.ph/uploads/documents/legacy-documents/v3/net-metering/36/meralco-doc-36720039cf9ed31d.pdf',
  },
] as const;

export const MERALCO_NM_SOURCE = MERALCO_PAGE;

/**
 * Meralco's indicative hosting capacity per distribution transformer, single phase (Hosting Capacity
 * Table for DOE Requirement, read 2026-12-02). Meralco can approve less than asked when the
 * transformer is full; the Distribution Impact Study decides.
 */
export const MERALCO_HOSTING_1PH: { kva: number; kw: number }[] = [
  { kva: 10, kw: 7 },
  { kva: 15, kw: 7 },
  { kva: 25, kw: 10 },
  { kva: 50, kw: 19 },
  { kva: 100, kw: 38 },
];

/** Net-metering ceiling per qualified end-user (RA 9513 / ERC rules). Doc 05 says DOE 2026 raised it: see DOC05_CONFLICTS. */
export const NET_METERING_CAP_KW = 100;

/** Where doc 05 and Meralco's June 2026 papers differ. Shown on the pack; Billy to decide which is current. */
export const DOC05_CONFLICTS: string[] = [
  'Doc 05 lists an as-built single-line diagram signed and sealed by a PEE and the engineer’s Certificate of Compliance for net metering. Meralco’s June 2026 checklist does not list either (only the CFEI, the Net Metering Agreement and the ERC fee). The pack includes both to be safe.',
  'Doc 05 says the 100 kW net-metering cap was raised per DOE 2026. Meralco’s page (read 2026-12-02) gives no cap, only transformer hosting limits. The app still flags systems over 100 kW.',
  'Doc 05 puts the export credit at about ₱5–6/kWh. Meralco credits the monthly blended generation cost; the app’s savings use ₱10.63/kWh (Meralco generation charge, Nov 2026) as a proxy.',
];

export type ApplicantType = 'owner' | 'lessee' | 'non_residential';
export type InstallationType = 'rooftop' | 'ground' | 'floating';

export const APPLICANT_LABEL: Record<ApplicantType, string> = {
  owner: 'Residential – Individual (Owner)',
  lessee: 'Residential – Individual (Lessee)',
  non_residential: 'Non-residential',
};
export const INSTALLATION_LABEL: Record<InstallationType, string> = { rooftop: 'Rooftop', ground: 'Ground-mounted', floating: 'Floating' };

/** What the installer types in for the pack (the rest comes from the design). Stored per client. */
export interface NetMeteringForm {
  applicantType: ApplicantType;
  /** Customer Account Number (CAN) on the Meralco bill. */
  can: string;
  /** Service ID Number on the Meralco bill. */
  serviceId: string;
  customerName: string;
  serviceAddress: string;
  contact: string;
  email: string;
  installationType: InstallationType;
  /** YYYY-MM-DD or ''. */
  installStart: string;
  installEnd: string;
  /** Customer wants a Renewable Energy Certificate (REC) meter. No: Meralco's notarized affidavit and waiver. */
  recMeter: boolean;
  /** Someone files for the customer (usually the installer). */
  useRepresentative: boolean;
  repName: string;
  repPosition: string;
  repContact: string;
  repEmail: string;
  repIdType: string;
  repIdNo: string;
  /** Residential: Authorization Letter or Special Power of Attorney. */
  authKind: 'letter' | 'spa';
  /** Who signs the Net Metering Agreement. */
  nmaSignatory: 'customer' | 'representative';
  /** Distribution transformer rating, kVA, if known (hosting capacity check). */
  transformerKva: number | null;
}

export function defaultNetMeteringForm(seed: Partial<NetMeteringForm> = {}): NetMeteringForm {
  return {
    applicantType: 'owner',
    can: '',
    serviceId: '',
    customerName: '',
    serviceAddress: '',
    contact: '',
    email: '',
    installationType: 'rooftop',
    installStart: '',
    installEnd: '',
    recMeter: true,
    useRepresentative: true,
    repName: '',
    repPosition: '',
    repContact: '',
    repEmail: '',
    repIdType: '',
    repIdNo: '',
    authKind: 'letter',
    nmaSignatory: 'customer',
    transformerKva: null,
    ...seed,
  };
}

export interface NetMeteringSystem {
  panel: { brand: string; model: string; wp: number; count: number; kWp: number };
  inverter: {
    brand: string;
    model: string;
    acKwPerUnit: number;
    units: number;
    ratedVoltageV: string;
    frequencyHz: number;
    phase: 'Single phase' | 'Three phase';
    totalAcKw: number;
  };
  battery: null | {
    brand: string;
    model: string;
    unitsInSeries: number;
    nominalVPerUnit: number;
    parallelStrings: number;
    ahPerUnit: number;
    kwhPerUnit: number;
    transferSwitch: 'Automatic';
    totalKwh: number;
  };
  /** DC ÷ AC. */
  dcAcRatio: number;
  /** The app's estimate, kWh per year (doc 02 §3). */
  annualKwh: number;
  /** Several models of one kind: Meralco's Application Annex is needed. */
  annexNeeded: boolean;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
/** Catalog models often start with the brand ("GoodWe ES Uniq 12 kW"); Meralco's form has both boxes. */
const noBrand = (brand: string, model: string) => (model.toLowerCase().startsWith(`${brand.toLowerCase()} `) ? model.slice(brand.length + 1) : model);

/** Section III of Meralco's form, from one design option. One inverter per design (doc 02). */
export function netMeteringSystem(option: DesignOption, supplyPhase: SupplyPhase): NetMeteringSystem {
  const p = option.panel;
  const inv = option.inverter;
  const count = option.production.panels;
  const kWp = r2((count * p.watts) / 1000);
  const three = inv.phase === 'three' || supplyPhase === 'three';
  const b = option.battery;
  return {
    panel: { brand: p.brand, model: noBrand(p.brand, panelCode(p) || p.model), wp: p.watts, count, kWp },
    inverter: {
      brand: inv.brand,
      model: noBrand(inv.brand, inv.model),
      acKwPerUnit: inv.acKw,
      units: 1,
      ratedVoltageV: three ? '400 (230 line to neutral)' : '230',
      frequencyHz: 60,
      phase: three ? 'Three phase' : 'Single phase',
      totalAcKw: inv.acKw,
    },
    battery:
      option.batteryCount > 0
        ? {
            brand: b.brand,
            model: noBrand(b.brand, b.model),
            // The engine counts whole units on the inverter's battery bus: LV packs in parallel; an HV
            // stack is one catalog unit. Check the real wiring against sheet E-4.
            unitsInSeries: 1,
            nominalVPerUnit: b.nominalV,
            parallelStrings: option.batteryCount,
            ahPerUnit: b.ah,
            kwhPerUnit: b.kwh,
            transferSwitch: 'Automatic',
            totalKwh: r2(option.batteryKwh),
          }
        : null,
    dcAcRatio: r2(kWp / inv.acKw),
    annualKwh: Math.round(option.production.dailyKwh * 365),
    annexNeeded: false,
  };
}

export interface NetMeteringWarning {
  level: 'info' | 'warn' | 'fail';
  text: string;
}

/** What could stop or shrink the approval, plus missing data. */
export function netMeteringWarnings(sys: NetMeteringSystem, form: NetMeteringForm, ctx: { blockingChecks: number; exportMode: 'zero' | 'net-metering' }): NetMeteringWarning[] {
  const w: NetMeteringWarning[] = [];
  if (ctx.exportMode !== 'net-metering')
    w.push({ level: 'warn', text: 'The design is set to zero export. Set Export to net metering in Project & assumptions so savings, permits and this pack agree.' });
  if (ctx.blockingChecks > 0) w.push({ level: 'fail', text: `${ctx.blockingChecks} safety check(s) fail. Fix them before filing: the drawings say NOT FOR PERMIT.` });
  if (sys.inverter.totalAcKw > NET_METERING_CAP_KW)
    w.push({ level: 'fail', text: `Inverter output ${sys.inverter.totalAcKw} kW is over the ${NET_METERING_CAP_KW} kW net-metering limit.` });
  const tx = form.transformerKva;
  if (sys.inverter.phase === 'Single phase') {
    const row = tx ? [...MERALCO_HOSTING_1PH].reverse().find((r) => r.kva <= tx) : null;
    if (row && sys.inverter.totalAcKw > row.kw)
      w.push({ level: 'warn', text: `Meralco’s indicative hosting capacity for a ${tx} kVA transformer is ${row.kw} kW, below this ${sys.inverter.totalAcKw} kW inverter. Meralco may approve less, or ask for a study.` });
    else if (!tx && sys.inverter.totalAcKw > MERALCO_HOSTING_1PH[0]!.kw)
      w.push({ level: 'info', text: `Above ${MERALCO_HOSTING_1PH[0]!.kw} kW: on a 10–15 kVA transformer Meralco may approve less. Enter the transformer kVA (on the pole tag) to check.` });
  }
  const missing: string[] = [];
  if (!form.customerName.trim()) missing.push('customer name');
  if (!form.can.trim()) missing.push('Customer Account Number (CAN)');
  if (!form.serviceId.trim()) missing.push('Service ID Number');
  if (!form.serviceAddress.trim()) missing.push('service address');
  if (!form.contact.trim()) missing.push('contact number');
  if (!form.installStart || !form.installEnd) missing.push('installation dates');
  if (form.useRepresentative && !form.repName.trim()) missing.push('representative’s name');
  if (form.useRepresentative && (!form.repIdType.trim() || !form.repIdNo.trim())) missing.push('representative’s ID');
  if (missing.length) w.push({ level: 'warn', text: `Still blank on the pack: ${missing.join(', ')}.` });
  if (form.can.trim() && !/^\d{10}$/.test(form.can.replace(/\D/g, '')))
    w.push({ level: 'info', text: 'Meralco CANs are 10 digits. Check it against the bill.' });
  return w;
}

export interface NetMeteringPackInput {
  form: NetMeteringForm;
  option: DesignOption;
  surfaces: DrawingSurface[];
  supplyPhase: SupplyPhase;
  exportMode: 'zero' | 'net-metering';
  blockingChecks: number;
  installer: { name: string; address?: string | null; contact?: string | null; logoUrl?: string | null };
  /** Drawing set revision and date filed with it (sheet E-5 is the single-line diagram). */
  drawings: { revision: string; date: string };
  /** YYYY-MM-DD the pack was printed. */
  today: string;
}

const esc = (s: string | number) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const blank = (s: string, w = 60) => (s.trim() ? esc(s) : `<span class="blank" style="min-width:${w}mm"></span>`);
const box = (on: boolean) => (on ? '☒' : '☐');
const dmy = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const longDate = (iso: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : iso;
const n = (x: number, d = 2) => x.toLocaleString('en-PH', { maximumFractionDigits: d });

export const PACK_SHEETS = ['NM-1 Cover and checklist', 'NM-2 Application form data', 'NM-3 Technical summary', 'NM-4 Authorization letter'] as const;

/** The pack as one printable HTML document, A4 portrait, one sheet per page with title and page number. */
export function netMeteringPackHtml(i: NetMeteringPackInput): string {
  const { form: f, installer } = i;
  const sys = netMeteringSystem(i.option, i.supplyPhase);
  const warnings = netMeteringWarnings(sys, f, { blockingChecks: i.blockingChecks, exportMode: i.exportMode });
  const total = PACK_SHEETS.length;
  const client = f.customerName.trim() || 'Customer';
  const page = (k: number, title: string, body: string) => `<section class="page">
<header><div>${installer.logoUrl ? `<img src="${esc(installer.logoUrl)}" alt="" class="logo">` : ''}<strong>${esc(installer.name || 'Installer')}</strong></div>
<div class="right">Net-metering pack · ${esc(client)}<br>${esc(PACK_SHEETS[k]!.split(' ')[0]!)} · ${esc(i.today)}</div></header>
<h1>${esc(title)}</h1>
${body}
<footer><span>${esc(PEE_DISCLAIMER)}</span><span>Page ${k + 1} of ${total}</span></footer>
</section>`;

  // ---- NM-1 cover and checklist
  const steps: [string, string, boolean | null][] = [
    ['Net Metering Application Form for Solar PV Systems (June 2026), signed by the customer', 'Copy NM-2 onto Meralco’s form.', null],
    ['Documentary Requirements Checklist (June 2026)', 'This page follows it.', null],
    [`Application Annex`, sys.annexNeeded ? 'Needed: more than one model.' : 'Not needed: one panel, one inverter and one battery model.', sys.annexNeeded ? null : true],
    [
      `${f.authKind === 'spa' ? 'Special Power of Attorney' : 'Authorization Letter'} and one valid ID of the representative`,
      f.useRepresentative ? 'NM-4. Must name the representative and who signs the Net Metering Agreement.' : 'Not needed: the customer files in person.',
      f.useRepresentative ? null : true,
    ],
    ['CFEI from the LGU', 'Or, if deemed approved but not issued: the Acknowledgment Receipt and Official Receipt (JMC No. 001 s. 2026, Sec. 6.4.3).', null],
    ['Amended Net Metering Agreement and Fixed-Asset Boundary Document', 'Meralco provides them. Notarization not mandatory; e-signatures allowed (ERC advisory 22 Sep 2025).', null],
    ['ERC Certificate of Compliance fee, ₱1,500', 'Paid through ERC–LBP Link.BizPortal on the ERC Statement of Account.', null],
    [
      f.recMeter ? 'REC meter: customer accepts' : 'REC meter declined: notarized affidavit and waiver',
      f.recMeter ? 'Meralco installs the REC meter.' : 'Meralco provides the affidavit form; it must be notarized.',
      null,
    ],
    ['Difference in meter cost, if the old meter is replaced', 'At most ₱3,000 for residential customers.', null],
    ['Doc 05 also lists: as-built single-line diagram signed and sealed by the PEE, and the engineer’s Certificate of Compliance', `Sheet E-5 of drawing set Rev ${i.drawings.revision} (${i.drawings.date}). Not on Meralco’s June 2026 list.`, null],
  ];
  const nm1 = page(
    0,
    'Meralco net-metering application pack',
    `<table class="kv kv4">
<tr><th>Customer</th><td>${esc(client)}</td><th>CAN</th><td>${blank(f.can, 40)}</td></tr>
<tr><th>Service address</th><td colspan="3">${blank(f.serviceAddress, 120)}</td></tr>
<tr><th>System</th><td colspan="3">${n(sys.panel.kWp)} kWp solar PV, ${n(sys.inverter.totalAcKw)} kW ${esc(sys.inverter.phase.toLowerCase())} inverter${sys.battery ? `, ${n(sys.battery.totalKwh)} kWh battery` : ''} (${esc(i.option.label)} option)</td></tr>
<tr><th>Installer</th><td colspan="3">${esc(installer.name)}${installer.address ? `, ${esc(installer.address)}` : ''}${installer.contact ? ` · ${esc(installer.contact)}` : ''}</td></tr>
</table>
<h2>In this pack</h2>
<ol class="tight">${PACK_SHEETS.map((s) => `<li>${esc(s)}</li>`).join('')}<li>File with it: permit drawing set E-1 to E-7, Rev ${esc(i.drawings.revision)} (signed and sealed)</li></ol>
${
  warnings.length
    ? `<h2>Check before filing</h2><ul class="warn">${warnings.map((w) => `<li class="${w.level}">${esc(w.text)}</li>`).join('')}</ul>`
    : ''
}
<h2>Meralco documentary requirements (June 2026 checklist)</h2>
<table class="grid"><tr><th style="width:8mm"></th><th>Document</th><th>Notes</th></tr>
${steps.map(([d, note, done]) => `<tr><td class="c">${box(!!done)}</td><td>${esc(d)}</td><td>${esc(note)}</td></tr>`).join('')}
</table>
<h2>Where doc 05 and Meralco differ</h2>
<ul class="small">${DOC05_CONFLICTS.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
<p class="small muted">Requirements read on ${MERALCO_NM_CHECKED} from ${esc(MERALCO_PAGE)} and its June 2026 forms. Rules change: check Meralco’s page before each filing. Stages: application, evaluation (Distribution Impact Study), inspection, completion (agreement), energization and commissioning; Meralco then files with the ERC.</p>`,
  );

  // ---- NM-2 application form data (mirrors Meralco's form, section by section)
  const row = (label: string, value: string) => `<tr><th>${esc(label)}</th><td>${value}</td></tr>`;
  const nm2 = page(
    1,
    'Application form data (copy onto Meralco’s June 2026 form)',
    `<p class="small muted">Meralco’s own Net Metering Application Form for Solar PV Systems must be used. These are the entries for each box, from the client file and the saved design.</p>
<h2>Type of applicant</h2>
<p>${(['owner', 'lessee', 'non_residential'] as ApplicantType[]).map((t) => `${box(f.applicantType === t)} ${esc(APPLICANT_LABEL[t])}`).join(' &nbsp; ')}</p>
<h2>I. Customer information</h2>
<table class="kv">
${row('Full customer name', blank(f.customerName))}
${row('Customer Account Number (CAN)', blank(f.can, 40))}
${row('Service ID Number', blank(f.serviceId, 40))}
${row('Service address (location of the PV system)', blank(f.serviceAddress, 100))}
${row('Contact number', blank(f.contact, 40))}
${row('Email address', blank(f.email, 60))}
${f.useRepresentative ? `${row('Authorized representative', blank(f.repName))}${row('Representative contact number', blank(f.repContact, 40))}${row('Representative email', blank(f.repEmail, 60))}` : row('Authorized representative', 'None: the customer files in person')}
</table>
<h2>II. Installation details</h2>
<table class="kv">
${row('Installation start date (dd/mm/yyyy)', blank(dmy(f.installStart), 30))}
${row('Installation completion date (dd/mm/yyyy)', blank(dmy(f.installEnd), 30))}
${row('Name of solar company / installer', esc(installer.name))}
${row('Type of installation', (['rooftop', 'ground', 'floating'] as InstallationType[]).map((t) => `${box(f.installationType === t)} ${INSTALLATION_LABEL[t]}`).join(' &nbsp; '))}
${row('REC meter', `${box(f.recMeter)} Yes &nbsp; ${box(!f.recMeter)} No (affidavit and waiver)`)}
</table>
<h2>III.A Solar PV panels</h2>
<table class="kv">
${row('Manufacturer / brand', esc(sys.panel.brand))}
${row('Model', esc(sys.panel.model))}
${row('Rated capacity per panel (Wp)', n(sys.panel.wp, 0))}
${row('Number of panels', n(sys.panel.count, 0))}
${row('Total installed capacity (kWp)', n(sys.panel.kWp))}
</table>
<h2>III.B Inverter</h2>
<table class="kv">
${row('Manufacturer / brand', esc(sys.inverter.brand))}
${row('Model', esc(sys.inverter.model))}
${row('Max AC power per unit (kW)', n(sys.inverter.acKwPerUnit))}
${row('Number of units', String(sys.inverter.units))}
${row('Rated AC voltage (V)', esc(sys.inverter.ratedVoltageV))}
${row('Rated frequency (Hz)', String(sys.inverter.frequencyHz))}
${row('Single or three phase', esc(sys.inverter.phase))}
${row('Total inverter AC max output (kW)', n(sys.inverter.totalAcKw))}
</table>
<h2>III.C Battery (optional)</h2>
${
  sys.battery
    ? `<table class="kv">
${row('Manufacturer / brand', esc(sys.battery.brand))}
${row('Model', esc(sys.battery.model))}
${row('Units in series', String(sys.battery.unitsInSeries))}
${row('Nominal voltage per unit (V)', n(sys.battery.nominalVPerUnit, 1))}
${row('Parallel strings', String(sys.battery.parallelStrings))}
${row('Ah per unit / kWh per unit', `${n(sys.battery.ahPerUnit, 0)} Ah / ${n(sys.battery.kwhPerUnit)} kWh`)}
${row('Transfer switch', `${box(true)} Automatic &nbsp; ${box(false)} Manual`)}
${row('Total battery capacity (kWh)', n(sys.battery.totalKwh))}
</table>`
    : '<p>No battery in this design: leave III.C blank.</p>'
}
<h2>IV. Declaration</h2>
<p class="small">Signed by the customer${f.useRepresentative ? ' (or the authorized representative, per NM-4)' : ''}: name, signature and date on Meralco’s form.</p>`,
  );

  // ---- NM-3 technical summary
  const strings = namedStrings({ option: i.option, panel: i.option.panel, surfaces: i.surfaces });
  const nm3 = page(
    2,
    'Technical summary for Meralco evaluation',
    `<table class="kv">
${row('PV array', `${n(sys.panel.count, 0)} × ${esc(sys.panel.brand)} ${esc(sys.panel.model)} ${n(sys.panel.wp, 0)} Wp = ${n(sys.panel.kWp)} kWp`)}
${row('Inverter', `${esc(sys.inverter.brand)} ${esc(sys.inverter.model)}, ${n(sys.inverter.totalAcKw)} kW AC, ${esc(sys.inverter.phase.toLowerCase())}, ${esc(sys.inverter.ratedVoltageV)} V, 60 Hz`)}
${row('DC/AC ratio', n(sys.dcAcRatio))}
${row('Battery', sys.battery ? `${sys.battery.parallelStrings} × ${esc(sys.battery.brand)} ${esc(sys.battery.model)} = ${n(sys.battery.totalKwh)} kWh, automatic transfer` : 'None')}
${row('Estimated generation', `${n(sys.annualKwh, 0)} kWh per year (${n(i.option.production.dailyKwh, 1)} kWh/day; ${esc(String(i.option.assumptions.peakSunHours))} sun hours, ${esc(String(Math.round(i.option.assumptions.derating * 100)))} % derating)`)}
${row('Interconnection', `Inverter GRID port to the main panel, on the customer side of the Meralco meter. Single-line diagram: sheet E-5, Rev ${esc(i.drawings.revision)}.`)}
${row('Distribution transformer', f.transformerKva ? `${n(f.transformerKva, 0)} kVA` : blank('', 30) + ' kVA (pole tag)')}
</table>
<h2>PV strings</h2>
<table class="grid"><tr><th>String</th><th>Surface</th><th>Panels in series</th><th>MPPT / input</th><th>Voc at STC (V)</th><th>Voc cold (V)</th></tr>
${strings.map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.surfaceName)}</td><td class="c">${s.series}</td><td class="c">${s.mppt} / ${s.input}</td><td class="c">${n(s.vocStcV, 1)}</td><td class="c">${n(s.vocColdV, 1)}</td></tr>`).join('')}
</table>
<h2>Grid protection to confirm at commissioning</h2>
<ul class="small">
<li>Anti-islanding: the inverter disconnects within 2 seconds of a grid outage and reconnects only after the grid has been back for 10 minutes (Meralco).</li>
<li>Inverter grid code / country setting and the export setting match net metering (export allowed, no zero-export limit).</li>
<li>${sys.battery ? 'Back-up (EPS) loads stay isolated from the grid during an outage (automatic transfer inside the inverter).' : 'No battery back-up.'}</li>
<li>Commissioning test results (Voc, polarity, insulation, earth resistance) are on the app’s commissioning report.</li>
</ul>
<h2>REC meter</h2>
<p class="small">${
      f.recMeter
        ? 'The customer accepts the Renewable Energy Certificate (REC) meter.'
        : `The customer declines the REC meter. Meralco’s notarized affidavit and waiver estimates the yearly kWh from the installed capacity and a capacity factor (rooftop 18.05 %). The app’s own estimate is ${n(sys.annualKwh, 0)} kWh per year.`
    }</p>`,
  );

  // ---- NM-4 authorization letter
  const doc = f.authKind === 'spa' ? 'Special Power of Attorney' : 'Authorization Letter';
  const nm4 = page(
    3,
    doc,
    f.useRepresentative
      ? `<p class="right">${esc(longDate(i.today))}</p>
<p>MANILA ELECTRIC COMPANY (Meralco)<br>Net Metering / Distributed Energy Resources<br>Business Center serving: ${blank('', 60)}</p>
<p>Re: Net-metering application, CAN ${blank(f.can, 40)}, Service ID ${blank(f.serviceId, 30)}</p>
<p>I, <strong>${blank(f.customerName)}</strong>, the ${f.applicantType === 'lessee' ? 'lessee' : 'registered customer'} of the account above at ${blank(f.serviceAddress, 100)}, authorize <strong>${blank(f.repName)}</strong>${f.repPosition.trim() ? `, ${esc(f.repPosition)}` : ''} of <strong>${esc(installer.name)}</strong>, to file and follow up my net-metering application for a ${n(sys.panel.kWp)} kWp solar PV system, to submit and receive documents, and to sign the forms that Meralco requires for this application on my behalf.</p>
<p>The <strong>Net Metering Agreement</strong> will be signed by: ${box(f.nmaSignatory === 'customer')} me, the customer &nbsp; ${box(f.nmaSignatory === 'representative')} the representative named above.</p>
<p>The representative will present one valid ID: ${blank(f.repIdType, 40)} No. ${blank(f.repIdNo, 40)}.</p>
<table class="sign"><tr>
<td><div class="line"></div>${blank(f.customerName)}<br><span class="small">Customer (signature over printed name)</span><br><span class="small">Valid ID: ____________________</span></td>
<td><div class="line"></div>${blank(f.repName)}<br><span class="small">Authorized representative (specimen signature)</span><br><span class="small">${f.repContact.trim() ? esc(f.repContact) : ''}${f.repEmail.trim() ? ` · ${esc(f.repEmail)}` : ''}</span></td>
</tr></table>
${f.authKind === 'spa' ? '<p class="small muted">A Special Power of Attorney must be notarized. Attach copies of both IDs.</p>' : '<p class="small muted">Attach a copy of the customer’s ID and the representative’s ID.</p>'}`
      : '<p>Not needed: the customer files the application in person.</p>',
  );

  return `<!doctype html><html><head><meta charset="utf-8"><title>Net-metering pack · ${esc(client)}</title>
<style>
@page { size: A4 portrait; margin: 12mm 14mm; }
* { box-sizing: border-box; }
body { font: 9pt/1.25 system-ui, -apple-system, 'Segoe UI', Arial, sans-serif; color: #111; background: #fff; margin: 0; }
.page { display: flex; flex-direction: column; min-height: 268mm; break-after: page; }
.page:last-child { break-after: auto; }
header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #111; padding-bottom: 4px; margin-bottom: 6px; }
header .logo { height: 10mm; vertical-align: middle; margin-right: 6px; }
.right { text-align: right; }
h1 { font-size: 13pt; margin: 2px 0 4px; } h2 { font-size: 10pt; margin: 6px 0 2px; border-bottom: 1px solid #bbb; }
table { border-collapse: collapse; width: 100%; }
.kv th { text-align: left; font-weight: 600; width: 38%; vertical-align: top; padding: 1px 6px 1px 0; }
.kv td { padding: 1px 0; border-bottom: 1px dotted #bbb; }
.kv4 th { width: 16%; } .kv4 td { width: 34%; }
.grid th, .grid td { border: 1px solid #999; padding: 1px 4px; vertical-align: top; }
.grid th { background: #f2f2f2; text-align: left; }
.c { text-align: center; }
.blank { display: inline-block; border-bottom: 1px solid #111; height: 1.1em; vertical-align: bottom; }
.small { font-size: 8pt; } ul, ol { margin: 2px 0; } .muted { color: #555; } .tight li { margin: 0; }
ul.warn { padding-left: 16px; } ul.warn li.fail { color: #a00; font-weight: 600; } ul.warn li.warn { color: #8a5a00; }
.sign td { width: 50%; padding: 18mm 8mm 0 0; vertical-align: top; } .sign .line { border-top: 1px solid #111; margin-bottom: 2px; }
footer { margin-top: auto; display: flex; justify-content: space-between; border-top: 1px solid #999; padding-top: 3px; font-size: 8pt; color: #333; }
</style></head><body>
${nm1}
${nm2}
${nm3}
${nm4}
</body></html>`;
}
