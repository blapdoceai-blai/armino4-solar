/**
 * Doc 07 "Quote pricing build-up" (re-uploaded 3 Dec 2026): materials are the contractor's COST.
 * cost lines → total cost → overhead → profit margin → VAT → selling price; then the client price
 * breakdown (margin spread over categories so they add up exactly to the selling price), the four
 * payment milestones with the cash-flow check, the maintenance plan and the optional installation
 * guarantee. The client sees only the selling price, categories, Included/FREE lines and milestones.
 *
 * Every rate is the company's own (companies.pricing_defaults); DEFAULT_PRICING holds doc 07's
 * placeholders, which are not market prices.
 */

export type MobilizationTier = 'T1' | 'T2' | 'T3' | 'T4';

export const MOBILIZATION_TIERS: { tier: MobilizationTier; label: string }[] = [
  { tier: 'T1', label: 'Metro Manila' },
  { tier: 'T2', label: 'Nearby provinces' },
  { tier: 'T3', label: 'Far Luzon' },
  { tier: 'T4', label: 'Visayas–Mindanao' },
];

/** A company's standard pricing (all fractions: 0.2 = 20 %). */
export interface PricingRates {
  /** Extra balance-of-system not in the BOM, share of materials. */
  extraBosPct: number;
  laborPerKwpPhp: number;
  peePlansPhp: number; // PEE plans, signing & sealing
  lguPermitCfeiPhp: number; // LGU electrical permit + CFEI
  meralcoNmPhp: number; // Meralco net-metering processing
  haulingPhp: number; // hauling, delivery, scaffolding (local)
  mobilizationPhp: Record<MobilizationTier, number>;
  firstYearMaintenancePhp: number;
  /** Year-1 maintenance given free to the client (still counted in cost). */
  firstYearMaintenanceFree: boolean;
  /** Share of (materials + installation labour). */
  warrantyReservePct: number;
  contingencyPct: number;
  overheadPct: number; // share of total cost
  /** Share of the price before VAT: price = (cost + overhead) ÷ (1 − margin). */
  marginPct: number;
  /** VAT on the price (0.12). Ignored (0) when taxMode is 'non-vat'. */
  vatPct: number;
  /**
   * BIR registration (3 Dec 2026). 'vat': VAT-registered, 12% VAT is added and shown on the quote (NIRC
   * Sec. 106: a VAT-registered seller must charge it). 'non-vat': no VAT line; the seller pays percentage
   * tax (NIRC Sec. 116, 3%) on gross sales, so it is built into the price like a cost.
   * Absent: quotes before 3 Dec 2026 (vatPct as set, no percentage tax).
   */
  taxMode?: 'vat' | 'non-vat';
  /** Percentage tax for non-VAT sellers (0.03). 0 if the owner chose the 8% income-tax option instead. */
  percentageTaxPct?: number;
  /** Payment milestones. */
  depositPhp: number;
  /** Payment 2 = this share of the non-net-metering amount − deposit. */
  preInstallPct: number;
  /** Payment 3 = rest of the non-net-metering amount + this share of the net-metering amount. */
  energizedNmPct: number;
  /** Maintenance plan from year 2: share of the selling price per year. */
  maintenanceAnnualPct: number;
  /** Profit panel warnings (optional). */
  minMarginPct?: number;
  pricePerKwpMinPhp?: number;
  pricePerKwpMaxPhp?: number;
  /** Optional installation guarantee (default off). Must also appear in the contract. */
  guarantee?: { enabled: boolean; days: number; refundPctPerDay: number };
}

/** Rates plus what is set per quote. */
export interface PricingTerms extends PricingRates {
  mobilizationTier: MobilizationTier;
  /** Carport, raised frames: from the BOM or a lump sum. */
  structuresPhp: number;
  /**
   * The client applies for Meralco net metering (3 Dec 2026). False: zero export, so no Meralco
   * net-metering processing and no 4th payment; PEE plans and the LGU permit stay (a zero-export system
   * still needs the local permit and DU notification, DOE DC2026-08-0017). Absent = true (older quotes).
   */
  netMetering?: boolean;
  /** Special discount on this quote, taken off the price before VAT (comes out of the margin). */
  discountPhp?: number;
}

