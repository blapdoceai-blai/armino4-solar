/**
 * Doc 07 screen 8: everything printed on the client's quote, built from saved designs.
 * Pure data; the create-quote server function renders it to PDF and the app shows the same numbers.
 * Client-facing: equipment is shown with quantities but without unit costs, and the markup is folded
 * into "Equipment and materials" (the installer's own price breakdown stays in the price snapshot).
 */
import { capFirst, possessive, utilityShort } from './utilities.js';
import type { OptionLabel } from './sizing.js';
import type { Direction, SurfaceType } from './types.js';
import { PEE_DISCLAIMER, quoteTotals, type QuoteTotals } from './quote.js';
import { clientPricing, turnkeyPricing, type ClientPricing, type PricingTerms } from './pricing.js';
import { panelLabel } from './production.js';
import { atLeastHoursText } from './backup.js';
import { DEFAULT_FINANCING_PLANS, financingRows, FINANCING_AS_OF, type FinancingPlan, type FinancingRow } from './financing.js';
import { scopeOfWork, totalTaxLine, type ScopeLine } from './client-scope.js';

/**
 * The installer's standard labour price. Labour for an option =
 * perKwpPhp × kWp + fixedPhp + pctOfEquipment × the option's equipment cost, rounded up to ₱100.
 */
export interface LaborRates {
  perKwpPhp: number; // installation per kWp of panels
  fixedPhp: number; // per job: mobilisation, inverter and battery setup, testing
  /** Share of the option's equipment cost (0.1 = 10 %). */
  pctOfEquipment?: number;
}

/** Standard permits and processing: fixedPhp + pctOfEquipment × equipment cost, rounded up to ₱100. */
export interface PermitRates {
  fixedPhp: number;
  pctOfEquipment?: number;
}

/**
 * The app's starting recommendation when a company has not set its own prices (30 Nov 2026).
 * A rule of thumb, not a market survey: labour 10 % and permits/processing 4 % of the equipment
 * cost. Shown as "app recommendation" and editable; each company should replace it with its own.
 */
export const RECOMMENDED_LABOR: LaborRates = { perKwpPhp: 0, fixedPhp: 0, pctOfEquipment: 0.1 };
export const RECOMMENDED_PERMITS: PermitRates = { fixedPhp: 0, pctOfEquipment: 0.04 };

const up100 = (x: number) => (x > 0 ? Math.ceil(x / 100 - 1e-9) * 100 : 0);

/** Standard labour for a system of this size and equipment cost, rounded up to the next ₱100. */
export const standardLaborPhp = (r: LaborRates, kWp: number, equipmentPhp = 0) =>
  up100(r.perKwpPhp * kWp + r.fixedPhp + (r.pctOfEquipment ?? 0) * equipmentPhp);

export const standardPermitsPhp = (r: PermitRates, equipmentPhp: number) => up100(r.fixedPhp + (r.pctOfEquipment ?? 0) * equipmentPhp);

export interface QuoteTerms {
  markupPct: number; // 0.25 = 25 % on equipment
  /** Used for every option when laborRates is absent (the installer typed a price). */
  laborPhp: number;
  /** When set, each option's labour follows the standard rates and laborPhp is ignored. */
  laborRates?: LaborRates;
  permitsPhp: number;
  /** When set, each option's permits follow these rates and permitsPhp is ignored. */
  permitRates?: PermitRates;
  contingencyPct: number;
  validityDays: number;
  issuedOn: string; // YYYY-MM-DD
  /** The client's utility, short name, for the net-metering cost line and payment 4 (2026-12-07); missing = Meralco. */
  utility?: string;
  /** Free text per item; blank prints "Per manufacturer's warranty". */
  warranties: { panels?: string; inverter?: string; battery?: string; workmanship?: string };
  notes?: string;
  /** Ways to pay printed on the quote. Absent: DEFAULT_FINANCING_PLANS (dated public offers). [] prints none. */
  financing?: FinancingPlan[];
  /**
   * Doc 07 turnkey pricing (3 Dec 2026). When set, it prices the quote and markup, labour, permits
   * and contingency above are ignored. Absent: the older markup pricing (quotes before 3 Dec 2026).
   */
  pricing?: PricingTerms;
}

/** Days after which a supplier price is called old (same default as the app's price alerts). */
export const OLD_PRICE_DAYS = 60;

const dayNo = (d: string) => Math.floor(Date.parse(d.slice(0, 10) + 'T00:00:00Z') / 86400000);

