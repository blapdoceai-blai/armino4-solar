// Pure logic for create-quote: validate the request and turn saved rows into the engine's quote input.
// No I/O here (tested in logic_test.ts).
import * as engineJs from '../_shared/solar-engine.js';
import type { QuoteDoc } from './render.ts';

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LABELS = ['Good', 'Better', 'Best'];

export interface Terms {
  markupPct: number;
  laborPhp: number;
  /** Standard rates: labour per option = perKwpPhp × kWp + fixedPhp, rounded up to ₱100 (engine standardLaborPhp). */
  laborRates?: { perKwpPhp: number; fixedPhp: number; pctOfEquipment?: number };
  permitsPhp: number;
  /** Standard permits per option = fixedPhp + pctOfEquipment × equipment, rounded up to ₱100. */
  permitRates?: { fixedPhp: number; pctOfEquipment?: number };
  contingencyPct: number;
  validityDays: number;
  issuedOn: string;
  warranties: { panels?: string; inverter?: string; battery?: string; workmanship?: string };
  notes?: string;
  /** Ways to pay (engine FinancingPlan). Absent: the engine's dated defaults. */
  financing?: unknown[];
  /** Doc 07 turnkey pricing (engine PricingTerms, 3 Dec 2026). Absent: the older markup pricing. */
  pricing?: unknown;
}

export interface QuoteDocument extends QuoteDoc {
  totals: { totalPhp: number; equipmentPhp: number; markupPhp: number; laborPhp: number; permitsPhp: number; contingencyPhp: number; validUntil?: string };
  clientPricing:
    | (NonNullable<QuoteDoc['clientPricing']> & {
        sellingPricePhp: number;
        vatPhp: number;
        categories: { key: string; label: string; amountPhp: number }[];
        maintenance: Json & { text: string };
        guarantee: (Json & { text: string }) | null;
      })
    | null;
  snapshot: Json;
}
interface EngineApi {
  buildQuoteDocument(input: unknown): QuoteDocument;
  panelLabel(p: { brand: string; model: string; watts: number }): string;
  parseFinancingPlans(x: unknown): unknown[] | string;
  quoteBrownoutFrom(x: unknown): unknown;
  /** Doc 08 (proposal function). */
  parseProposalSettings(x: unknown, base?: unknown): Json | string;
  proposalStory(input: unknown): Json;
  equipmentCards(facts: unknown): Json[];
  parsePricingTerms(x: unknown): unknown;
}
export const engine = engineJs as unknown as EngineApi;

export interface QuoteRequest {
  designId: string;
  terms: Terms;
}

const num = (x: unknown, min: number, max: number) => (typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : null);
const text = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : undefined);