/** The tax setup actually used. */
export function taxOf(t: Pick<PricingRates, 'taxMode' | 'vatPct' | 'percentageTaxPct'>): { vatPct: number; percentageTaxPct: number; mode: 'vat' | 'non-vat' | 'legacy' } {
  if (t.taxMode === 'non-vat') return { vatPct: 0, percentageTaxPct: t.percentageTaxPct ?? 0.03, mode: 'non-vat' };
  if (t.taxMode === 'vat') return { vatPct: t.vatPct, percentageTaxPct: 0, mode: 'vat' };
  return { vatPct: t.vatPct, percentageTaxPct: 0, mode: 'legacy' };
}

/** Doc 07 placeholders (3 Dec 2026). Each company sets its own. */
export const DEFAULT_PRICING: PricingTerms = {
  extraBosPct: 0.03,
  laborPerKwpPhp: 8000,
  peePlansPhp: 35000,
  lguPermitCfeiPhp: 15000,
  meralcoNmPhp: 10000,
  haulingPhp: 10000,
  mobilizationPhp: { T1: 15000, T2: 30000, T3: 50000, T4: 80000 },
  firstYearMaintenancePhp: 8000,
  firstYearMaintenanceFree: true,
  warrantyReservePct: 0.03,
  contingencyPct: 0.05,
  overheadPct: 0.1,
  marginPct: 0.2,
  vatPct: 0.12,
  taxMode: 'vat',
  percentageTaxPct: 0.03,
  depositPhp: 30000,
  preInstallPct: 0.5,
  energizedNmPct: 0.5,
  maintenanceAnnualPct: 0.015,
  mobilizationTier: 'T1',
  structuresPhp: 0,
};

export type CostKey =
  | 'materials'
  | 'extraBos'
  | 'labor'
  | 'peePlans'
  | 'lguPermit'
  | 'meralcoNm'
  | 'hauling'
  | 'mobilization'
  | 'firstYearMaintenance'
  | 'structures'
  | 'warrantyReserve'
  | 'contingency';

export interface CostLine {
  key: CostKey;
  label: string;
  basis: string;
  amountPhp: number;
}

export type CategoryKey = 'inverter' | 'battery' | 'netMetering' | 'permits' | 'mobilization' | 'solarInstallation' | 'discount' | 'vat';

export interface ClientCategory {
  key: CategoryKey;
  label: string;
  amountPhp: number;
}

export interface Milestone {
  no: 1 | 2 | 3 | 4;
  key: 'signing' | 'pre_install' | 'energized' | 'net_metering';
  label: string;
  /** When it falls due. */
  due: string;
  /** How it is worked out (client-safe: no cost or margin). */
  basis: string;
  amountPhp: number;
}

export interface TurnkeyInput {
  /** BOM at the lowest landed supplier cost. */
  materialsPhp: number;
  /** BOM sections 'inverter' and 'battery' (for the client categories). */
  inverterPhp: number;
  batteryPhp: number;
  kWp: number;
  batteryKwh: number;
  terms: PricingTerms;
  /** The client's utility, short name (2026-12-07); missing = Meralco. */
  utility?: string;
}

