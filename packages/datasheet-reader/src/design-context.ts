import { checkHelp } from './check-help.ts';
import { DC_ISOLATOR_MIN_A, egcMm2, PV_CABLE_MM2, STRING_FUSE_FACTOR, stringFuseA } from '../../solar-engine/src/protection-sizes.ts';

/**
 * Ask ARMINO4 reads the open design (Billy, 2026-12-04: "4,1,2,3 go ahead").
 *
 * When a client is open in the installer workspace, the help-answer function loads that client's last SAVED
 * Good / Better / Best designs and safety checks with the asker's own sign-in (so row level security keeps it to
 * their company), and adds a short plain-text summary to the question. The model can then answer "why is my string
 * check red?" from the real numbers.
 *
 * Privacy and cost rules:
 * - Only installer staff (owner, engineer, sales, crew) get a summary; suppliers and portal clients never do.
 * - Crew get no pesos at all (no savings, payback or materials totals), the same as the crew price lockdown.
 * - The summary is capped at MAX_CONTEXT_CHARS (about 1,500 tokens), and repeated options are written once.
 */

export const MAX_CONTEXT_CHARS = 6000;
export const CONTEXT_ROLES = ['owner', 'engineer', 'sales', 'crew'] as const;
export const MONEY_ROLES = ['owner', 'engineer', 'sales'] as const;

export const roleGetsDesign = (role: string | null | undefined) => (CONTEXT_ROLES as readonly string[]).includes(role ?? '');
export const roleSeesMoney = (role: string | null | undefined) => (MONEY_ROLES as readonly string[]).includes(role ?? '');

type Json = Record<string, unknown>;

export interface ContextItem {
  id: string;
  type: string;
  brand: string;
  model: string;
  specs: Json;
}

export interface ContextCheck {
  code: string;
  status: 'pass' | 'warn' | 'fail' | string;
  value: string | null;
  limit: string | null;
  message: string;
  overrideReason: string | null;
}

export interface ContextOption {
  label: string;
  savedAt: string;
  assumptions: Json;
  results: Json | null;
  inverter: ContextItem | null;
  battery: ContextItem | null;
  batteryCount: number;
  arrays: { surface: string; panel: ContextItem | null; count: number }[];
  strings: { surface: string; mppt: number; input: number; series: number; parallel: number; voc: number | null; isc: number | null }[];
  checks: ContextCheck[];
}

export interface DesignContextInput {
  clientName: string;
  supplyPhase: string | null;
  /** The screen has changes that are not saved yet (the summary is the last save). */
  unsaved: boolean;
  /** Pesos are shown only to owner, engineer and sales. */
  showMoney: boolean;
  options: ContextOption[];
}

const n = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : null);
const r = (x: number, d = 1) => Number(x.toFixed(d)).toString();
const pct = (x: unknown) => (n(x) === null ? null : `${Math.round(n(x)! * 100)}%`);
const peso = (x: unknown) => (n(x) === null ? null : `₱${Math.round(n(x)!).toLocaleString('en-US')}`);
const obj = (x: unknown): Json | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Json) : null);
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const join = (parts: (string | null | false | undefined)[], sep = ', ') => parts.filter(Boolean).join(sep);

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
};

function itemName(i: ContextItem | null): string {
  if (!i) return 'unknown';
  const model = String(i.model ?? '').trim();
  const brand = String(i.brand ?? '').trim();
  return clip(model.toLowerCase().startsWith(brand.toLowerCase()) ? model : join([brand, model], ' '), 90);
}

function panelSpecs(s: Json): string {
  return join([
    n(s.watts) !== null && `${n(s.watts)} W`,
    n(s.vocV) !== null && `Voc ${n(s.vocV)} V`,
    n(s.vmpV) !== null && `Vmp ${n(s.vmpV)} V`,
    n(s.iscA) !== null && `Isc ${n(s.iscA)} A`,
    n(s.impA) !== null && `Imp ${n(s.impA)} A`,
    n(s.maxSeriesFuseA) !== null && `max series fuse ${n(s.maxSeriesFuseA)} A`,
    n(s.tempCoeffVocPct) !== null && `Voc temp coeff ${n(s.tempCoeffVocPct)} %/°C`,
    s.specsUnverified === true && 'specs unverified',
  ]);
}