/**
 * The quote's price-date line (6 Dec 2026): the OLDEST price date the quote uses, not the newest, and
 * the items whose price is older than OLD_PRICE_DAYS on the issue date, by name.
 */
export function priceDateLine(lines: Pick<QuoteBomLine, 'description' | 'priceDate'>[], issuedOn: string, oldDays = OLD_PRICE_DAYS): string {
  const dated = lines.filter((l) => l.priceDate && /^\d{4}-\d{2}-\d{2}/.test(l.priceDate)) as { description: string; priceDate: string }[];
  if (!dated.length) return `Equipment prices as of ${issuedOn}.`;
  const dates = [...new Set(dated.map((l) => l.priceDate.slice(0, 10)))].sort();
  const oldest = dates[0]!;
  const newest = dates[dates.length - 1]!;
  const head = oldest === newest ? `Equipment prices as of ${oldest}.` : `Equipment prices as of ${oldest} (oldest) to ${newest}.`;
  const today = dayNo(issuedOn);
  const old = new Map<string, string>();
  for (const l of [...dated].sort((a, b) => a.priceDate.localeCompare(b.priceDate))) {
    if (Number.isFinite(today) && today - dayNo(l.priceDate) > oldDays) {
      const name = clientText(l.description);
      if (!old.has(name)) old.set(name, l.priceDate.slice(0, 10));
    }
  }
  if (!old.size) return head;
  const list = [...old].map(([n, d]) => `${n} (${d})`).join('; ');
  return `${head} Prices older than ${oldDays} days, to be confirmed with the supplier before ordering: ${list}.`;
}

export const DEFAULT_TERMS: Omit<QuoteTerms, 'issuedOn'> = {
  markupPct: 0.2,
  laborPhp: 0,
  permitsPhp: 0,
  contingencyPct: 0.05,
  validityDays: 15,
  warranties: {},
};

export interface QuoteBomLine {
  description: string;
  section: string;
  qty: number;
  unitPricePhp: number | null;
  supplier: string | null;
  priceDate: string | null;
}

export interface QuoteCheck {
  code: string;
  status: 'pass' | 'warn' | 'fail';
  message: string;
  override?: { by: string; reason: string; at: string };
}

/** The parts of BrownoutBackup the quote needs (read back from designs.results.brownout). */
export interface QuoteBrownout {
  hoursTypical: number;
  hoursAllOn: number;
  runningKw: number;
  dailyKwh: number;
  inverterKw: number;
  efficiency?: number;
  loadNames: string[];
}

/** Read results.brownout from a saved design; null when missing or malformed. */
export function quoteBrownoutFrom(x: unknown): QuoteBrownout | null {
  if (typeof x !== 'object' || x === null) return null;
  const r = x as Record<string, unknown>;
  // JSON turns Infinity into null: a load list with no hours lasts without limit.
  const n = (v: unknown, inf = false) => (typeof v === 'number' && Number.isFinite(v) ? v : inf && v === null ? Infinity : NaN);
  const out = {
    hoursTypical: n(r.hoursTypical, true),
    hoursAllOn: n(r.hoursAllOn, true),
    runningKw: n(r.runningKw),
    dailyKwh: n(r.dailyKwh),
    inverterKw: n(r.inverterKw),
    ...(typeof r.efficiency === 'number' ? { efficiency: r.efficiency } : {}),
    loadNames: Array.isArray(r.loadNames) ? r.loadNames.map(String).slice(0, 60) : [],
  };
  return [out.hoursTypical, out.hoursAllOn, out.runningKw, out.dailyKwh, out.inverterKw].some((v) => Number.isNaN(v)) ? null : out;
}

/** The parts of NearZeroBill the quote needs (read back from designs.results.nearZero). */
export interface QuoteNearZero {
  reached: boolean;
  blockedBy: 'roof' | 'net-metering-cap' | null;
  basis: 'rainy-season-day' | 'year-with-banked-credits';
  fixedChargesPhp: number;
  fixedChargesDate: string;
  highestBillPhp: number;
}

/** Read results.nearZero from a saved design; null when missing or malformed. */
export function quoteNearZeroFrom(x: unknown): QuoteNearZero | null {
  if (typeof x !== 'object' || x === null) return null;
  const r = x as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const out: QuoteNearZero = {
    reached: r.reached === true,
    blockedBy: r.blockedBy === 'roof' || r.blockedBy === 'net-metering-cap' ? r.blockedBy : null,
    basis: r.basis === 'year-with-banked-credits' ? 'year-with-banked-credits' : 'rainy-season-day',
    fixedChargesPhp: num(r.fixedChargesPhp),
    fixedChargesDate: typeof r.fixedChargesDate === 'string' ? r.fixedChargesDate.slice(0, 20) : '',
    highestBillPhp: num(r.highestBillPhp),
  };
  return Number.isNaN(out.fixedChargesPhp) || Number.isNaN(out.highestBillPhp) ? null : out;
}

