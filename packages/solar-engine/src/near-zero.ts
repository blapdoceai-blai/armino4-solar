/**
 * "Near-zero bill" option (Billy, 2026-12-06). A 4th option above Good / Better / Best, sized so that
 * only Meralco's fixed monthly charges remain on the bill. Never "₱0": while connected to Meralco the
 * fixed metering and supply charges are always billed.
 *
 * How it is sized (best-tier equipment, see sizing.ts):
 * - Battery: the whole night plus the brownout reserve, like Best.
 * - Panels: added one step at a time (within the roof) until the energy charges are cancelled:
 *   - Zero export: every month, sized on a rainy-season day (sun hours × 0.8, doc 08 §4), so the
 *     battery still fills and the house buys nothing from the grid on an average day.
 *   - Net metering: over the year, with credits banked and rolled over (ERC), so the dry-season export
 *     credit covers the rainy months.
 * - If the roof (or the 100 kW net-metering cap) stops it first, the option is marked not reachable and
 *   the screens say "roof too small for near-zero" instead of showing a design.
 *
 * This is the engine's average-day model per season: several cloudy days in a row, or higher use than
 * the bills show, add to the bill.
 */
import { MONTH_SEASON, SEASON_PSH_FACTOR } from './hourly.js';
import { NET_METERING_CAP_KW } from './net-metering-pack.js';
import { savings } from './savings.js';
import type { Assumptions } from './types.js';


/**
 * Meralco fixed charges per residential customer per month, November 2026 rate schedule:
 * fixed metering charge ₱6.00 + fixed supply charge ₱17.00 = ₱23.00, plus 12 % VAT = ₱25.76.
 * Source: Meralco November 2026 rate breakdown (mypinoytools.com/electricity/meralco-rate-per-kwh, read 2026-12-06).
 * Editable per project; re-check monthly with the client's own bill.
 */
export const MERALCO_FIXED_CHARGES_PHP = 25.76;
export const MERALCO_FIXED_CHARGES_DATE = '2026-11';

/** Energy charges left in a month at or below this count as cancelled (rounding). */
const CANCELLED_PHP = 1;

export type NearZeroBasis = 'rainy-season-day' | 'year-with-banked-credits';

export interface NearZeroBill {
  /** The energy charges are cancelled: only the fixed charges remain. */
  reached: boolean;
  /** Why it isn't reached: the roof ran out, or net metering's 100 kW cap. */
  blockedBy: 'roof' | 'net-metering-cap' | null;
  basis: NearZeroBasis;
  /** Meralco fixed charges per month, ₱ (assumption). */
  fixedChargesPhp: number;
  fixedChargesDate: string;
  /** Estimated bill per month, January first: fixed charges + any energy charges not cancelled. */
  monthlyBillsPhp: number[];
  /** The highest monthly bill of the year. */
  highestBillPhp: number;
  /** Average monthly bill. */
  averageBillPhp: number;
  /** The bill before solar, ₱/month (usage × rate + fixed charges). */
  billBeforePhp: number;
}

export function fixedChargesOf(a: Pick<Assumptions, 'fixedChargesPhpPerMonth'>): number {
  return Math.max(0, a.fixedChargesPhpPerMonth ?? MERALCO_FIXED_CHARGES_PHP);
}

/**
 * The monthly bill with this system, per season, on the engine's average-day model. Under net metering
 * the export credit is banked and rolled over (two passes of the year so December's bank reaches January).
 */
export function nearZeroBill(p: {
  productionKwhPerDay: number;
  dayLoadKwh: number;
  nightLoadKwh: number;
  batteryKwh: number;
  assumptions: Assumptions;
  kWp?: number;
}): NearZeroBill {
  const a = p.assumptions;
  const net = a.exportMode === 'net-metering';
  const fixed = fixedChargesOf(a);
  const usage = p.dayLoadKwh + p.nightLoadKwh;
  const month = (factor: number) => {
    // Uncapped credit: the bank carries what this month doesn't use.
    const s = savings({
      productionKwhPerDay: p.productionKwhPerDay * factor,
      dayLoadKwh: p.dayLoadKwh,
      nightLoadKwh: p.nightLoadKwh,
      batteryKwh: p.batteryKwh,
      installedCostPhp: 0,
      assumptions: { ...a, exportMode: 'zero' },
    });
    const importsPhp = Math.max(0, usage - s.selfConsumedKwhPerDay) * a.ratePhpPerKwh * a.daysPerMonth;
    const creditPhp = net ? s.wastedKwhPerDay * Math.max(0, a.exportCreditPhpPerKwh) * a.daysPerMonth : 0;
    return { importsPhp, creditPhp };
  };
  const months = MONTH_SEASON.map((season) => month(SEASON_PSH_FACTOR[season]));
  let bank = 0;
  let energy: number[] = [];
  for (let pass = 0; pass < 2; pass++) {
    energy = months.map((m) => {
      const avail = bank + m.creditPhp;
      const used = Math.min(avail, m.importsPhp);
      bank = avail - used;
      return m.importsPhp - used;
    });
  }
  const capped = net && (p.kWp ?? 0) > NET_METERING_CAP_KW;
  const cancelled = energy.every((x) => x <= CANCELLED_PHP);
  const bills = energy.map((x) => fixed + (x <= CANCELLED_PHP ? 0 : x));
  return {
    reached: cancelled && !capped,
    blockedBy: capped ? 'net-metering-cap' : cancelled ? null : 'roof',
    basis: net ? 'year-with-banked-credits' : 'rainy-season-day',
    fixedChargesPhp: fixed,
    fixedChargesDate: a.fixedChargesDate ?? MERALCO_FIXED_CHARGES_DATE,
    monthlyBillsPhp: bills,
    highestBillPhp: Math.max(...bills),
    averageBillPhp: bills.reduce((s, x) => s + x, 0) / bills.length,
    billBeforePhp: usage * a.ratePhpPerKwh * a.daysPerMonth + fixed,
  };
}