function inverterSpecs(s: Json): string {
  const range = Array.isArray(s.mpptRangeV) ? `MPPT range ${s.mpptRangeV.join('–')} V` : null;
  const trackers = Array.isArray(s.mppts)
    ? `trackers ${(s.mppts as Json[]).map((m, i) => `MPPT${i + 1} ${n(m.inputs)} input(s) ${n(m.maxInputCurrentA)} A / Isc ${n(m.maxIscA)} A`).join('; ')}`
    : join([
        n(s.mpptCount) !== null && `${n(s.mpptCount)} MPPT × ${n(s.inputsPerMppt) ?? 1} input(s)`,
        n(s.maxInputCurrentPerMpptA) !== null && `${n(s.maxInputCurrentPerMpptA)} A per MPPT`,
        n(s.maxIscPerMpptA) !== null && `Isc max ${n(s.maxIscPerMpptA)} A per MPPT`,
      ]);
  return join([
    n(s.acKw) !== null && `${n(s.acKw)} kW`,
    typeof s.phase === 'string' && `${s.phase}-phase`,
    typeof s.batteryClass === 'string' && `battery ${s.batteryClass}`,
    Array.isArray(s.batteryVoltageRangeV) && `battery range ${s.batteryVoltageRangeV.join('–')} V`,
    n(s.maxDcV) !== null && `max DC ${n(s.maxDcV)} V`,
    n(s.standbyDcV) !== null && `standby above ${n(s.standbyDcV)} V`,
    range,
    trackers,
    n(s.maxInputCurrentPerInputA) !== null && `${n(s.maxInputCurrentPerInputA)} A per input`,
    n(s.maxPvKwp) !== null && `max PV ${n(s.maxPvKwp)} kWp`,
    s.specsUnverified === true && 'specs unverified',
  ]);
}

function batterySpecs(s: Json): string {
  return join([
    n(s.nominalV) !== null && `${n(s.nominalV)} V`,
    n(s.kwh) !== null && `${n(s.kwh)} kWh each`,
    n(s.maxDischargeA) !== null && `max discharge ${n(s.maxDischargeA)} A`,
    s.specsUnverified === true && 'specs unverified',
  ]);
}

/**
 * Fuse, breaker and wire sizes of this option, the same as its purchasing list and drawings. The string fuse, PV wire
 * and earth wire come from the engine's rules; the AC and battery sizes from the saved checks (AC-01/02, BT-01/02).
 */
function protectionLines(o: ContextOption, panel: ContextItem | null): string[] {
  const lines: string[] = [];
  const isc = n(panel?.specs.iscA);
  if (isc !== null && o.strings.length) {
    const max = n(panel!.specs.maxSeriesFuseA);
    const fuse = stringFuseA({ iscA: isc, ...(max !== null ? { maxSeriesFuseA: max } : {}) });
    const need = `${STRING_FUSE_FACTOR} × Isc ${isc} A = ${r(STRING_FUSE_FACTOR * isc)} A`;
    const limit = max !== null ? `panel max series fuse ${max} A` : 'panel max series fuse not on file, confirm on the datasheet';
    lines.push(
      `PV string protection: ${
        fuse !== null ? `${fuse} A gPV fuse, 1000 V DC, on + and on − of every string (${need}; ${limit})` : `no standard gPV fuse size fits (${need}; ${limit}), check the panel datasheet`
      }; DC isolator 1000 V DC, at least ${DC_ISOLATOR_MIN_A} A, one per string`,
      `PV wire: ${PV_CABLE_MM2} mm² PV1-F / H1Z2Z2-K, + and − of every string`,
    );
  }
  const check = (code: string) => o.checks.find((c) => c.code === code)?.value ?? null;
  const breaker = n(check('AC01_AC_BREAKER'));
  if (breaker !== null) {
    lines.push(
      `AC: ${join([
        `${breaker} A breakers (solar feed, bypass feed, load-out)`,
        check('AC02_AC_CONDUCTOR') && `THHN wire ${check('AC02_AC_CONDUCTOR')}`,
        `earth wire ${Math.max(8, egcMm2(breaker))} mm² green`,
      ])}`,
    );
  }
  const ocpd = check('BT02_BATTERY_OCPD');
  if (o.battery && o.batteryCount > 0 && ocpd) {
    const mccb = n(/^(\d+) A DC MCCB/.exec(ocpd)?.[1]);
    lines.push(
      `Battery circuit: ${join([ocpd, check('BT01_BATTERY_CABLE') && `cable ${check('BT01_BATTERY_CABLE')}`, mccb !== null && `earth wire ${egcMm2(mccb)} mm² green`])}`,
    );
  }
  return lines;
}