/**
 * Near-zero bill line for clients (2026-12-06). Never says the bill is ₱0: the Meralco fixed charges stay.
 */
export function nearZeroClientLine(n: QuoteNearZero, utility = 'Meralco'): string {
  if (!n.reached) return n.blockedBy === 'net-metering-cap' ? 'Not possible here: it would need more than the 100 kW net-metering limit.' : 'Roof too small for near-zero.';
  return `Only ${utility} fixed charges remain: about ${peso(n.fixedChargesPhp)}/month (${utility} ${n.fixedChargesDate}). Not a ₱0 bill.`;
}

/** One saved design (one row of public.designs with its lines and checks). */
export interface QuoteOptionInput {
  label: OptionLabel;
  designId: string;
  panelName: string;
  panelWatts: number;
  panels: number;
  kWp: number;
  inverterName: string;
  batteryName: string | null;
  batteryCount: number;
  batteryKwh: number;
  dailyKwh: number;
  monthlyKwh: number;
  offset: number; // production ÷ use
  nightShareCovered: number;
  runsOutAt: string | null;
  lastsNight: boolean;
  monthlySavingPhp: number;
  billCoverage: number;
  /** Net metering only: kWh/day sent to the grid, and its credit per month (included in monthlySavingPhp). */
  exportedKwhPerDay?: number;
  exportCreditMonthlyPhp?: number;
  /** Brownout backup on the client's ticked loads (absent on designs saved before 2026-12-01, or no loads). */
  brownout?: QuoteBrownout | null;
  /** Near-zero bill option only (absent on designs saved before 2026-12-06). */
  nearZero?: QuoteNearZero | null;
  /** Panels by surface and facing (doc 08 hourly model). Absent: one group at the option's average orientation. */
  arrays?: { kWp: number; orientationFactor: number; direction?: Direction; type?: SurfaceType }[];
  lines: QuoteBomLine[];
  checks: QuoteCheck[];
}

export interface QuoteDocInput {
  company: { name: string; address?: string | null; contact?: string | null };
  client: { name: string; address?: string | null; contact?: string | null };
  monthlyUseKwh: number;
  monthlyBillPhp: number;
  assumptions: {
    /** The client's utility (2026-12-07); missing = Meralco. */
    utilityId?: string;
    utilityName?: string;
    ratePhpPerKwh: number;
    rateDate: string;
    peakSunHours: number;
    derating: number;
    nightShare: number;
    /** For the brownout backup note; missing = 90%. */
    batteryDoD?: number;
    /** Missing = zero export (quotes saved before 2026-12-01). */
    exportMode?: 'zero' | 'net-metering';
    exportCreditPhpPerKwh?: number;
    exportCreditDate?: string;
    /** 'appliances': no bill history, use estimated from the load list (2026-12-02). */
    usageSource?: 'bill' | 'appliances';
    loadList?: unknown[];
    loadAllowance?: number;
  };
  options: QuoteOptionInput[];
  selected: OptionLabel;
  terms: QuoteTerms;
  quoteNo: string;
}

export interface QuoteOptionSummary {
  label: OptionLabel;
  system: string; // "24 × TCL 615 W = 14.76 kWp"
  battery: string;
  offset: number;
  monthlySavingPhp: number;
  totalPhp: number;
  paybackYears: number | null;
  blocked: boolean;
  /** Monthly payment per enabled financing plan (cash = 0), same order as QuoteDocument.financingRows. */
  monthlyByPlan: { planId: string; name: string; monthlyPaymentPhp: number }[];
  /** Near-zero bill: what stays on the Meralco bill (this option, or a Near-zero option that is the same system). */
  billAfter?: string;
}