/** Returns the cleaned request, or an error message for a 400. `today` is YYYY-MM-DD in Manila. */
export function parseRequest(body: unknown, today: string): QuoteRequest | string {
  if (!isObj(body)) return 'Body must be a JSON object';
  if (typeof body.design_id !== 'string' || !UUID.test(body.design_id)) return 'design_id is required';
  const markupPct = num(body.markup_pct, 0, 5);
  const contingencyPct = num(body.contingency_pct, 0, 1);
  const laborPhp = num(body.labor_php, 0, 1e9);
  const permitsPhp = num(body.permits_php, 0, 1e9);
  const validityDays = num(body.validity_days, 1, 365);
  if (markupPct === null) return 'markup_pct must be a fraction between 0 and 5 (0.2 = 20%)';
  if (contingencyPct === null) return 'contingency_pct must be a fraction between 0 and 1';
  if (laborPhp === null || permitsPhp === null) return 'labor_php and permits_php must be zero or more';
  if (validityDays === null || !Number.isInteger(validityDays)) return 'validity_days must be a whole number from 1 to 365';
  // Optional standard labour rates: each option's labour then follows its own kWp.
  let laborRates: Terms['laborRates'];
  if (body.labor_rates != null) {
    const lr = isObj(body.labor_rates) ? body.labor_rates : {};
    const perKwpPhp = num(lr.per_kwp_php, 0, 1e7);
    const fixedPhp = num(lr.fixed_php, 0, 1e9);
    const pctOfEquipment = num(lr.pct_of_equipment ?? 0, 0, 1);
    if (perKwpPhp === null || fixedPhp === null || pctOfEquipment === null)
      return 'labor_rates needs per_kwp_php and fixed_php (zero or more) and pct_of_equipment from 0 to 1';
    laborRates = { perKwpPhp, fixedPhp, ...(pctOfEquipment ? { pctOfEquipment } : {}) };
  }
  let permitRates: Terms['permitRates'];
  if (body.permit_rates != null) {
    const pr = isObj(body.permit_rates) ? body.permit_rates : {};
    const fixedPhp = num(pr.fixed_php, 0, 1e9);
    const pctOfEquipment = num(pr.pct_of_equipment ?? 0, 0, 1);
    if (fixedPhp === null || pctOfEquipment === null) return 'permit_rates needs fixed_php (zero or more) and pct_of_equipment from 0 to 1';
    permitRates = { fixedPhp, ...(pctOfEquipment ? { pctOfEquipment } : {}) };
  }
  let financing: unknown[] | undefined;
  if (body.financing != null) {
    const f = engine.parseFinancingPlans(body.financing);
    if (typeof f === 'string') return f;
    financing = f;
  }
  let pricing: unknown;
  if (body.pricing != null) {
    const p = engine.parsePricingTerms(body.pricing);
    if (typeof p === 'string') return p;
    pricing = p;
  }
  const w = isObj(body.warranties) ? body.warranties : {};
  return {
    designId: body.design_id,
    terms: {
      markupPct,
      contingencyPct,
      laborPhp,
      ...(laborRates ? { laborRates } : {}),
      permitsPhp,
      ...(permitRates ? { permitRates } : {}),
      validityDays,
      issuedOn: today,
      warranties: { panels: text(w.panels, 120), inverter: text(w.inverter, 120), battery: text(w.battery, 120), workmanship: text(w.workmanship, 120) },
      notes: text(body.notes, 1500),
      ...(financing ? { financing } : {}),
      ...(pricing ? { pricing } : {}),
    },
  };
}

/** The client-facing pricing columns of a quotes row (migration 47); all null on markup-priced quotes. */
export function pricingColumns(doc: Pick<QuoteDocument, 'clientPricing'>) {
  const c = doc.clientPricing;
  if (!c) return { client_breakdown: null, milestones: null, maintenance_plan: null };
  return {
    client_breakdown: { sellingPricePhp: c.sellingPricePhp, vatPhp: c.vatPhp, categories: c.categories, included: c.included },
    milestones: c.milestones,
    maintenance_plan: { ...c.maintenance, guarantee: c.guarantee },
  };
}

/** Manila calendar date (UTC+8, no DST). */
export const manilaToday = (now = new Date()) => new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);

export interface QuoteRows {
  company: { name: string; brand_name: string | null; address: string | null; contact: string | null; tin?: string | null };
  client: { name: string; address: string | null; contact: string | null };
  /** The selected design and its saved siblings (same client and site, not archived). */
  designs: {
    id: string;
    option_label: string;
    assumptions: Json;
    results: Json | null;
    inverter_id: string | null;
    battery_id: string | null;
    battery_count: number;
  }[];
  /** surfaces: since the doc 08 proposal (2026-12-03); older callers may leave it out. */
  arrays: { design_id: string; panel_id: string; count: number; surfaces?: { type: string; direction: string; orientation_factor: number | string } | null }[];
  items: { id: string; brand: string; model: string; specs: Json }[];
  lines: { design_id: string; description: string; section: string; qty: number | string; unit_price: number | string | null; price_date: string | null; supplier_name: string | null; sort_order: number }[];
  checks: { design_id: string; check_code: string; status: 'pass' | 'warn' | 'fail'; message: string; overridden_by: string | null; override_reason: string | null; overridden_at: string | null }[];
  people: { user_id: string; full_name: string | null; prc_license: string | null }[];
}

const n = (x: unknown) => (x == null ? 0 : Number(x));
const at = (o: unknown, ...path: string[]): unknown => path.reduce<unknown>((v, k) => (isObj(v) ? v[k] : undefined), o);