/** What makes two options the same on screen (Best = Better when the roof is full). */
function optionKey(o: ContextOption): string {
  return JSON.stringify([
    o.inverter?.id,
    o.battery?.id,
    o.batteryCount,
    o.arrays.map((a) => [a.surface, a.panel?.id, a.count]),
    o.strings.map((s) => [s.mppt, s.input, s.series, s.parallel]),
    o.checks.map((c) => [c.code, c.status, c.value]),
  ]);
}

function optionText(o: ContextOption, showMoney: boolean): string[] {
  const lines: string[] = [];
  const res = obj(o.results) ?? {};
  const prod = obj(res.production) ?? {};
  const kwp = n(prod.kWp);
  lines.push(`== ${o.label} (saved ${when(o.savedAt)}) ==`);
  const panels = o.arrays.reduce((t, a) => t + a.count, 0);
  const panel = o.arrays.find((a) => a.panel)?.panel ?? null;
  lines.push(
    `Panels: ${panels} × ${itemName(panel)}${kwp !== null ? ` (${r(kwp, 2)} kWp)` : ''}; ${panel ? panelSpecs(panel.specs) : ''}`,
  );
  if (o.arrays.length) lines.push(`On: ${o.arrays.map((a) => `${a.surface} ${a.count}`).join(', ')}`);
  lines.push(`Inverter: ${itemName(o.inverter)}${o.inverter ? `; ${inverterSpecs(o.inverter.specs)}` : ''}`);
  if (o.battery && o.batteryCount > 0) lines.push(`Battery: ${o.batteryCount} × ${itemName(o.battery)}; ${batterySpecs(o.battery.specs)}`);
  else lines.push('Battery: none');
  if (o.strings.length) {
    lines.push(
      `Strings: ${o.strings
        .map((s) =>
          join(
            [
              `MPPT${s.mppt} input ${s.input}: ${s.series} panels${s.parallel > 1 ? ` × ${s.parallel} parallel` : ''} on ${s.surface}`,
              s.voc !== null && `cold Voc ${r(s.voc)} V`,
            ],
            ' ',
          ),
        )
        .join('; ')}`,
    );
  }
  lines.push(...protectionLines(o, panel));
  const unstrung = n(res.unstrung);
  if (unstrung) lines.push(`Panels that could not be strung: ${unstrung}`);
  if (res.limitedBySite === true) lines.push('Size limited by the roof space (not the target).');

  const bad = o.checks.filter((c) => c.status !== 'pass');
  const good = o.checks.filter((c) => c.status === 'pass').map((c) => c.code);
  for (const c of bad) {
    const colour = c.status === 'fail' ? 'RED' : c.status === 'warn' ? 'YELLOW' : c.status.toUpperCase();
    lines.push(
      `Check ${c.code} ${colour}: ${clip(c.message, 240)}${c.value ? ` | value ${c.value}` : ''}${c.limit ? ` | limit ${c.limit}` : ''}${
        c.overrideReason ? ` | overridden by an engineer: "${clip(c.overrideReason, 160)}"` : ''
      }`,
    );
  }
  if (good.length) lines.push(`Green checks: ${good.join(', ')}`);

  const offset = pct(res.offset);
  const monthly = n(prod.monthlyKwh);
  const brown = obj(res.brownout);
  lines.push(
    `Results: ${join([
      monthly !== null && `${Math.round(monthly)} kWh/month solar`,
      offset && `offset ${offset}`,
      n(res.batteryKwh) !== null && `battery ${r(n(res.batteryKwh)!)} kWh`,
      brown && n(brown.hoursTypical) !== null && `brownout backup about ${r(n(brown.hoursTypical)!)} h typical use`,
    ]) || 'none saved'}`,
  );
  if (showMoney) {
    const sav = obj(res.savings) ?? {};
    const money = join([
      peso(sav.monthlySavingPhp) && `saves ${peso(sav.monthlySavingPhp)}/month`,
      n(sav.paybackYears) !== null && n(sav.paybackYears)! > 0 && `payback ${r(n(sav.paybackYears)!)} years`,
      peso(res.bomTotalPhp) && `materials ${peso(res.bomTotalPhp)}`,
    ]);
    if (money) lines.push(`Money: ${money}`);
  }
  return lines;
}