export interface QuoteDocument {
  quoteNo: string;
  issuedOn: string;
  validUntil: string;
  company: QuoteDocInput['company'];
  client: QuoteDocInput['client'];
  selected: OptionLabel;
  /** Unresolved red checks: the PDF is a draft and cannot be sent. */
  draft: boolean;
  draftReasons: string[];
  summary: QuoteOptionSummary[];
  /** Options left out of the summary because they repeat another one (same equipment and price). */
  sameAs: { label: string; sameAs: string }[];
  system: { label: string; value: string }[];
  equipment: { section: string; items: { description: string; qty: number }[] }[];
  price: { label: string; amountPhp: number }[];
  totals: QuoteTotals;
  /**
   * Turnkey quotes only: what the client sees of the price (categories adding up to the selling price,
   * Included/FREE lines, the four payment milestones, maintenance plan, optional guarantee).
   * Saved as quotes.client_breakdown / quotes.milestones / quotes.maintenance_plan.
   */
  clientPricing: ClientPricing | null;
  savings: { label: string; value: string }[];
  /** Ways to pay for the priced option, as label/value lines (proposal page, PDF). */
  financing: { label: string; value: string }[];
  /** The same, structured. */
  financingRows: FinancingRow[];
  overrides: { message: string; by: string; reason: string; at: string }[];
  warranties: { label: string; value: string }[];
  assumptions: string[];
  notes: string | null;
  disclaimers: string[];
  /** Everything the total price covers, as descriptions without amounts (client copy, total only). */
  scope: ScopeLine[];
  /** One line under the total about tax ("Total price, VAT 12% included."), or null. */
  taxLine: string | null;
  /** Installer-only record: prices used, with supplier and date (quotes.price_snapshot). */
  snapshot: {
    designId: string;
    terms: QuoteTerms;
    totals: QuoteTotals;
    lines: QuoteBomLine[];
  };
}

const SECTION_NAMES: Record<string, string> = {
  panels: 'Solar panels',
  inverter: 'Inverter',
  battery: 'Battery',
  mounting: 'Mounting',
  dc: 'DC cables and connectors',
  protection: 'Protection',
  ac: 'AC side',
  earthing: 'Earthing',
  other: 'Other',
};

const peso = (x: number) => '₱' + x.toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const pct = (x: number) => `${Math.round(x * 100)}%`;
const r2 = (x: number) => Math.round(x * 100) / 100;
const to12h = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

export const equipmentCostPhp = (o: QuoteOptionInput) => r2(o.lines.reduce((s, l) => s + (l.unitPricePhp ?? 0) * l.qty, 0));

/** Labour on one option: standard rates by kWp and equipment cost, or the single price the installer typed. */
export const optionLaborPhp = (o: Pick<QuoteOptionInput, 'kWp'> & { equipmentPhp?: number }, t: Pick<QuoteTerms, 'laborPhp' | 'laborRates'>) =>
  t.laborRates ? standardLaborPhp(t.laborRates, o.kWp, o.equipmentPhp ?? 0) : t.laborPhp;

/** Permits on one option: standard rates, or the single price the installer typed. */
export const optionPermitsPhp = (o: { equipmentPhp?: number }, t: Pick<QuoteTerms, 'permitsPhp' | 'permitRates'>) =>
  t.permitRates ? standardPermitsPhp(t.permitRates, o.equipmentPhp ?? 0) : t.permitsPhp;

const sectionCostPhp = (o: QuoteOptionInput, section: string) =>
  r2(o.lines.filter((l) => l.section === section).reduce((s, l) => s + (l.unitPricePhp ?? 0) * l.qty, 0));

export function optionTotals(o: QuoteOptionInput, t: QuoteTerms): QuoteTotals {
  const equipmentPhp = equipmentCostPhp(o);
  if (t.pricing) {
    const tk = turnkeyPricing({
      materialsPhp: equipmentPhp,
      inverterPhp: sectionCostPhp(o, 'inverter'),
      batteryPhp: sectionCostPhp(o, 'battery'),
      kWp: o.kWp,
      batteryKwh: o.batteryKwh,
      terms: t.pricing,
      utility: t.utility,
    });
    const amt = (...keys: string[]) => r2(tk.costLines.filter((l) => keys.includes(l.key)).reduce((s, l) => s + l.amountPhp, 0));
    const contingencyPhp = amt('contingency');
    const base = quoteTotals({ equipmentPhp: 0, markupPct: 0, laborPhp: 0, permitsPhp: 0, contingencyPct: 0, validityDays: t.validityDays, issuedOn: t.issuedOn });
    return {
      equipmentPhp: amt('materials', 'extraBos', 'structures'),
      markupPhp: r2(tk.overheadPhp + tk.profitPhp),
      laborPhp: amt('labor', 'hauling', 'mobilization', 'firstYearMaintenance', 'warrantyReserve'),
      permitsPhp: amt('peePlans', 'lguPermit', 'meralcoNm'),
      subtotalPhp: r2(tk.totalCostPhp - contingencyPhp),
      contingencyPhp,
      totalPhp: tk.sellingPricePhp,
      validUntil: base.validUntil,
      vatPhp: tk.vatPhp,
      turnkey: tk,
    };
  }
  return quoteTotals({
    equipmentPhp,
    markupPct: t.markupPct,
    laborPhp: optionLaborPhp({ kWp: o.kWp, equipmentPhp }, t),
    permitsPhp: optionPermitsPhp({ equipmentPhp }, t),
    contingencyPct: t.contingencyPct,
    validityDays: t.validityDays,
    issuedOn: t.issuedOn,
  });
}

