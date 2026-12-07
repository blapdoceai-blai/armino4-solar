/**
 * Doc 08: everything the client proposal page shows about money and the day with the system, for one
 * option, as plain JSON (stored frozen in proposals.content). Runs the hourly model (§4) and the
 * formulas (§3) with the design's own assumptions plus the installer's proposal settings (§2).
 */
import { utilityShort } from './utilities.js';
import { dayCaption, hourlyModel, LOAD_PROFILE_NAMES, SEASONS, type HourlyArray, type LoadProfileKind, type Season } from './hourly.js';
import {
  DEFAULT_MONEY_ASSUMPTIONS,
  DEFAULT_PROPOSAL_FINANCING,
  moneyAssumptionLines,
  moneyStory,
  type SavingsTarget,
  type FinancingTerms,
  type MoneyAssumptions,
  type Payback,
  type ProposalFinancing,
} from './proposal-money.js';

/** What the installer sets per proposal (doc 08 §2). Company defaults fill the gaps. */
export interface ProposalSettings {
  escalation: number;
  netMeteringWaitMonths: number;
  fixedChargesPhp: number;
  degradation: number;
  netMetering: boolean;
  /** Overrides the design's export credit (₱/kWh), e.g. the generation charge on this client's bill. */
  exportCreditPhpPerKwh?: number;
  loadProfile: LoadProfileKind;
  /** 24 hourly kW (or relative) values from a logger, when loadProfile is 'custom'. */
  customLoad?: number[];
  /** null: cash only. */
  financing: FinancingTerms | null;
  /** Year the battery is replaced in (0 = not counted). */
  batteryReplacementYear: number;
  /** Maintenance plan fee per year from year 2 (0 = none). */
  omPhpPerYear: number;
}

/**
 * Defaults. Battery replacement: LFP batteries carry a 10-year warranty and about 6,000 cycles
 * (one a day ≈ 16 years), so one replacement in year 15 is counted within the 25 years.
 */
export const DEFAULT_PROPOSAL_SETTINGS: ProposalSettings = {
  escalation: DEFAULT_MONEY_ASSUMPTIONS.escalation,
  netMeteringWaitMonths: DEFAULT_MONEY_ASSUMPTIONS.netMeteringWaitMonths,
  fixedChargesPhp: DEFAULT_MONEY_ASSUMPTIONS.fixedChargesPhp,
  degradation: DEFAULT_MONEY_ASSUMPTIONS.degradation,
  netMetering: true,
  loadProfile: 'residential',
  financing: DEFAULT_PROPOSAL_FINANCING,
  batteryReplacementYear: 15,
  omPhpPerYear: 0,
};

const num = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

/** Settings from untrusted JSON (request body, company defaults). Missing fields take `base`. Returns an error message or the settings. */
export function parseProposalSettings(x: unknown, base: ProposalSettings = DEFAULT_PROPOSAL_SETTINGS): ProposalSettings | string {
  if (x == null) return base;
  if (typeof x !== 'object' || Array.isArray(x)) return 'settings must be an object';
  const o = x as Record<string, unknown>;
  const out: ProposalSettings = { ...base };
  const field = (k: keyof ProposalSettings, min: number, max: number, label: string): string | null => {
    if (o[k] === undefined) return null;
    const v = num(o[k], min, max);
    if (v === null) return `${label} must be from ${min} to ${max}`;
    (out as unknown as Record<string, unknown>)[k] = v;
    return null;
  };
  const errs = [
    field('escalation', 0, 0.2, 'Rate escalation'),
    field('netMeteringWaitMonths', 0, 12, 'Net metering wait (months)'),
    field('fixedChargesPhp', 0, 5000, 'Fixed charges (₱/month)'),
    field('degradation', 0, 0.02, 'Panel degradation'),
    field('batteryReplacementYear', 0, 25, 'Battery replacement year'),
    field('omPhpPerYear', 0, 1_000_000, 'Maintenance fee (₱/year)'),
  ].filter(Boolean);
  if (errs.length) return errs[0]!;
  if (o.exportCreditPhpPerKwh !== undefined && o.exportCreditPhpPerKwh !== null) {
    const v = num(o.exportCreditPhpPerKwh, 0, 30);
    if (v === null) return 'Export credit must be from ₱0 to ₱30 per kWh';
    out.exportCreditPhpPerKwh = v;
  }
  if (o.netMetering !== undefined) out.netMetering = o.netMetering === true;
  if (o.loadProfile !== undefined) {
    if (typeof o.loadProfile !== 'string' || !(o.loadProfile in LOAD_PROFILE_NAMES)) return 'Unknown load profile';
    out.loadProfile = o.loadProfile as LoadProfileKind;
  }
  if (out.loadProfile === 'custom') {
    const c = o.customLoad ?? base.customLoad;
    if (!Array.isArray(c) || c.length !== 24 || c.some((v) => num(v, 0, 1000) === null) || !c.some((v) => (v as number) > 0))
      return 'A logger profile needs 24 hourly values';
    out.customLoad = c as number[];
  }
  if (o.financing !== undefined) {
    if (o.financing === null) out.financing = null;
    else if (typeof o.financing === 'object') {
      const f = o.financing as Record<string, unknown>;
      const downPct = num(f.downPct, 0, 1);
      const months = num(f.months, 1, 360);
      const annualRate = num(f.annualRate, 0, 1);
      if (downPct === null || months === null || annualRate === null) return 'Financing needs down % (0–1), months (1–360) and interest a year (0–1)';
      out.financing = { downPct, months: Math.round(months), annualRate };
    } else return 'financing must be an object or null';
  }
  return out;
}