/** What clients see: the brand name (or the company name), address, and contact with the TIN. */
export function companyHeader(c: QuoteRows['company']): { name: string; address: string | null; contact: string | null } {
  const contact = [c.contact?.trim(), c.tin?.trim() ? `TIN ${c.tin.trim()}` : ''].filter(Boolean).join(' · ');
  return { name: c.brand_name?.trim() || c.name, address: c.address?.trim() || null, contact: contact || null };
}

/** PNG or JPEG from the first bytes (the logo bucket takes only these two). */
export function imageKind(b: Uint8Array): 'png' | 'jpg' | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}

/** Whole positive warranty years from catalog specs, only the keys that have one. */
function years(specs: Json | null | undefined, ...keys: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of keys) {
    const v = Number(specs?.[k]);
    if (Number.isFinite(v) && v > 0 && v <= 40) out[k] = v;
  }
  return out;
}

export function quoteInput(selectedId: string, rows: QuoteRows, terms: Terms, quoteNo: string): Json | string {
  const sel = rows.designs.find((d) => d.id === selectedId);
  if (!sel) return 'Design not found';
  // The Near-zero bill option (offered 6 to 27 Dec 2026) is still in some saved designs: never quoted.
  if (!LABELS.includes(sel.option_label)) return `The ${sel.option_label} option was removed. Pick Good, Better or Best, save the design, and make the quote again.`;
  if (!sel.results) return 'This design has no saved results. Save the design again.';
  const item = (id: string | null) => rows.items.find((i) => i.id === id);
  const person = (id: string) => {
    const p = rows.people.find((x) => x.user_id === id);
    return p ? [p.full_name, p.prc_license && `PRC ${p.prc_license}`].filter(Boolean).join(', ') || 'Engineer' : 'Engineer';
  };

  // One saved design per option label: the selected one, plus the latest of each other label (rows come newest first).
  const chosen = new Map<string, QuoteRows['designs'][number]>([[sel.option_label, sel]]);
  for (const d of rows.designs) if (LABELS.includes(d.option_label) && !chosen.has(d.option_label) && d.results) chosen.set(d.option_label, d);
  const designs = [...chosen.values()].sort((a, b) => LABELS.indexOf(a.option_label) - LABELS.indexOf(b.option_label));

  const options = designs.map((d) => {
    const r = d.results as Json;
    const arrays = rows.arrays.filter((a) => a.design_id === d.id);
    const panel = item(arrays[0]?.panel_id ?? null);
    const watts = n(panel?.specs?.watts);
    const inv = item(d.inverter_id);
    const bat = item(d.battery_id);
    return {
      label: d.option_label,
      designId: d.id,
      panelName: panel ? engine.panelLabel({ brand: String(panel.brand), model: String(panel.model ?? ''), watts }) : 'Panel',
      panelWatts: watts,
      panels: arrays.reduce((s, a) => s + a.count, 0),
      kWp: n(at(r, 'production', 'kWp')),
      inverterName: inv?.model ?? 'Inverter',
      batteryName: bat?.model ?? null,
      batteryCount: d.battery_count,
      batteryKwh: n(at(r, 'batteryKwh')),
      dailyKwh: n(at(r, 'production', 'dailyKwh')),
      monthlyKwh: n(at(r, 'production', 'monthlyKwh')),
      offset: n(at(r, 'offset')),
      nightShareCovered: n(at(r, 'night', 'nightShareCovered')),
      runsOutAt: (at(r, 'night', 'runsOutAt') as string | null) ?? null,
      lastsNight: at(r, 'night', 'lastsNight') === true,
      monthlySavingPhp: n(at(r, 'savings', 'monthlySavingPhp')),
      billCoverage: n(at(r, 'savings', 'billCoverage')),
      exportedKwhPerDay: n(at(r, 'savings', 'exportedKwhPerDay')),
      exportCreditMonthlyPhp: n(at(r, 'savings', 'exportCreditMonthlyPhp')),
      brownout: engine.quoteBrownoutFrom(at(r, 'brownout')),
      // Doc 08 hourly model: each surface's kWp and facing (west walls produce later in the day).
      ...(arrays.length && arrays.every((x) => x.surfaces)
        ? {
            arrays: arrays.map((x) => ({
              kWp: (x.count * n(item(x.panel_id)?.specs?.watts)) / 1000,
              orientationFactor: n(x.surfaces!.orientation_factor) || 1,
              direction: x.surfaces!.direction,
              type: x.surfaces!.type,
            })),
          }
        : {}),
      lines: rows.lines
        .filter((l) => l.design_id === d.id)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((l) => ({
          description: l.description,
          section: l.section,
          qty: n(l.qty),
          unitPricePhp: l.unit_price == null ? null : n(l.unit_price),
          supplier: l.supplier_name,
          priceDate: l.price_date,
        })),
      // Doc 08 §7 equipment cards (proposal badges): brand, model and datasheet warranty years.
      facts: {
        panel: panel ? { brand: String(panel.brand), model: String(panel.model ?? ''), watts, ...years(panel.specs, 'productWarrantyYears', 'performanceWarrantyYears') } : null,
        inverter: inv ? { brand: String(inv.brand), model: String(inv.model ?? ''), acKw: n(inv.specs?.acKw), ...years(inv.specs, 'warrantyYears') } : null,
        battery: bat ? { brand: String(bat.brand), model: String(bat.model ?? ''), ...years(bat.specs, 'warrantyYears') } : null,
      },
      checks: rows.checks
        .filter((c) => c.design_id === d.id)
        .map((c) => ({
          code: c.check_code,
          status: c.status,
          message: c.message,
          override: c.overridden_by ? { by: person(c.overridden_by), reason: c.override_reason ?? '', at: c.overridden_at ?? '' } : undefined,
        })),
    };
  });

  const a = sel.assumptions;
  const consumption = at(sel.results, 'consumption') as Json | undefined;
  return {
    company: companyHeader(rows.company),
    client: rows.client,
    monthlyUseKwh: n(consumption?.monthlyKwh),
    monthlyBillPhp: n(consumption?.monthlyPhp),
    assumptions: {
      // The client's utility (2026-12-07); designs saved before it have none and stay Meralco.
      ...(typeof a.utilityId === 'string' && a.utilityId ? { utilityId: a.utilityId.slice(0, 40) } : {}),
      ...(typeof a.utilityName === 'string' && a.utilityName.trim() ? { utilityName: a.utilityName.trim().slice(0, 80) } : {}),
      ratePhpPerKwh: n(a.ratePhpPerKwh),
      rateDate: String(a.rateDate ?? ''),
      peakSunHours: n(a.peakSunHours),
      derating: n(a.derating),
      nightShare: n(a.nightShare),
      batteryDoD: a.batteryDoD == null ? 0.9 : n(a.batteryDoD),
      exportMode: a.exportMode === 'net-metering' ? 'net-metering' : 'zero',
      exportCreditPhpPerKwh: n(a.exportCreditPhpPerKwh),
      exportCreditDate: String(a.exportCreditDate ?? ''),
      // No bill history (2026-12-02): the quote says the use was estimated from the appliance list.
      ...(a.usageSource === 'appliances' && Array.isArray(a.loadList) && a.loadList.length
        ? { usageSource: 'appliances' as const, loadList: a.loadList as unknown[], loadAllowance: a.loadAllowance == null ? 0.1 : n(a.loadAllowance) }
        : {}),
    },
    options,
    selected: sel.option_label,
    terms,
    quoteNo,
  };
}

/** Q-YYMMDD-XXXX from the issue date and the quote id: unique without a counter. */
export const quoteNumber = (issuedOn: string, quoteId: string) => `Q-${issuedOn.slice(2).replaceAll('-', '')}-${quoteId.slice(0, 4).toUpperCase()}`;

/** Where the client copy (total only, 6 Dec 2026) sits next to the detailed PDF: <quote_id>-client.pdf. */
export const clientPdfPath = (pdfPath: string) => pdfPath.replace(/\.pdf$/i, '') + '-client.pdf';