/** Payback on the full quoted price (the sizing screen shows it on equipment only). */
export const paybackYears = (totalPhp: number, monthlySavingPhp: number) =>
  monthlySavingPhp > 0 ? Math.round((totalPhp / (monthlySavingPhp * 12)) * 10) / 10 : null;

export const unresolvedReds = (o: QuoteOptionInput) => o.checks.filter((c) => c.status === 'fail' && !c.override);

/**
 * Options that would only repeat an earlier one (same equipment and the same price), e.g. Best = Better
 * when the roof is full. Each repeat maps to the option it repeats. The option in `keep` (the quoted one)
 * is never the one dropped: when it repeats an earlier option, the earlier one is dropped instead.
 */
export function repeatedOptions<T extends { label: string }>(opts: T[], key: (o: T) => string, keep?: string): { label: string; sameAs: string }[] {
  const groups = new Map<string, T[]>();
  for (const o of opts) {
    const k = key(o);
    groups.set(k, [...(groups.get(k) ?? []), o]);
  }
  const out: { label: string; sameAs: string }[] = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const kept = g.find((o) => o.label === keep) ?? g[0]!;
    for (const o of g) if (o !== kept) out.push({ label: o.label, sameAs: kept.label });
  }
  return out.sort((a, b) => opts.findIndex((o) => o.label === a.label) - opts.findIndex((o) => o.label === b.label));
}

/**
 * Text the client sees: drops the supplier cost notes and internal flags that the catalog keeps
 * in item and model names ("(₱480 + 12% VAT)", "(specs unverified)", ", model to confirm") and
 * spells out the metre unit ("— m" → ", in metres"). Staff screens keep the full text.
 */
export function clientText(text: string): string {
  return text
    .replace(/\s*\([^()]*(₱|PHP|Php)[^()]*\)/g, '')
    .replace(/\s*(₱|PHP\s?|Php\s?)\s?[\d,]+(\.\d+)?(\s*\+\s*\d+%\s*VAT)?/g, '')
    .replace(/,\s*(model|specs?|price)\s+(to confirm|unverified)(?=\))/gi, '')
    .replace(/\s*\((specs unverified|[^()]*\bto confirm)\)/gi, '')
    .replace(/\s+—\s*m$/, ', in metres')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const systemLine = (o: QuoteOptionInput) => `${o.panels} × ${clientText(o.panelName)} = ${o.kWp.toFixed(2)} kWp`;
const batteryLine = (o: QuoteOptionInput) =>
  o.batteryCount > 0 && o.batteryName ? `${o.batteryCount} × ${clientText(o.batteryName)} = ${o.batteryKwh.toFixed(1)} kWh` : 'None';
/**
 * Clients see only the worst case, every chosen load running at once (Billy 2026-12-01: the typical-use
 * figure next to it was confusing). Typical use stays on the installer's Sizing tab.
 */
const brownoutShort = (o: QuoteOptionInput) =>
  o.batteryCount > 0 && o.brownout ? `; brownout backup ${atLeastHoursText(o.brownout.hoursAllOn).replace(/ hours?$/, " h")}` : '';
const brownoutLine = (b: QuoteBrownout) =>
  `${atLeastHoursText(b.hoursAllOn).replace(/^at/, 'At').replace(/^under/, 'Under')} with your chosen loads (${b.runningKw.toFixed(1)} kW) all running, from a full battery` +
  (b.runningKw > b.inverterKw + 1e-9 ? `. Warning: that is more than the inverter's ${b.inverterKw} kW backup output, so not everything can run together.` : '.');
const nightLine = (o: QuoteOptionInput) =>
  o.batteryCount === 0
    ? 'No battery'
    : o.lastsNight
      ? 'Whole night (6 pm to 6 am) on an average day'
      : `${pct(o.nightShareCovered)} of night use${o.runsOutAt ? `, lasts until about ${to12h(o.runsOutAt)}` : ''}`;