export interface ProposalStoryInput {
  /** Panels by facing; absent: one group with the option's average orientation factor. */
  arrays?: HourlyArray[];
  kWp: number;
  dailyKwh: number;
  batteryKwh: number;
  monthlyUseKwh: number;
  monthlyBillPhp: number;
  pricePhp: number;
  /** Today's battery price to the client, for the replacement in year N (0 or absent: not counted). */
  batteryPricePhp?: number;
  startDate: string;
  assumptions: {
    /** The client's utility (2026-12-07); missing = Meralco. */
    utilityId?: string;
    utilityName?: string;
    ratePhpPerKwh: number;
    rateDate?: string;
    peakSunHours: number;
    derating: number;
    nightShare: number;
    batteryDoD?: number;
    chargeEfficiency?: number;
    daysPerMonth?: number;
    exportCreditPhpPerKwh?: number;
    exportCreditDate?: string;
  };
  settings: ProposalSettings;
  /**
   * The quote's own savings for this option (engine savings(), same as Sizing). When given, the page's
   * averages equal these and the seasonal model only shows how months vary around them.
   */
  quoteSavings?: { monthlySavingPhp: number; exportCreditMonthlyPhp?: number } | null;
}

/** One hour of the 24-hour chart, kWh, rounded to 0.01. */
export interface StoryHour {
  hour: number;
  load: number;
  /** Solar used directly. */
  direct: number;
  /** Solar charging the battery. */
  battIn: number;
  /** From the battery. */
  battOut: number;
  /** Exported (or unused under zero export). */
  export: number;
  grid: number;
  /** Battery charge at the end of the hour, %. */
  soc: number;
}

export interface StoryDay {
  hours: StoryHour[];
  caption: string;
  batteryEmptyAt: string | null;
  lastsNight: boolean;
  totals: { solar: number; load: number; selfUse: number; export: number; grid: number };
}

