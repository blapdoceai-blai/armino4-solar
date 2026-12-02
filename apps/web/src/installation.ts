/**
 * Installation tracker (doc 01 module 10, Phase 3): what the crew does on site for one client, stage
 * by stage, and the commissioning report the engineer signs with the Certificate of Compliance.
 *
 * Stage items follow the permit drawing set (E-1 to E-7) and the PEC practice already written on those
 * sheets; string tests and limits come from the engine (packages/solar-engine/src/commissioning.ts,
 * IEC 62446-1:2016). Checked on INSTALL_RULES_CHECKED.
 */
import {
  COMMISSIONING_RULES_CHECKED,
  EARTH_TARGET_OHM,
  assessEarthing,
  insulationTest,
  worst,
  type BomLine,
  type StringAssessment,
} from '@armino4/solar-engine';
import { SECTION_NAMES, withoutPrice } from './materials-list';

export const INSTALL_RULES_CHECKED = '2026-12-01';

export type JobStatus = 'scheduled' | 'in_progress' | 'on_hold' | 'commissioned' | 'handed_over';
export type StageStatus = 'not_started' | 'in_progress' | 'done' | 'issue';

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'Installing',
  on_hold: 'On hold',
  commissioned: 'Commissioned',
  handed_over: 'Handed over',
};

export const STAGE_STATUS_LABEL: Record<StageStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  done: 'Done',
  issue: 'Problem',
};

export interface StageItem {
  code: string;
  label: string;
  hint?: string;
}

export interface InstallContext {
  hasBattery: boolean;
  hasCarport: boolean;
  exportMode: 'zero' | 'net-metering';
  /** Purchasing-list lines of the option being installed (materials stage). */
  bom: BomLine[];
}

export interface StageDef {
  code: string;
  title: string;
  /** Drawing sheets the crew works from. */
  sheets?: string;
  items: (ctx: InstallContext) => StageItem[];
  photoHint: string;
}

const fixed = (items: StageItem[]) => () => items;
const qtyText = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));