/** "₱11,097/month for 120 months" / "₱1,234,567 upfront". */
export const financingLine = (r: FinancingRow): { label: string; value: string } => {
  if (r.kind === 'cash' || r.termMonths === 0) return { label: r.name, value: `${peso(r.downPaymentPhp)} upfront; saves ${peso(r.monthlySavingPhp)}/month from day one` };
  const down = r.downPaymentPhp > 0 ? `${peso(r.downPaymentPhp)} down, then ` : '';
  const net =
    r.netMonthlyPhp <= 0
      ? `the saving covers it with ${peso(-r.netMonthlyPhp)}/month to spare`
      : `about ${peso(r.netMonthlyPhp)}/month more than the saving`;
  return { label: `${r.name} (${r.terms})`, value: `${down}${peso(r.monthlyPaymentPhp)}/month; saves ${peso(r.monthlySavingPhp)}/month, so ${net}` };
};

export function buildQuoteDocument(i: QuoteDocInput): QuoteDocument {
  const t = { ...i.terms, utility: i.terms.utility ?? utilityShort(i.assumptions) };
  const plans = t.financing ?? DEFAULT_FINANCING_PLANS;
  // A Near-zero option the roof can't reach is left out (the card says "roof too small"), unless it is the quoted one.
  const options = i.options.filter((o) => o.label !== 'Near-zero' || o.nearZero?.reached === true || o.label === i.selected);
  const sel = options.find((o) => o.label === i.selected);
  if (!sel) throw new Error(`Option ${i.selected} is not saved`);
  const totals = optionTotals(sel, t);
  const reds = unresolvedReds(sel);
  const finRows = financingRows(totals.totalPhp, sel.monthlySavingPhp, plans);
  const repeats = repeatedOptions(
    options,
    (o) => [systemLine(o), batteryLine(o), o.inverterName, Math.round(optionTotals(o, t).totalPhp)].join('|'),
    sel.label,
  );
  const loanPlans = plans.filter((p) => p.enabled !== false && p.kind !== 'cash');
  const cp = totals.turnkey && t.pricing ? clientPricing(totals.turnkey, t.pricing, t.warranties.workmanship) : null;

  const sections = new Map<string, { description: string; qty: number }[]>();
  for (const l of sel.lines) {
    if (l.qty <= 0) continue;
    const name = SECTION_NAMES[l.section] ?? l.section;
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name)!.push({ description: clientText(l.description), qty: l.qty });
  }
  const unpriced = sel.lines.filter((l) => l.qty > 0 && l.unitPricePhp == null).length;
  const w = t.warranties;
  const netMetering = i.assumptions.exportMode === 'net-metering';
  const du = utilityShort(i.assumptions);
  const duPossessive = possessive(du);
  const manuf = "Per manufacturer's warranty";
  // The near-zero result for an option: its own, or that of a Near-zero option it stands in for (same system).
  const nearZeroOf = (o: QuoteOptionInput): QuoteNearZero | null =>
    o.nearZero ?? options.find((x) => x.nearZero?.reached && repeats.some((r) => r.label === x.label && r.sameAs === o.label))?.nearZero ?? null;
  const selNearZero = nearZeroOf(sel);
  const shownNearZero = options.map(nearZeroOf).find((n) => n?.reached);

  const doc: Omit<QuoteDocument, 'scope' | 'taxLine'> = {
    quoteNo: i.quoteNo,
    issuedOn: t.issuedOn,
    validUntil: totals.validUntil ?? t.issuedOn,
    company: i.company,
    client: i.client,
    selected: sel.label,
    draft: reds.length > 0,
    draftReasons: reds.map((c) => c.message),
    sameAs: repeats,
    summary: options.filter((o) => !repeats.some((r) => r.label === o.label)).map((o) => {
      const ot = optionTotals(o, t);
      const nz = nearZeroOf(o);
      return {
        ...(nz ? { billAfter: nearZeroClientLine(nz, du) } : {}),
        label: o.label,
        system: systemLine(o),
        battery: batteryLine(o) + brownoutShort(o),
        offset: o.offset,
        monthlySavingPhp: o.monthlySavingPhp,
        totalPhp: ot.totalPhp,
        paybackYears: paybackYears(ot.totalPhp, o.monthlySavingPhp),
        blocked: unresolvedReds(o).length > 0,
        monthlyByPlan: financingRows(ot.totalPhp, o.monthlySavingPhp, plans).map((r) => ({ planId: r.planId, name: r.name, monthlyPaymentPhp: r.monthlyPaymentPhp })),
      };
    }),
    system: [
      { label: 'Solar panels', value: systemLine(sel) },
      { label: 'Inverter', value: clientText(sel.inverterName) },
      { label: 'Battery', value: batteryLine(sel) },
      { label: 'Expected production', value: `${sel.dailyKwh.toFixed(1)} kWh/day, about ${Math.round(sel.monthlyKwh).toLocaleString('en-PH')} kWh/month` },
      { label: 'Share of your use', value: pct(sel.offset) },
      { label: 'Night coverage', value: nightLine(sel) },
      ...(sel.batteryCount > 0 && sel.brownout ? [{ label: 'Brownout backup', value: brownoutLine(sel.brownout) }] : []),
    ],
    equipment: [...sections].map(([section, items]) => ({ section, items })),
    price: cp
      ? cp.categories.map((c) => ({ label: c.label, amountPhp: c.amountPhp }))
      : [
          { label: 'Equipment and materials', amountPhp: r2(totals.equipmentPhp + totals.markupPhp) },
          { label: 'Installation labour', amountPhp: totals.laborPhp },
          { label: 'Permits and processing', amountPhp: totals.permitsPhp },
          { label: 'Contingency', amountPhp: totals.contingencyPhp },
        ].filter((p) => p.amountPhp > 0 || p.label === 'Equipment and materials'),
    totals,
    clientPricing: cp,
    savings: [
      { label: 'Current bill', value: `${peso(i.monthlyBillPhp)}/month (${Math.round(i.monthlyUseKwh).toLocaleString('en-PH')} kWh)` },
      { label: 'Estimated saving', value: `${peso(sel.monthlySavingPhp)}/month, ${peso(sel.monthlySavingPhp * 12)}/year` },
      ...(netMetering && (sel.exportCreditMonthlyPhp ?? 0) > 0
        ? [
            {
              label: 'Net-metering credit',
              value: `${peso(sel.exportCreditMonthlyPhp!)}/month of the saving, for about ${Math.round((sel.exportedKwhPerDay ?? 0) * 30).toLocaleString('en-PH')} kWh/month sent to ${du}`,
            },
          ]
        : []),
      { label: 'Share of the bill covered', value: pct(sel.billCoverage) },
      ...(selNearZero ? [{ label: 'Bill after solar', value: nearZeroClientLine(selNearZero, du) }] : []),
      {
        label: 'Simple payback',
        value: paybackYears(totals.totalPhp, sel.monthlySavingPhp) != null ? `${paybackYears(totals.totalPhp, sel.monthlySavingPhp)} years on the total price` : 'n/a',
      },
    ],
    financingRows: finRows,
    financing: finRows.map(financingLine),
    overrides: sel.checks
      .filter((c) => c.status === 'fail' && c.override)
      .map((c) => ({ message: c.message, by: c.override!.by, reason: c.override!.reason, at: c.override!.at.slice(0, 10) })),
    warranties: [
      { label: 'Solar panels', value: w.panels?.trim() || manuf },
      { label: 'Inverter', value: w.inverter?.trim() || manuf },
      { label: 'Battery', value: w.battery?.trim() || manuf },
      { label: 'Workmanship', value: w.workmanship?.trim() || 'To be confirmed by the installer' },
    ],
    assumptions: [
      `${du} rate ₱${i.assumptions.ratePhpPerKwh.toFixed(2)}/kWh (${i.assumptions.rateDate}); peak sun ${i.assumptions.peakSunHours} h/day; system derating ${pct(i.assumptions.derating)}.`,
      ...(i.assumptions.usageSource === 'appliances' && i.assumptions.loadList?.length
        ? [
            `No bill history: monthly use is estimated from the client's appliance list (watts × hours × use factor, plus ${pct(i.assumptions.loadAllowance ?? 0.1)} for unlisted loads). Real use can differ; the design should be checked against the first months of bills.`,
          ]
        : []),
      `Night use (6 pm to 6 am) taken as ${pct(i.assumptions.nightShare)} of daily use${i.assumptions.usageSource === 'appliances' && i.assumptions.loadList?.length ? ' (from the appliance list)' : ''}. ` +
        (netMetering
          ? `Net metering: surplus solar is sent to ${du} and credited at ₱${(i.assumptions.exportCreditPhpPerKwh ?? 0).toFixed(2)}/kWh (blended generation cost, ${i.assumptions.exportCreditDate ?? 'date not set'}), not the full rate; credits only reduce the bill. Needs ${duPossessive} net-metering approval and a bidirectional meter.`
          : 'Zero export: savings count only energy used on site, no net metering.'),
      ...(sel.batteryCount > 0 && sel.brownout
        ? [
            `Brownout backup assumes every chosen load runs at once (${sel.brownout.loadNames.join(', ')}), so most brownouts last longer; it counts the battery only (daytime sun adds more): battery kWh × ${pct(i.assumptions.batteryDoD ?? 0.9)} usable × ${pct(sel.brownout.efficiency ?? 0.95)} battery-to-AC.`,
          ]
        : []),
      ...(shownNearZero
        ? [
            `Near-zero bill: sized so the energy charges are cancelled ${shownNearZero.basis === 'year-with-banked-credits' ? 'over the year, with net-metering credits banked from the sunny months for the rainy months' : 'even on an average rainy-season day (sun 20% lower), with the battery covering the night'}. ${capFirst(duPossessive)} fixed charges (₱${shownNearZero.fixedChargesPhp.toFixed(2)}/month as of ${shownNearZero.fixedChargesDate}) always remain while connected to ${du}; several cloudy days in a row or higher use add to the bill.`,
          ]
        : []),
      ...(loanPlans.length
        ? [
            `Monthly payments are estimates from published bank offers (${loanPlans.map((p) => p.source ?? p.name).join('; ')}). The bank sets the final rate, term and fees on approval. Defaults as of ${FINANCING_AS_OF}.`,
          ]
        : []),
      `${priceDateLine(sel.lines, i.terms.issuedOn)}${unpriced ? ` Includes ${unpriced} minor item(s) sourced locally.` : ''}`,
    ],
    notes: t.notes?.trim() || null,
    disclaimers: [
      'Production and savings are estimates from the assumptions above; actual results depend on weather, shading and how the household uses power.',
      'Final design is subject to a site survey. ' + PEE_DISCLAIMER,
      'Prices are valid until the date shown at the top of this quotation and may change after that.',
    ],
    snapshot: { designId: sel.designId, terms: t, totals, lines: sel.lines },
  };
  // Client copy with the total only (6 Dec 2026): what the total covers, described line by line, no amounts.
  return {
    ...doc,
    scope: scopeOfWork({ price: doc.price, system: doc.system, equipment: doc.equipment, netMetering, included: cp?.included, utility: du }),
    taxLine: totalTaxLine(doc.price, cp?.taxNote ?? null),
  };
}

