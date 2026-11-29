/**
 * Doc 07 screen 8: everything printed on the client's quote, built from saved designs.
 * Pure data; the create-quote server function renders it to PDF and the app shows the same numbers.
 * Client-facing: equipment is shown with quantities but without unit costs, and the markup is folded
 * into "Equipment and materials" (the installer's own price breakdown stays in the price snapshot).
 */
import type { OptionLabel } from './sizing.js';
import { PEE_DISCLAIMER, quoteTotals, type QuoteTotals } from './quote.js';

/**
 * The installer's standard labour price. Labour for an option = perKwpPhp × the option's kWp + fixedPhp.
 * Set once per company; no PH figure is built in (doc 07 gives none), so it starts at zero.
 */
export interface LaborRates {
  perKwpPhp: number; // installation per kWp of panels
  fixedPhp: number; // per job: mobilisation, inverter and battery setup, testing
}

/** Standard labour for a system of this size, rounded up to the next ₱100. */
export const standardLaborPhp = (r: LaborRates, kWp: number) => Math.ceil((r.perKwpPhp * kWp + r.fixedPhp) / 100) * 100;

export interface QuoteTerms {
  markupPct: number; // 0.25 = 25 % on equipment
  /** Used for every option when laborRates is absent (the installer typed a price). */
  laborPhp: number;
  /** When set, each option's labour follows the standard rates and laborPhp is ignored. */
  laborRates?: LaborRates;
  permitsPhp: number;
  contingencyPct: number;
  validityDays: number;
  issuedOn: string; // YYYY-MM-DD
  /** Free text per item; blank prints "Per manufacturer's warranty". */
  warranties: { panels?: string; inverter?: string; battery?: string; workmanship?: string };
  notes?: string;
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
  lines: QuoteBomLine[];
  checks: QuoteCheck[];
}

export interface QuoteDocInput {
  company: { name: string; address?: string | null; contact?: string | null };
  client: { name: string; address?: string | null; contact?: string | null };
  monthlyUseKwh: number;
  monthlyBillPhp: number;
  assumptions: { ratePhpPerKwh: number; rateDate: string; peakSunHours: number; derating: number; nightShare: number };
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
  system: { label: string; value: string }[];
  equipment: { section: string; items: { description: string; qty: number }[] }[];
  price: { label: string; amountPhp: number }[];
  totals: QuoteTotals;
  savings: { label: string; value: string }[];
  overrides: { message: string; by: string; reason: string; at: string }[];
  warranties: { label: string; value: string }[];
  assumptions: string[];
  notes: string | null;
  disclaimers: string[];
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

/** Labour on one option: standard rates by kWp, or the single price the installer typed. */
export const optionLaborPhp = (o: Pick<QuoteOptionInput, 'kWp'>, t: Pick<QuoteTerms, 'laborPhp' | 'laborRates'>) =>
  t.laborRates ? standardLaborPhp(t.laborRates, o.kWp) : t.laborPhp;

export function optionTotals(o: QuoteOptionInput, t: QuoteTerms): QuoteTotals {
  return quoteTotals({
    equipmentPhp: equipmentCostPhp(o),
    markupPct: t.markupPct,
    laborPhp: optionLaborPhp(o, t),
    permitsPhp: t.permitsPhp,
    contingencyPct: t.contingencyPct,
    validityDays: t.validityDays,
    issuedOn: t.issuedOn,
  });
}

/** Payback on the full quoted price (the sizing screen shows it on equipment only). */
export const paybackYears = (totalPhp: number, monthlySavingPhp: number) =>
  monthlySavingPhp > 0 ? Math.round((totalPhp / (monthlySavingPhp * 12)) * 10) / 10 : null;

export const unresolvedReds = (o: QuoteOptionInput) => o.checks.filter((c) => c.status === 'fail' && !c.override);

const systemLine = (o: QuoteOptionInput) => `${o.panels} × ${o.panelName} = ${o.kWp.toFixed(2)} kWp`;
const batteryLine = (o: QuoteOptionInput) =>
  o.batteryCount > 0 && o.batteryName ? `${o.batteryCount} × ${o.batteryName} = ${o.batteryKwh.toFixed(1)} kWh` : 'None';
const nightLine = (o: QuoteOptionInput) =>
  o.batteryCount === 0
    ? 'No battery'
    : o.lastsNight
      ? 'Whole night (6 pm to 6 am) on an average day'
      : `${pct(o.nightShareCovered)} of night use${o.runsOutAt ? `, lasts until about ${to12h(o.runsOutAt)}` : ''}`;

export function buildQuoteDocument(i: QuoteDocInput): QuoteDocument {
  const t = i.terms;
  const sel = i.options.find((o) => o.label === i.selected);
  if (!sel) throw new Error(`Option ${i.selected} is not saved`);
  const totals = optionTotals(sel, t);
  const reds = unresolvedReds(sel);

  const sections = new Map<string, { description: string; qty: number }[]>();
  for (const l of sel.lines) {
    if (l.qty <= 0) continue;
    const name = SECTION_NAMES[l.section] ?? l.section;
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name)!.push({ description: l.description, qty: l.qty });
  }
  const unpriced = sel.lines.filter((l) => l.qty > 0 && l.unitPricePhp == null).length;
  const w = t.warranties;
  const manuf = "Per manufacturer's warranty";