/** The plain-text summary added to the question (empty when there is nothing saved to describe). */
export function designContextText(x: DesignContextInput): string {
  const lines: string[] = [];
  lines.push(`Client open on screen: ${clip(x.clientName, 80)}${x.supplyPhase ? ` (${x.supplyPhase}-phase supply)` : ''}`);
  if (!x.options.length) {
    lines.push('No saved design yet for this client (they must press Save first).');
    return lines.join('\n');
  }
  if (x.unsaved) lines.push('NOTE: the screen has changes that are not saved yet. This summary is the last SAVE.');
  const a = x.options[0]!.assumptions ?? {};
  lines.push(
    `Assumptions: ${join([
      n(a.ratePhpPerKwh) !== null && `rate ₱${n(a.ratePhpPerKwh)}/kWh${typeof a.rateDate === 'string' ? ` (${a.rateDate})` : ''}`,
      n(a.peakSunHours) !== null && `${n(a.peakSunHours)} sun hours`,
      pct(a.derating) && `derating ${pct(a.derating)}`,
      pct(a.nightShare) && `night share ${pct(a.nightShare)}`,
      n(a.coldVocFactor) !== null && `cold Voc factor ${n(a.coldVocFactor)}`,
      n(a.hotCellTempC) !== null && `hot cell ${n(a.hotCellTempC)} °C`,
      pct(a.mpptMinMargin) && `MPPT min margin ${pct(a.mpptMinMargin)}`,
      a.exportMode === 'net-metering' ? 'net metering' : 'zero export',
    ])}`,
  );
  if (!x.showMoney) lines.push('Pesos are hidden for this user (crew).');

  const seen = new Map<string, string>();
  for (const o of x.options) {
    const key = optionKey(o);
    const same = seen.get(key);
    if (same) {
      lines.push(`== ${o.label} == same equipment, strings and checks as ${same}.`);
      continue;
    }
    seen.set(key, o.label);
    lines.push(...optionText(o, x.showMoney));
  }

  // What each non-green check means and how to fix it (the same words as "What does this mean?").
  const codes = [...new Set(x.options.flatMap((o) => o.checks.filter((c) => c.status !== 'pass').map((c) => c.code)))];
  const notes = codes
    .map((code) => {
      const h = checkHelp(code);
      return h ? `${code}: ${h.what} Fix: ${h.fix}` : null;
    })
    .filter((s): s is string => !!s);
  if (notes.length) lines.push('Check notes:', ...notes);

  let text = lines.join('\n');
  if (text.length > MAX_CONTEXT_CHARS) text = `${text.slice(0, MAX_CONTEXT_CHARS - 20)}\n… (summary cut)`;
  return text;
}

// ---------------------------------------------------------------- loading (with the asker's own sign-in)

/** The small part of the Supabase client the loader uses (the real client fits; tests pass a fake). */
export interface ContextDb {
  // deno-lint-ignore no-explicit-any
  from(table: string): any;
  rpc?(fn: string, args: Record<string, unknown>): any;
}

const missingRpc = { data: null, error: { code: 'PGRST202', message: 'no rpc' } };

/** PostgREST "function not found" (PGRST202) or Postgres undefined_function (42883). */
export function isMissingFunction(e: { code?: string; message?: string } | null | undefined): boolean {
  return !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function/i.test(e.message ?? ''));
}

interface Rows<T> {
  data: T[] | null;
  error: { code?: string; message: string } | null;
}

const LABEL_ORDER = ['Good', 'Better', 'Best'];
const uniq = <T>(xs: (T | null | undefined)[]) => [...new Set(xs.filter((x): x is T => x !== null && x !== undefined))];

/**
 * Loads the open client's last saved designs with the asker's own database client (their JWT): row level security
 * returns nothing for a client of another company, and then this returns null. Designs come from client_designs, which
 * gives crew results without pesos; designContextText also drops pesos when showMoney is false.
 */