/** From a live engine result (the app's preview, and tests). The server builds the same shape from saved rows. */
export function quoteOptionFromProject(
  po: { option: import('./sizing.js').DesignOption; bom: import('./bom.js').Bom; savings: import('./savings.js').Savings },
  ctx: {
    designId: string;
    panel: { brand: string; model: string; watts: number };
    batteryName: string | null;
    overrides?: Record<string, { by: string; reason: string; at: string }>;
  },
): QuoteOptionInput {
  const o = po.option;
  return {
    label: o.label,
    designId: ctx.designId,
    panelName: panelLabel(ctx.panel),
    panelWatts: ctx.panel.watts,
    panels: o.production.panels,
    kWp: o.production.kWp,
    inverterName: o.inverter.model,
    batteryName: ctx.batteryName,
    batteryCount: o.batteryCount,
    batteryKwh: o.batteryKwh,
    dailyKwh: o.production.dailyKwh,
    monthlyKwh: o.production.monthlyKwh,
    offset: o.offset,
    nightShareCovered: o.night.nightShareCovered,
    runsOutAt: o.night.runsOutAt,
    lastsNight: o.night.lastsNight,
    monthlySavingPhp: po.savings.monthlySavingPhp,
    billCoverage: po.savings.billCoverage,
    exportedKwhPerDay: po.savings.exportedKwhPerDay ?? 0,
    exportCreditMonthlyPhp: po.savings.exportCreditMonthlyPhp ?? 0,
    brownout: o.brownout ?? null,
    ...(o.nearZero ? { nearZero: quoteNearZeroFrom(o.nearZero) } : {}),
    lines: po.bom.lines.map((l) => ({
      description: l.description,
      section: l.section,
      qty: l.qty,
      unitPricePhp: l.unitPricePhp,
      supplier: l.supplier ?? null,
      priceDate: l.priceDate ?? null,
    })),
    checks: o.checks.map((c) => ({ code: c.code, status: c.status, message: c.message, override: ctx.overrides?.[`${o.label}:${c.code}`] })),
  };
}