export interface ProposalStory {
  version: 1;
  settings: ProposalSettings;
  /** The client's utility, short name ("Meralco", "Davao Light"). Absent on links made before 2026-12-07 (Meralco). */
  utility?: string;
  ratePhpPerKwh: number;
  exportCreditPhpPerKwh: number;
  billTodayPhp: number;
  /** Energy part of the bill (kWh × rate), as on the quote; billTodayPhp adds the fixed charges when matched to the quote. */
  energyBillPhp?: number;
  monthlyUseKwh: number;
  pricePhp: number;
  startYear: number;
  /** §3.1: the first 10 years for the chart. */
  bills: { year: number; billPhp: number; paidBeforePhp: number }[];
  meralco10yrPhp: number;
  meralco25yrPhp: number;
  /** §3.2 (monthly averages over year 1). */
  savings: {
    fixedChargesPhp: number;
    maxSavingPhp: number;
    newBillBeforePhp: number;
    newBillAfterPhp: number;
    savingBeforePhp: number;
    savingAfterPhp: number;
    creditCarriedYearEndPhp: number;
    reachesFixedCharges: boolean;
    /** Lowest and highest month of the lasting stage; the averages above sit inside it. */
    lowMonthPhp?: number;
    highMonthPhp?: number;
    /** True when the averages are the quote's own figures (same as Sizing). */
    matchesQuote?: boolean;
  };
  year1SavingPhp: number;
  lifetimeSavingPhp: number;
  payback: Payback;
  financing: ProposalFinancing | null;
  paybackFinanced: Payback | null;
  lcoePhpPerKwh: number | null;
  timesCheaper: number | null;
  netSavingsPhp: number;
  days: Record<Season, StoryDay>;
  /** Every number the page rests on (§11). */
  assumptions: string[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Quote saving → the two stages: before approval only the self-use part counts, after it the full saving. */
export function quoteTarget(q: ProposalStoryInput['quoteSavings']): SavingsTarget | null {
  const save = Number(q?.monthlySavingPhp);
  if (!q || !Number.isFinite(save) || save <= 0) return null;
  const credit = Math.max(0, Number(q.exportCreditMonthlyPhp) || 0);
  return credit > 0 ? { beforePhp: Math.max(0, save - credit), afterPhp: save } : { beforePhp: save };
}

export function proposalStory(p: ProposalStoryInput): ProposalStory {
  const a = p.assumptions;
  const s = p.settings;
  const hourlyA = {
    peakSunHours: a.peakSunHours,
    derating: a.derating,
    nightShare: a.nightShare,
    batteryDoD: a.batteryDoD ?? 0.9,
    chargeEfficiency: a.chargeEfficiency ?? 0.95,
  };
  const days = a.daysPerMonth ?? 30;
  const ideal = p.kWp * a.peakSunHours * a.derating;
  const arrays: HourlyArray[] =
    p.arrays && p.arrays.length ? p.arrays : [{ kWp: p.kWp, orientationFactor: ideal > 0 ? Math.min(1, p.dailyKwh / ideal) : 1 }];
  const h = hourlyModel(
    { arrays, dailyLoadKwh: p.monthlyUseKwh / days, batteryKwh: p.batteryKwh, loadProfile: s.loadProfile, customLoad: s.customLoad, assumptions: hourlyA },
    days,
  );
  const exportCredit = s.exportCreditPhpPerKwh ?? a.exportCreditPhpPerKwh ?? 0;
  const money: MoneyAssumptions = {
    ratePhpPerKwh: a.ratePhpPerKwh,
    escalation: s.escalation,
    exportCreditPhpPerKwh: exportCredit,
    netMeteringWaitMonths: s.netMeteringWaitMonths,
    fixedChargesPhp: s.fixedChargesPhp,
    degradation: s.degradation,
    years: 25,
    netMetering: s.netMetering,
  };
  // The quote's bill is energy only (kWh × rate) and its saving can be all of it; Meralco's fixed charges sit
  // on top. When matching the quote, bill today = energy + fixed charges, so the quote's saving fits whole
  // and the new bill never drops below the fixed charges.
  const target = quoteTarget(p.quoteSavings);
  const billToday = p.monthlyBillPhp + (target ? Math.max(0, s.fixedChargesPhp) : 0);
  const replYear = Math.round(s.batteryReplacementYear);
  const m = moneyStory({
    billTodayPhp: billToday,
    months: h.months,
    systemPricePhp: p.pricePhp,
    financing: s.financing,
    assumptions: money,
    startDate: p.startDate,
    batteryReplacement: p.batteryKwh > 0 && replYear > 0 && (p.batteryPricePhp ?? 0) > 0 ? { year: replYear, costPhp: Math.round(p.batteryPricePhp!) } : null,
    omPhpPerYear: s.omPhpPerYear,
    savingsTarget: target,
  });

  const storyDays = Object.fromEntries(
    SEASONS.map((season) => {
      const d = h.days[season];
      return [
        season,
        {
          hours: d.hours.map((r) => ({
            hour: r.hour,
            load: r2(r.load),
            direct: r2(r.direct),
            battIn: r2(r.battIn),
            battOut: r2(r.battOut),
            export: r2(r.export),
            grid: r2(r.grid),
            soc: Math.round(r.soc * 100),
          })),
          caption: dayCaption(d, p.batteryKwh),
          batteryEmptyAt: d.batteryEmptyAt,
          lastsNight: d.lastsNight,
          totals: { solar: r2(d.totals.solar), load: r2(d.totals.load), selfUse: r2(d.totals.selfUse), export: r2(d.totals.export), grid: r2(d.totals.grid) },
        },
      ];
    }),
  ) as Record<Season, StoryDay>;

  const assumptions = [
    `Your use: ${Math.round(p.monthlyUseKwh).toLocaleString('en-PH')} kWh a month (bill ₱${Math.round(billToday).toLocaleString('en-PH')}${target ? `: energy ₱${Math.round(p.monthlyBillPhp).toLocaleString('en-PH')} + fixed charges` : ''}), ${Math.round(a.nightShare * 100)}% of it from 6 pm to 6 am, shaped like: ${LOAD_PROFILE_NAMES[s.loadProfile].toLowerCase()}`,
    `Sun: ${a.peakSunHours} peak sun hours a day on average (×1.05 in the dry season November–April, ×0.8 in the rainy season May–October), system losses ${Math.round((1 - a.derating) * 100)}%`,
    p.batteryKwh > 0
      ? `Battery: ${Math.round((hourlyA.batteryDoD) * 100)}% of its capacity is usable, ${Math.round(hourlyA.chargeEfficiency * 100)}% charging efficiency`
      : '',
    ...moneyAssumptionLines(m, { rateDate: a.rateDate, exportCreditDate: a.exportCreditDate, utility: utilityShort(a) }),
    s.financing
      ? `Financing example: ${Math.round(s.financing.downPct * 100)}% down, ${s.financing.months} months at ${r2(s.financing.annualRate * 100)}% a year. Subject to the lender's approval`
      : '',
  ].filter(Boolean);

  return {
    version: 1,
    settings: s,
    utility: utilityShort(a),
    ratePhpPerKwh: r2(a.ratePhpPerKwh),
    exportCreditPhpPerKwh: r2(exportCredit),
    billTodayPhp: Math.round(billToday),
    energyBillPhp: Math.round(p.monthlyBillPhp),
    monthlyUseKwh: Math.round(p.monthlyUseKwh),
    pricePhp: Math.round(p.pricePhp),
    startYear: m.startYear,
    bills: m.bills.slice(0, 10).map((b) => ({ year: b.year, billPhp: b.billPhp, paidBeforePhp: b.paidBeforePhp })),
    meralco10yrPhp: m.meralco10yrPhp,
    meralco25yrPhp: m.meralco25yrPhp,
    savings: {
      fixedChargesPhp: m.savings.fixedChargesPhp,
      maxSavingPhp: m.savings.maxSavingPhp,
      newBillBeforePhp: Math.round(m.savings.newBillBeforePhp),
      newBillAfterPhp: Math.round(m.savings.newBillAfterPhp),
      savingBeforePhp: Math.round(m.savings.savingBeforePhp),
      savingAfterPhp: Math.round(m.savings.savingAfterPhp),
      creditCarriedYearEndPhp: Math.round(m.savings.creditCarriedYearEndPhp),
      reachesFixedCharges: m.savings.reachesFixedCharges,
      lowMonthPhp: m.savings.rangePhp.lowPhp,
      highMonthPhp: m.savings.rangePhp.highPhp,
      matchesQuote: !!m.savings.matchedToQuote,
    },
    year1SavingPhp: m.year1SavingPhp,
    lifetimeSavingPhp: m.lifetimeSavingPhp,
    payback: m.payback,
    financing: m.financing,
    paybackFinanced: m.paybackFinanced,
    lcoePhpPerKwh: m.lcoePhpPerKwh,
    timesCheaper: m.timesCheaper,
    netSavingsPhp: m.netSavingsPhp,
    days: storyDays,
    assumptions,
  };
}