export async function loadDesignContext(
  db: ContextDb,
  clientId: string,
  opts: { showMoney: boolean; unsaved: boolean },
): Promise<DesignContextInput | null> {
  const client = await db.from('clients').select('id, name, supply_phase').eq('id', clientId).maybeSingle();
  if (client.error || !client.data) return null;

  const site = await db.from('sites').select('id').eq('client_id', clientId).order('created_at').limit(1).maybeSingle();
  const base: DesignContextInput = {
    clientName: String(client.data.name ?? 'Client'),
    supplyPhase: (client.data.supply_phase as string | null) ?? null,
    unsaved: opts.unsaved,
    showMoney: opts.showMoney,
    options: [],
  };
  if (site.error || !site.data) return base;

  // client_designs (migration 66) takes every peso amount out of results for crew. Before that migration the
  // function is missing and the direct read is used.
  const cols = 'id, option_label, assumptions, results, inverter_id, battery_id, battery_count, created_at';
  const query = (q: any) => q.eq('site_id', site.data.id).neq('status', 'archived').order('created_at', { ascending: false }).limit(30);
  let designs: Rows<Json> = db.rpc ? await query(db.rpc('client_designs', { p_client_id: clientId }).select(cols)) : missingRpc;
  if (designs.error && isMissingFunction(designs.error)) designs = await query(db.from('designs').select(cols).eq('client_id', clientId));
  if (designs.error || !designs.data?.length) return base;
  const latest = new Map<string, Json>();
  for (const d of designs.data) if (!latest.has(String(d.option_label))) latest.set(String(d.option_label), d);
  const picked = LABEL_ORDER.filter((l) => latest.has(l)).map((l) => latest.get(l)!);
  const ids = picked.map((d) => String(d.id));

  const [checks, strings, arrays] = (await Promise.all([
    db.from('design_checks').select('design_id, check_code, status, value, limit, message, override_reason').in('design_id', ids),
    db.from('design_strings').select('design_id, surface_id, mppt, input, series_count, parallel_count, voc, isc').in('design_id', ids),
    db.from('design_arrays').select('design_id, surface_id, panel_id, count').in('design_id', ids),
  ])) as [Rows<Json>, Rows<Json>, Rows<Json>];
  const surfaceIds = uniq([...(strings.data ?? []), ...(arrays.data ?? [])].map((x) => x.surface_id as string | null));
  const itemIds = uniq([
    ...picked.flatMap((d) => [d.inverter_id as string | null, d.battery_id as string | null]),
    ...(arrays.data ?? []).map((a) => a.panel_id as string | null),
  ]);
  const [surfaces, items] = (await Promise.all([
    surfaceIds.length ? db.from('surfaces').select('id, name, direction').in('id', surfaceIds) : Promise.resolve({ data: [], error: null }),
    itemIds.length ? db.from('catalog_items').select('id, type, brand, model, specs').in('id', itemIds) : Promise.resolve({ data: [], error: null }),
  ])) as [Rows<Json>, Rows<Json>];
  const surfaceName = (id: unknown) => {
    const s = (surfaces.data ?? []).find((x) => x.id === id);
    return s ? join([String(s.name ?? 'Surface'), typeof s.direction === 'string' && s.direction ? `(${s.direction})` : null], ' ') : 'a surface';
  };
  const item = (id: unknown): ContextItem | null => {
    const i = (items.data ?? []).find((x) => x.id === id);
    return i ? { id: String(i.id), type: String(i.type), brand: String(i.brand ?? ''), model: String(i.model ?? ''), specs: obj(i.specs) ?? {} } : null;
  };

  base.options = picked.map((d) => ({
    label: String(d.option_label),
    savedAt: String(d.created_at),
    assumptions: obj(d.assumptions) ?? {},
    results: obj(d.results),
    inverter: item(d.inverter_id),
    battery: item(d.battery_id),
    batteryCount: n(d.battery_count) ?? 0,
    arrays: (arrays.data ?? []).filter((a) => a.design_id === d.id).map((a) => ({ surface: surfaceName(a.surface_id), panel: item(a.panel_id), count: n(a.count) ?? 0 })),
    strings: (strings.data ?? [])
      .filter((s) => s.design_id === d.id)
      .map((s) => ({
        surface: surfaceName(s.surface_id),
        mppt: n(s.mppt) ?? 1,
        input: n(s.input) ?? 1,
        series: n(s.series_count) ?? 0,
        parallel: n(s.parallel_count) ?? 1,
        voc: n(s.voc),
        isc: n(s.isc),
      }))
      .sort((a, b) => a.mppt - b.mppt || a.input - b.input),
    checks: (checks.data ?? [])
      .filter((c) => c.design_id === d.id)
      .map((c) => ({
        code: String(c.check_code),
        status: String(c.status),
        value: (c.value as string | null) ?? null,
        limit: (c.limit as string | null) ?? null,
        message: String(c.message ?? ''),
        overrideReason: (c.override_reason as string | null) ?? null,
      })),
  }));
  return base;
}