  return {
    quoteNo: i.quoteNo,
    issuedOn: t.issuedOn,
    validUntil: totals.validUntil ?? t.issuedOn,
    company: i.company,
    client: i.client,
    selected: sel.label,
    draft: reds.length > 0,
    draftReasons: reds.map((c) => c.message),
    summary: i.options.map((o) => {
      const ot = optionTotals(o, t);
      return {
        label: o.label,
        system: systemLine(o),
        battery: batteryLine(o),
        offset: o.offset,
        monthlySavingPhp: o.monthlySavingPhp,
        totalPhp: ot.totalPhp,
        paybackYears: paybackYears(ot.totalPhp, o.monthlySavingPhp),
        blocked: unresolvedReds(o).length > 0,
      };
    }),
    system: [
      { label: 'Solar panels', value: systemLine(sel) },
      { label: 'Inverter', value: sel.inverterName },
      { label: 'Battery', value: batteryLine(sel) },
      { label: 'Expected production', value: `${sel.dailyKwh.toFixed(1)} kWh/day, about ${Math.round(sel.monthlyKwh).toLocaleString('en-PH')} kWh/month` },
      { label: 'Share of your use', value: pct(sel.offset) },
      { label: 'Night coverage', value: nightLine(sel) },
    ],
    equipment: [...sections].map(([section, items]) => ({ section, items })),
    price: [
      { label: 'Equipment and materials', amountPhp: r2(totals.equipmentPhp + totals.markupPhp) },
      { label: 'Installation labour', amountPhp: totals.laborPhp },
      { label: 'Permits and processing', amountPhp: totals.permitsPhp },
      { label: 'Contingency', amountPhp: totals.contingencyPhp },
    ].filter((p) => p.amountPhp > 0 || p.label === 'Equipment and materials'),
    totals,
    savings: [
      { label: 'Current bill', value: `${peso(i.monthlyBillPhp)}/month (${Math.round(i.monthlyUseKwh).toLocaleString('en-PH')} kWh)` },
      { label: 'Estimated saving', value: `${peso(sel.monthlySavingPhp)}/month, ${peso(sel.monthlySavingPhp * 12)}/year` },
      { label: 'Share of the bill covered', value: pct(sel.billCoverage) },
      {
        label: 'Simple payback',
        value: paybackYears(totals.totalPhp, sel.monthlySavingPhp) != null ? `${paybackYears(totals.totalPhp, sel.monthlySavingPhp)} years on the total price` : 'n/a',
      },
    ],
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
      `Meralco rate ₱${i.assumptions.ratePhpPerKwh.toFixed(2)}/kWh (${i.assumptions.rateDate}); peak sun ${i.assumptions.peakSunHours} h/day; system derating ${pct(i.assumptions.derating)}.`,
      `Night use (6 pm to 6 am) taken as ${pct(i.assumptions.nightShare)} of daily use. Zero export: savings count only energy used on site, no net metering.`,
      `Equipment prices as of ${[...new Set(sel.lines.map((l) => l.priceDate).filter(Boolean))].sort().pop() ?? i.terms.issuedOn}.${unpriced ? ` Includes ${unpriced} minor item(s) sourced locally.` : ''}`,
    ],
    notes: t.notes?.trim() || null,
    disclaimers: [
      'Production and savings are estimates from the assumptions above; actual results depend on weather, shading and how the household uses power.',
      'Final design is subject to a site survey. ' + PEE_DISCLAIMER,
      'Prices are valid until the date shown at the top of this quotation and may change after that.',
    ],
    snapshot: { designId: sel.designId, terms: t, totals, lines: sel.lines },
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
    panelName: `${ctx.panel.brand} ${ctx.panel.watts} W`,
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