export interface TurnkeyPricing {
  costLines: CostLine[];
  totalCostPhp: number;
  overheadPhp: number;
  /** Profit = margin × price before VAT (less any discount). */
  profitPhp: number;
  /** Price before VAT and before the discount. */
  listPriceBeforeVatPhp: number;
  discountPhp: number;
  /** Non-VAT sellers: percentage tax paid to BIR, built into the price (0 for VAT-registered). */
  percentageTaxPhp: number;
  /** The client applies for net metering (Meralco processing and payment 4 included). */
  netMetering: boolean;
  taxMode: 'vat' | 'non-vat' | 'legacy';
  priceBeforeVatPhp: number;
  vatPhp: number;
  sellingPricePhp: number;
  /** price before VAT ÷ total cost: every cost category is multiplied by it for the client. */
  factor: number;
  /** Client price breakdown, adds up exactly to the selling price. */
  categories: ClientCategory[];
  /** Net-metering service amount incl. VAT (milestone 4 basis). */
  netMeteringAmountPhp: number;
  milestones: Milestone[];
  /** Cash-flow check: payments 1 + 2 must cover materials bought before installation. */
  cashFlow: { neededPhp: number; paidBeforeInstallPhp: number; shortPhp: number; ok: boolean; message: string | null };
  maintenance: { firstYearFree: boolean; annualPct: number; annualFeePhp: number; text: string };
  guarantee: { days: number; refundPctPerDay: number; refundPerDayPhp: number; text: string } | null;
  profit: {
    /** Price before VAT − total cost (before overhead). */
    grossProfitPhp: number;
    grossProfitPct: number;
    /** Margin after overhead (= marginPct of price before VAT). */
    netProfitPhp: number;
    netProfitPct: number;
    pricePerKwpPhp: number;
    pricePerBatteryKwhPhp: number | null;
    kwpRange: 'below' | 'inside' | 'above' | null;
    warnings: string[];
  };
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const peso = (x: number) => '₱' + Math.round(x).toLocaleString('en-PH');
const pctTxt = (x: number) => `${Math.round(x * 1000) / 10}%`;

/**
 * The turnkey price of one option.
 *
 * Contingency base: every cost line above it EXCEPT mobilization and first-year maintenance. That is
 * what reproduces doc 07's reference figures (total cost ≈ ₱1,000,035 "incl. Tier 1 mobilization and
 * free first-year maintenance"); the table itself says "% of all above". Flagged to Billy 3 Dec 2026.
 */
export function turnkeyPricing(i: TurnkeyInput): TurnkeyPricing {
  const t = i.terms;
  const materials = Math.max(0, i.materialsPhp);
  const extraBos = materials * t.extraBosPct;
  const labor = t.laborPerKwpPhp * i.kWp;
  const mob = t.mobilizationPhp[t.mobilizationTier] ?? 0;
  const warranty = (materials + labor) * t.warrantyReservePct;
  const lines: (Omit<CostLine, 'amountPhp'> & { amount: number })[] = [];
  const add = (key: CostKey, label: string, basis: string, amount: number) => lines.push({ key, label, basis, amount });
  add('materials', 'Materials', 'Purchasing list at supplier cost', materials);
  add('extraBos', 'Extra BOS not in the purchasing list', `${pctTxt(t.extraBosPct)} of materials`, extraBos);
  add('labor', 'Installation labour', `${peso(t.laborPerKwpPhp)}/kWp × ${i.kWp.toFixed(2)} kWp`, labor);
  add('peePlans', 'PEE plans, signing & sealing', 'Lump sum', t.peePlansPhp);
  add('lguPermit', 'LGU electrical permit + CFEI', 'Lump sum', t.lguPermitCfeiPhp);
  const nm = t.netMetering !== false;
  if (nm) add('meralcoNm', `${i.utility ?? 'Meralco'} net-metering processing`, 'Lump sum', t.meralcoNmPhp);
  add('hauling', 'Hauling, delivery, scaffolding', 'Lump sum (local)', t.haulingPhp);
  add('mobilization', 'Mobilization', `${t.mobilizationTier} ${MOBILIZATION_TIERS.find((m) => m.tier === t.mobilizationTier)?.label ?? ''}`.trim(), mob);
  add(
    'firstYearMaintenance',
    t.firstYearMaintenanceFree ? 'First-year maintenance (free to client)' : 'First-year maintenance',
    'Lump sum',
    t.firstYearMaintenancePhp,
  );
  add('structures', 'Structures (carport, raised frames)', 'Lump sum', t.structuresPhp);
  add('warrantyReserve', 'Warranty reserve', `${pctTxt(t.warrantyReservePct)} of materials + labour`, warranty);
  const contBase = lines.filter((l) => l.key !== 'mobilization' && l.key !== 'firstYearMaintenance').reduce((s, l) => s + l.amount, 0);
  const contingency = contBase * t.contingencyPct;
  add('contingency', 'Contingency', `${pctTxt(t.contingencyPct)} of the lines above except mobilization and first-year maintenance`, contingency);

  const totalCost = lines.reduce((s, l) => s + l.amount, 0);
  const overhead = totalCost * t.overheadPct;
  const margin = Math.min(0.95, Math.max(0, t.marginPct));
  const tax = taxOf(t);
  // Non-VAT: percentage tax is a share of the price, like the margin, so the margin is kept.
  const listPrice = (totalCost + overhead) / Math.max(0.05, 1 - margin - tax.percentageTaxPct);
  const discount = Math.min(Math.max(0, t.discountPhp ?? 0), listPrice);
  const priceBeforeVat = listPrice - discount;
  const ptax = priceBeforeVat * tax.percentageTaxPct;
  const profit = priceBeforeVat - totalCost - overhead - ptax;
  const vat = priceBeforeVat * tax.vatPct;
  const selling = r2(priceBeforeVat + vat);
  // Categories are shown at the list price; the discount is its own line.
  const factor = totalCost > 0 ? listPrice / totalCost : 1;

  // Client categories: cost × factor, rounded to centavos; "Solar, wiring…" takes the remainder so
  // the lines add up exactly to the selling price.
  const nmCost = t.peePlansPhp + t.lguPermitCfeiPhp + (nm ? t.meralcoNmPhp : 0);
  const vatR = r2(vat);
  const discR = r2(discount);
  const cat = (key: CategoryKey, label: string, cost: number): ClientCategory => ({ key, label, amountPhp: r2(cost * factor) });
  const fixed = [
    cat('inverter', 'Inverter', i.inverterPhp),
    cat('battery', 'Battery', i.batteryPhp),
    nm ? cat('netMetering', 'Net metering', nmCost) : cat('permits', 'Permits & PEE plans', nmCost),
    cat('mobilization', 'Mobilization', mob),
  ];
  const remainder = r2(selling - vatR + discR - fixed.reduce((s, c) => s + c.amountPhp, 0));
  const categories: ClientCategory[] = [
    ...fixed,
    { key: 'solarInstallation' as const, label: 'Solar, wiring, mounting, design & installation', amountPhp: remainder },
    { key: 'discount' as const, label: 'Special discount', amountPhp: -discR },
    { key: 'vat' as const, label: tax.vatPct > 0 ? `VAT ${pctTxt(tax.vatPct)}` : 'VAT (not VAT-registered)', amountPhp: vatR },
  ].filter((c) => c.amountPhp !== 0 || c.key === 'solarInstallation' || (c.key === 'vat' && tax.mode === 'legacy'));

  // Milestones. Net-metering amount includes VAT.
  // Zero export: no net-metering service, so no 4th payment; payment 3 is the rest.
  const nmAmount = nm ? r2(nmCost * factor * (1 + tax.vatPct)) : 0;
  const nonNm = r2(selling - nmAmount);
  const p1 = r2(Math.min(t.depositPhp, selling));
  const p2 = r2(Math.max(0, nonNm * t.preInstallPct - p1));
  const p4 = nm ? r2(nmAmount * (1 - t.energizedNmPct)) : 0;
  const p3 = r2(selling - p1 - p2 - p4);
  const allMilestones: Milestone[] = [
    { no: 1, key: 'signing', label: 'Deposit', due: 'On signing the contract', basis: 'Fixed amount', amountPhp: p1 },
    {
      no: 2,
      key: 'pre_install',
      label: 'Pre-installation',
      due: '1 day before installation',
      basis: nm
        ? `${pctTxt(t.preInstallPct)} of the system price (excluding net metering service), less the deposit`
        : `${pctTxt(t.preInstallPct)} of the system price, less the deposit`,
      amountPhp: p2,
    },
    {
      no: 3,
      key: 'energized',
      label: 'System energized',
      due: '7 days after commissioning',
      basis: nm ? `Rest of the system price + ${pctTxt(t.energizedNmPct)} of the net metering service` : 'Rest of the system price',
      amountPhp: p3,
    },
    {
      no: 4,
      key: 'net_metering',
      label: 'Net metering approved',
      due: `7 days after the ${i.utility ?? 'Meralco'} net-metering contract`,
      basis: 'Rest of the net metering service',
      amountPhp: p4,
    },
  ];
  const milestones = nm ? allMilestones : allMilestones.filter((m) => m.key !== 'net_metering');

  const needed = r2(materials + extraBos + t.structuresPhp);
  const paidBefore = r2(p1 + p2);
  const short = r2(Math.max(0, needed - paidBefore));
  const annualFee = r2(selling * t.maintenanceAnnualPct);
  const g = t.guarantee?.enabled ? t.guarantee : null;

  const pricePerKwp = i.kWp > 0 ? selling / i.kWp : 0;
  const kwpRange =
    t.pricePerKwpMinPhp == null && t.pricePerKwpMaxPhp == null
      ? null
      : t.pricePerKwpMinPhp != null && pricePerKwp < t.pricePerKwpMinPhp
        ? 'below'
        : t.pricePerKwpMaxPhp != null && pricePerKwp > t.pricePerKwpMaxPhp
          ? 'above'
          : 'inside';
  const warnings: string[] = [];
  const effMargin = priceBeforeVat > 0 ? profit / priceBeforeVat : 0;
  if (t.minMarginPct != null && effMargin < t.minMarginPct - 1e-9) warnings.push(`Margin ${pctTxt(effMargin)} is under your minimum of ${pctTxt(t.minMarginPct)}.`);
  if (kwpRange === 'below') warnings.push(`Price per kWp ${peso(pricePerKwp)} is below your range (from ${peso(t.pricePerKwpMinPhp!)}).`);
  if (kwpRange === 'above') warnings.push(`Price per kWp ${peso(pricePerKwp)} is above your range (up to ${peso(t.pricePerKwpMaxPhp!)}).`);
  if (short > 0) warnings.push(`Short by ${peso(short)} — raise deposit or payment 2 %.`);
  if (discount > 0 && profit < 0) warnings.push(`The ${peso(discount)} discount is more than your profit: this job loses ${peso(-profit)}.`);
  else if (discount > 0) warnings.push(`Discount ${peso(discount)} comes out of your profit (now ${peso(profit)}).`);

  return {
    costLines: lines.map((l) => ({ key: l.key, label: l.label, basis: l.basis, amountPhp: r2(l.amount) })),
    totalCostPhp: r2(totalCost),
    overheadPhp: r2(overhead),
    profitPhp: r2(profit),
    listPriceBeforeVatPhp: r2(listPrice),
    discountPhp: discR,
    percentageTaxPhp: r2(ptax),
    netMetering: nm,
    taxMode: tax.mode,
    priceBeforeVatPhp: r2(priceBeforeVat),
    vatPhp: vatR,
    sellingPricePhp: selling,
    factor,
    categories,
    netMeteringAmountPhp: nmAmount,
    milestones,
    cashFlow: {
      neededPhp: needed,
      paidBeforeInstallPhp: paidBefore,
      shortPhp: short,
      ok: short === 0,
      message: short > 0 ? `Short by ${peso(short)} — raise deposit or payment 2 %` : null,
    },
    maintenance: {
      firstYearFree: t.firstYearMaintenanceFree,
      annualPct: t.maintenanceAnnualPct,
      annualFeePhp: annualFee,
      text:
        (t.firstYearMaintenanceFree ? 'Year 1: FREE. ' : '') +
        `From year ${t.firstYearMaintenanceFree ? 2 : 1}: ${peso(annualFee)} per year (${pctTxt(t.maintenanceAnnualPct)} of the system price), optional.`,
    },
    guarantee: g
      ? {
          days: g.days,
          refundPctPerDay: g.refundPctPerDay,
          refundPerDayPhp: r2(selling * g.refundPctPerDay),
          text: `Installed within ${g.days} days, or we refund ${pctTxt(g.refundPctPerDay)} of the price (${peso(selling * g.refundPctPerDay)}) per day of delay.`,
        }
      : null,
    profit: {
      grossProfitPhp: r2(priceBeforeVat - ptax - totalCost),
      grossProfitPct: priceBeforeVat > 0 ? (priceBeforeVat - ptax - totalCost) / priceBeforeVat : 0,
      netProfitPhp: r2(profit),
      netProfitPct: priceBeforeVat > 0 ? profit / priceBeforeVat : 0,
      pricePerKwpPhp: r2(pricePerKwp),
      pricePerBatteryKwhPhp: i.batteryKwh > 0 ? r2(selling / i.batteryKwh) : null,
      kwpRange,
      warnings,
    },
  };
}

/** Value lines the client sees as "Included" / "FREE" (doc 07). Workmanship from the quote's warranty text. */
export function includedLines(t: PricingTerms, workmanship?: string): { label: string; value: string }[] {
  return [
    { label: 'Design & engineering', value: 'Included' },
    { label: 'Transfer switch / bypass', value: 'Included' },
    { label: 'Workmanship warranty', value: workmanship?.trim() ? `Included (${workmanship.trim()})` : 'Included' },
    { label: 'Monitoring setup', value: 'Included' },
    ...(t.firstYearMaintenanceFree ? [{ label: 'First-year maintenance', value: 'FREE' }] : []),
  ];
}

/** What the client may see of a turnkey price: no cost lines, overhead or margin. */
export interface ClientPricing {
  sellingPricePhp: number;
  vatPhp: number;
  categories: ClientCategory[];
  included: { label: string; value: string }[];
  milestones: Milestone[];
  maintenance: TurnkeyPricing['maintenance'];
  guarantee: TurnkeyPricing['guarantee'];
  /** False: zero export, no net-metering service in the price (3 Dec 2026; absent on older quotes = true). */
  netMetering?: boolean;
  /** One line about tax for the client, e.g. "VAT-exempt sale: we are not VAT-registered (non-VAT)." */
  taxNote?: string | null;
}

export const clientPricing = (p: TurnkeyPricing, t: PricingTerms, workmanship?: string): ClientPricing => ({
  sellingPricePhp: p.sellingPricePhp,
  vatPhp: p.vatPhp,
  categories: p.categories,
  included: includedLines(t, workmanship),
  milestones: p.milestones,
  maintenance: p.maintenance,
  guarantee: p.guarantee,
  netMetering: p.netMetering,
  taxNote:
    p.taxMode === 'non-vat'
      ? 'No VAT: we are not VAT-registered (non-VAT), so no VAT is added to this price.'
      : p.taxMode === 'vat' && p.vatPhp > 0
        ? `Price includes ${pctTxt(t.vatPct)} VAT (${peso(p.vatPhp)}).`
        : null,
});

const num = (x: unknown, min: number, max: number): number | undefined =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : undefined;

/**
 * Read pricing terms from JSON (companies.pricing_defaults, a create-quote body, a saved snapshot).
 * camelCase keys; anything missing or out of range falls back to `base`. Returns an error string
 * only for a value that is present but wrong.
 */
export function parsePricingTerms(x: unknown, base: PricingTerms = DEFAULT_PRICING): PricingTerms | string {
  if (x == null) return base;
  if (typeof x !== 'object' || Array.isArray(x)) return 'pricing must be an object';
  const o = x as Record<string, unknown>;
  const out: PricingTerms = { ...base, mobilizationPhp: { ...base.mobilizationPhp } };
  const fracs: (keyof PricingTerms)[] = [
    'extraBosPct',
    'warrantyReservePct',
    'contingencyPct',
    'overheadPct',
    'vatPct',
    'percentageTaxPct',
    'preInstallPct',
    'energizedNmPct',
    'maintenanceAnnualPct',
  ];
  for (const k of fracs) {
    if (o[k] == null) continue;
    const v = num(o[k], 0, 1);
    if (v === undefined) return `pricing.${k} must be a fraction from 0 to 1`;
    (out as unknown as Record<string, number>)[k] = v;
  }
  if (o.marginPct != null) {
    const v = num(o.marginPct, 0, 0.9);
    if (v === undefined) return 'pricing.marginPct must be a fraction from 0 to 0.9';
    out.marginPct = v;
  }
  const amounts: (keyof PricingTerms)[] = [
    'laborPerKwpPhp',
    'peePlansPhp',
    'lguPermitCfeiPhp',
    'meralcoNmPhp',
    'haulingPhp',
    'firstYearMaintenancePhp',
    'depositPhp',
    'structuresPhp',
    'discountPhp',
  ];
  for (const k of amounts) {
    if (o[k] == null) continue;
    const v = num(o[k], 0, 1e9);
    if (v === undefined) return `pricing.${k} must be zero or more`;
    (out as unknown as Record<string, number>)[k] = v;
  }
  if (o.mobilizationPhp != null) {
    if (typeof o.mobilizationPhp !== 'object') return 'pricing.mobilizationPhp must be { T1, T2, T3, T4 }';
    const m = o.mobilizationPhp as Record<string, unknown>;
    for (const tier of ['T1', 'T2', 'T3', 'T4'] as const) {
      if (m[tier] == null) continue;
      const v = num(m[tier], 0, 1e9);
      if (v === undefined) return `pricing.mobilizationPhp.${tier} must be zero or more`;
      out.mobilizationPhp[tier] = v;
    }
  }
  if (o.mobilizationTier != null) {
    if (!['T1', 'T2', 'T3', 'T4'].includes(String(o.mobilizationTier))) return 'pricing.mobilizationTier must be T1, T2, T3 or T4';
    out.mobilizationTier = o.mobilizationTier as MobilizationTier;
  }
  if (o.firstYearMaintenanceFree != null) out.firstYearMaintenanceFree = o.firstYearMaintenanceFree === true;
  if (o.netMetering != null) out.netMetering = o.netMetering !== false;
  if (o.taxMode != null) {
    if (o.taxMode !== 'vat' && o.taxMode !== 'non-vat') return "pricing.taxMode must be 'vat' or 'non-vat'";
    out.taxMode = o.taxMode;
  } else if (o.vatPct === 0) delete out.taxMode; // saved before 3 Dec 2026 with VAT 0: priced exactly as then
  for (const k of ['minMarginPct'] as const) {
    if (o[k] === null) delete out[k];
    else if (o[k] != null) {
      const v = num(o[k], 0, 0.9);
      if (v === undefined) return `pricing.${k} must be a fraction from 0 to 0.9`;
      out[k] = v;
    }
  }
  for (const k of ['pricePerKwpMinPhp', 'pricePerKwpMaxPhp'] as const) {
    if (o[k] === null) delete out[k];
    else if (o[k] != null) {
      const v = num(o[k], 0, 1e7);
      if (v === undefined) return `pricing.${k} must be zero or more`;
      out[k] = v;
    }
  }
  if (o.guarantee === null) delete out.guarantee;
  else if (o.guarantee != null) {
    const g = o.guarantee as Record<string, unknown>;
    const days = num(g.days, 1, 365);
    const refund = num(g.refundPctPerDay, 0, 0.1);
    if (typeof g !== 'object' || days === undefined || refund === undefined)
      return 'pricing.guarantee needs days (1–365) and refundPctPerDay (0 to 0.1)';
    out.guarantee = { enabled: g.enabled === true, days: Math.round(days), refundPctPerDay: refund };
  }
  return out;
}