/** One tick per purchasing-list line, so deliveries are checked against what was bought. */
export function materialItems(bom: BomLine[]): StageItem[] {
  const seen = new Map<string, number>();
  const out: StageItem[] = [];
  for (const sec of SECTION_NAMES)
    for (const l of bom.filter((x) => x.section === sec.id && x.qty > 0)) {
      const n = seen.get(l.itemId) ?? 0;
      seen.set(l.itemId, n + 1);
      out.push({ code: `bom:${l.itemId}${n ? `#${n}` : ''}`, label: `${qtyText(l.qty)} × ${withoutPrice(l.description)}`, hint: `${sec.name}${l.supplier ? ` · ${l.supplier}` : ''}` });
    }
  return out;
}

export const STAGES: StageDef[] = [
  {
    code: 'materials',
    title: 'Materials delivered',
    sheets: 'Purchasing list',
    items: (ctx) => [
      ...materialItems(ctx.bom),
      { code: 'serials', label: 'Serial numbers of panels, inverter and battery recorded (for warranty)' },
      { code: 'receipt', label: 'Delivery receipt signed; damaged or short items reported to the supplier' },
    ],
    photoHint: 'Delivered materials, labels with serial numbers, the signed delivery receipt.',
  },
  {
    code: 'mounting',
    title: 'Mounting',
    sheets: 'E-2',
    items: (ctx) => [
      { code: 'layout', label: 'Panel layout marked on the roof as on E-2 (setbacks, rows, walkways)' },
      { code: 'anchors', label: 'Rails or hooks anchored into the purlins / rafters, not the roof sheet alone' },
      { code: 'sealed', label: 'Every roof penetration sealed (EPDM washer and sealant), no leaks' },
      { code: 'torque', label: 'Clamps and bolts torqued to the mounting maker’s values' },
      { code: 'typhoon', label: 'End clamps and fasteners rated for the site wind zone; nothing loose' },
      ...(ctx.hasCarport ? [{ code: 'carport', label: 'Carport structure built to the signed structural plans, footings cured' }] : []),
    ],
    photoHint: 'Anchors before the panels go on, sealed penetrations, finished rails.',
  },
  {
    code: 'pv_strings',
    title: 'Panels and PV strings',
    sheets: 'E-2, E-3',
    items: fixed([
      { code: 'panels', label: 'Panels installed in the E-2 positions, frames bonded to the rails' },
      { code: 'strings', label: 'Strings wired as on E-3 (same panel count and MPPT input per string)' },
      { code: 'mc4', label: 'MC4 connectors of the same make, crimped with the proper tool, pull-tested' },
      { code: 'cable', label: 'PV cable clipped, off the roof sheet, UV-protected or in conduit; no sharp bends' },
      { code: 'dc_box', label: 'gPV string fuses in + and − of every string, DC isolators and DC SPD installed per MPPT' },
      { code: 'labels', label: 'String labels at both ends; DC warning labels on isolators and boxes' },
    ]),
    photoHint: 'String labels, the DC box with isolators and SPD, cable routing on the roof.',
  },
  {
    code: 'inverter_battery',
    title: 'Inverter and battery',
    sheets: 'E-4, E-5',
    items: (ctx) => [
      { code: 'inverter', label: 'Inverter mounted with the maker’s clearances, out of direct sun and rain' },
      ...(ctx.hasBattery
        ? [
            { code: 'battery', label: 'Battery installed on a level, ventilated, non-combustible spot' },
            { code: 'battery_cable', label: 'Battery cables and breaker / fuse as on E-4, lugs crimped and torqued' },
            { code: 'bms', label: 'BMS communication cable connected; inverter shows the battery and its state of charge' },
            { code: 'battery_settings', label: 'Battery type, voltage and charge limits set on the inverter' },
          ]
        : []),
      { code: 'firmware', label: 'Inverter firmware and grid code / country setting checked (Philippines, 230 V 60 Hz)' },
    ],
    photoHint: 'Inverter and battery in place, nameplates, the battery breaker or fuse.',
  },
  {
    code: 'ac_tiein',
    title: 'AC tie-in',
    sheets: 'E-5, E-7',
    items: (ctx) => [
      { code: 'breakers', label: 'AC breakers and wire sizes as on E-5 / E-7, terminals torqued' },
      { code: 'ac_spd', label: 'AC SPD installed at the board' },
      ...(ctx.hasBattery ? [{ code: 'backup_panel', label: 'Backup / essential-loads panel wired; loads moved as agreed with the client' }] : []),
      ...(ctx.exportMode === 'zero' ? [{ code: 'ct', label: 'Export-limit meter or CT on the incoming main, arrow towards the house' }] : []),
      { code: 'board_labels', label: 'Main board labelled: "Solar PV system connected, two sources of supply"' },
    ],
    photoHint: 'The tie-in at the main board, breakers and labels, the CT or meter on the main.',
  },
  {
    code: 'earthing',
    title: 'Earthing',
    sheets: 'E-6',
    items: fixed([
      { code: 'electrode', label: 'Earth rod(s) driven and bonded to the existing service electrode (single system earth)' },
      { code: 'bonding', label: 'Panel frames, rails, inverter, battery rack and SPDs bonded to the earth bar' },
      { code: 'earth_measured', label: `Earth resistance measured with a 3-pole tester, under ${EARTH_TARGET_OHM} Ω`, hint: 'Enter the reading under Commissioning.' },
    ]),
    photoHint: 'The earth rod and clamp, the earth bar, the tester reading.',
  },
  {
    code: 'commissioning',
    title: 'Commissioning and handover',
    items: (ctx) => [
      { code: 'string_tests', label: 'Every string tested (Voc, Isc, polarity, insulation) and recorded below' },
      { code: 'startup', label: 'Inverter started, synchronised with the grid, no alarms' },
      ...(ctx.exportMode === 'zero' ? [{ code: 'export_limit', label: 'Zero export tested: no export with loads off (photo of the setting)' }] : []),
      ...(ctx.hasBattery ? [{ code: 'backup_test', label: 'Brownout test: main breaker off, essential loads stay on, then back' }] : []),
      { code: 'monitoring', label: 'Monitoring app or datalogger set up on the client’s Wi-Fi' },
      { code: 'handover', label: 'Client shown how to read the app, isolate the system and whom to call; warranty papers handed over' },
    ],
    photoHint: 'Meter readings on each string, the inverter screen running, the export-limit setting.',
  },
];

/** What the database stores for one client and stage. */
export interface StageRecord {
  code: string;
  status: StageStatus;
  doneOn: string | null;
  checked: string[];
  notes: string | null;
  updatedAt?: string | null;
}

export interface JobRecord {
  optionLabel: string | null;
  status: JobStatus;
  startOn: string | null;
  endOn: string | null;
  crewLead: string | null;
  crew: string[];
  asBuiltNotes: string | null;
  earthOhm: number | null;
  earthTestedOn: string | null;
  commissionedOn: string | null;
  commissionedBy: string | null;
  designKey: string | null;
  updatedAt?: string | null;
}

export const emptyJob = (optionLabel: string | null): JobRecord => ({
  optionLabel,
  status: 'scheduled',
  startOn: null,
  endOn: null,
  crewLead: null,
  crew: [],
  asBuiltNotes: null,
  earthOhm: null,
  earthTestedOn: null,
  commissionedOn: null,
  commissionedBy: null,
  designKey: null,
});

export interface StageView {
  def: StageDef;
  items: (StageItem & { done: boolean })[];
  status: StageStatus;
  record: StageRecord | null;
  photos: number;
}

export function stageView(ctx: InstallContext, records: StageRecord[], photosByStage: Record<string, number>): StageView[] {
  return STAGES.map((def) => {
    const record = records.find((r) => r.code === def.code) ?? null;
    const ticked = new Set(record?.checked ?? []);
    const items = def.items(ctx).map((it) => ({ ...it, done: ticked.has(it.code) }));
    return { def, items, status: record?.status ?? 'not_started', record, photos: photosByStage[def.code] ?? 0 };
  });
}

/**
 * Status that follows the ticks: all ticked → done, some → in progress. A stage set to "Problem" by
 * hand stays that way until someone changes it.
 */
export function statusFromTicks(current: StageStatus, ticked: number, total: number): StageStatus {
  if (current === 'issue') return current;
  if (total > 0 && ticked >= total) return 'done';
  if (ticked > 0) return 'in_progress';
  return current === 'done' ? 'in_progress' : current;
}

/** Short fingerprint of what is being installed, to notice a design change after work starts. */
export function designKey(d: { option: string; panel: string; panels: number; inverter: string; batteryCount: number; strings: { series: number; mppt: number }[] }): string {
  const s = d.strings.map((x) => `${x.mppt}:${x.series}`).join(',');
  return `${d.option}|${d.panels}x ${d.panel}|${d.inverter}|bat ${d.batteryCount}|${s}`.slice(0, 400);
}

export interface InstallSummary {
  stagesDone: number;
  stages: number;
  stringsPassed: number;
  strings: number;
  /** Worst commissioning result over strings and earthing. */
  testStatus: 'pass' | 'warn' | 'fail' | 'todo';
  readyToCommission: boolean;
  next: StageView | null;
}

export function installSummary(stages: StageView[], tests: StringAssessment[], earthOhm: number | null): InstallSummary {
  const earth = assessEarthing(earthOhm);
  const testStatus = worst([...tests.map((t) => t.status), earth.status]);
  const before = stages.filter((s) => s.def.code !== 'commissioning');
  return {
    stagesDone: stages.filter((s) => s.status === 'done').length,
    stages: stages.length,
    stringsPassed: tests.filter((t) => t.status === 'pass').length,
    strings: tests.length,
    testStatus,
    readyToCommission: before.every((s) => s.status === 'done') && testStatus !== 'fail' && testStatus !== 'todo',
    next: stages.find((s) => s.status !== 'done') ?? null,
  };
}

// ---------------------------------------------------------------- commissioning report (A4)

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const n1 = (x: number | null | undefined) => (x == null ? '—' : (Math.round(x * 10) / 10).toFixed(1));
const MARK: Record<string, string> = { pass: 'PASS', warn: 'CHECK', fail: 'FAIL', todo: '—' };

export interface ReportInput {
  clientName: string;
  siteAddress: string;
  companyName?: string;
  option: string;
  /** e.g. "24 × JA Solar … 630 W, 15.1 kWp" */
  pvText: string;
  inverterText: string;
  batteryText: string | null;
  exportMode: 'zero' | 'net-metering';
  job: JobRecord;
  stages: StageView[];
  tests: StringAssessment[];
  /** yyyy-mm-dd */
  printedOn: string;
  /** Photo thumbnails as data URLs, with a caption each. */
  photos: { stage: string; caption: string; src: string }[];
  designChanged: boolean;
}

export function commissioningReportHtml(r: ReportInput): string {
  const j = r.job;
  const earth = assessEarthing(j.earthOhm);
  const s = installSummary(r.stages, r.tests, j.earthOhm);
  const maxVoc = Math.max(0, ...r.tests.map((t) => t.expected.vocColdV));
  const iso = insulationTest(maxVoc);
  const title = `Commissioning report · ${r.clientName || 'Client'}`;
  const rows = r.tests
    .map((t) => {
      const x = t.reading;
      const notes = t.checks.filter((c) => c.status !== 'pass').map((c) => esc(c.message)).join('<br>');
      return `<tr class="${t.status}"><td>${esc(t.expected.key)}</td><td>${esc(t.expected.surfaceName)}</td><td class="r">${t.expected.series}</td>
<td class="r">${n1(t.expectedVocV)}</td><td class="r">${n1(x?.vocV)}</td><td class="r">${n1(x?.moduleTempC)}</td>
<td class="r">${t.expectedIscA == null ? '—' : n1(t.expectedIscA)}</td><td class="r">${n1(x?.iscA)}</td><td class="r">${x?.irradianceWm2 ?? '—'}</td>
<td class="r">${x?.risoPosMOhm ?? '—'} / ${x?.risoNegMOhm ?? '—'}</td><td>${x?.polarityOk == null ? '—' : x.polarityOk ? 'OK' : 'REVERSED'}</td>
<td class="st">${MARK[t.status]}</td></tr>${notes ? `<tr class="note"><td></td><td colspan="11">${notes}</td></tr>` : ''}`;
    })
    .join('');
  const stageRows = r.stages
    .map((st) => {
      const done = st.items.filter((i) => i.done).length;
      const open = st.items.filter((i) => !i.done && !i.code.startsWith('bom:')).map((i) => esc(i.label));
      const bomOpen = st.items.filter((i) => !i.done && i.code.startsWith('bom:')).length;
      return `<tr><td>${esc(st.def.title)}</td><td>${STAGE_STATUS_LABEL[st.status]}</td><td class="nw">${st.record?.doneOn ?? '—'}</td><td class="r">${done} / ${st.items.length}</td>
<td>${[...open, ...(bomOpen ? [`${bomOpen} purchasing-list item(s) not ticked as delivered`] : [])].join('<br>') || '—'}${st.record?.notes ? `<br><em>${esc(st.record.notes)}</em>` : ''}</td></tr>`;
    })
    .join('');
  const photos = r.photos.length
    ? `<h2 class="pb">Photos</h2><div class="photos">${r.photos
        .map((p) => `<figure><img src="${p.src}" alt=""><figcaption>${esc(p.stage)}${p.caption ? ` · ${esc(p.caption)}` : ''}</figcaption></figure>`)
        .join('')}</div>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page { size: A4 portrait; margin: 14mm 12mm 16mm;
  @bottom-left { content: "${esc(title).replace(/"/g, '')}"; font: 8pt Arial, sans-serif; color: #555; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, sans-serif; color: #555; } }
html, body { background: #fff; color: #000; margin: 0; font: 9pt Arial, Helvetica, sans-serif; }
h1 { font-size: 15pt; margin: 0 0 2mm; } h2 { font-size: 11pt; margin: 5mm 0 2mm; border-bottom: 0.4mm solid #000; }
.pb { break-before: page; }
.meta { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 1mm 4mm; }
.meta span { color: #555; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th, td { border: 0.3mm solid #999; padding: 1.2mm 1.5mm; text-align: left; vertical-align: top; }
th { background: #eee; font-size: 8pt; }
td.r { text-align: right; } td.nw { white-space: nowrap; } td.st { font-weight: bold; text-align: center; }
tr { break-inside: avoid; }
tr.fail td.st { color: #b00; } tr.warn td.st { color: #a60; }
tr.note td { font-size: 8pt; color: #444; border-top: 0; }
.verdict { margin: 3mm 0; padding: 2mm 3mm; border: 0.5mm solid #000; font-weight: bold; }
.photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
figure { margin: 0; break-inside: avoid; } figure img { width: 100%; height: 45mm; object-fit: cover; border: 0.3mm solid #999; }
figcaption { font-size: 7.5pt; color: #444; }
.sign { margin-top: 10mm; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8mm; }
.sign div { border-top: 0.3mm solid #000; padding-top: 1mm; color: #555; }
.foot { margin-top: 4mm; color: #444; font-size: 8pt; }
.warnbox { border: 0.4mm solid #a60; padding: 2mm; margin: 2mm 0; }
</style></head><body>
<h1>Commissioning report</h1>
<div class="meta">
<span>Client</span><strong>${esc(r.clientName || 'Client')}</strong>
<span>Option</span><strong>${esc(r.option)}</strong>
<span>Site</span><strong>${esc(r.siteAddress || '—')}</strong>
<span>Contractor</span><strong>${esc(r.companyName ?? '—')}</strong>
<span>PV array</span><strong>${esc(r.pvText)}</strong>
<span>Inverter</span><strong>${esc(r.inverterText)}</strong>
<span>Battery</span><strong>${esc(r.batteryText ?? 'None')}</strong>
<span>Grid</span><strong>${r.exportMode === 'net-metering' ? 'Net metering' : 'Zero export'}</strong>
<span>Installed</span><strong>${j.startOn ?? '—'} to ${j.endOn ?? '—'}</strong>
<span>Crew</span><strong>${esc([j.crewLead, ...j.crew.filter((c) => c !== j.crewLead)].filter(Boolean).join(', ') || '—')}</strong>
<span>Commissioned</span><strong>${j.commissionedOn ?? '—'}${j.commissionedBy ? ` by ${esc(j.commissionedBy)}` : ''}</strong>
<span>Printed</span><strong>${r.printedOn}</strong>
</div>
${r.designChanged ? '<p class="warnbox">The design in the app changed after installation started. Check that the strings below match what was built.</p>' : ''}
<p class="verdict">${
    s.testStatus === 'pass'
      ? `All ${s.strings} strings and the earth electrode passed.`
      : s.testStatus === 'fail'
        ? 'One or more tests FAILED. Do not energise or hand over until fixed and retested.'
        : s.testStatus === 'warn'
          ? 'Tests done with items to check (marked CHECK).'
          : 'Tests not complete.'
  } ${s.stagesDone} of ${s.stages} installation stages done.</p>
<h2>String tests</h2>
<table><thead><tr><th>String</th><th>Surface</th><th>Panels</th><th>Voc exp. V</th><th>Voc meas. V</th><th>Module °C</th><th>Isc exp. A</th><th>Isc meas. A</th><th>W/m²</th><th>R<sub>iso</sub> +/− MΩ</th><th>Polarity</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table>
<p class="foot">Expected Voc = panels × datasheet Voc corrected to the measured module temperature (25 °C when not entered); a reading that implies a different panel count fails. Expected Isc = datasheet Isc × irradiance ÷ 1000 (±10 % pass, ±20 % check). Insulation tested at ${iso.testV} V DC, minimum ${iso.minMOhm} MΩ (IEC 62446-1:2016 Table 2).</p>
<h2>Earthing</h2>
<p>Earth electrode: <strong>${j.earthOhm == null ? 'not measured' : `${j.earthOhm} Ω`}</strong>${j.earthTestedOn ? ` on ${j.earthTestedOn}` : ''} · target under ${EARTH_TARGET_OHM} Ω · <strong>${MARK[earth.status]}</strong></p>
<h2>Installation stages</h2>
<table><thead><tr><th>Stage</th><th>Status</th><th>Done on</th><th>Items</th><th>Open items and notes</th></tr></thead><tbody>${stageRows}</tbody></table>
<h2>As-built notes</h2>
<p>${j.asBuiltNotes ? esc(j.asBuiltNotes).replace(/\n/g, '<br>') : 'Built as per the permit drawing set (no changes recorded).'}</p>
${photos}
<div class="sign"><div>Crew lead</div><div>Installing engineer (PEE), PRC no. / PTR</div><div>Client acceptance / date</div></div>
<p class="foot">Tests per IEC 62446-1:2016 and the commissioning notes on drawing sheets E-3 and E-6; limits checked ${COMMISSIONING_RULES_CHECKED}. File with the engineer's Certificate of Compliance and the CFEI request (Permits tab). Prepared for review — must be signed and sealed by a licensed PEE before permit submission.</p>
</body></html>`;
}
