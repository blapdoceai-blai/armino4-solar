import type { Assumptions } from './types.js';

export interface Savings {
  /** kWh/day used directly from the panels during the day. */
  directKwhPerDay: number;
  /** kWh/day shifted to the night through the battery. */
  shiftedKwhPerDay: number;
  selfConsumedKwhPerDay: number;
  /** Surplus that cannot be stored or used (zero export). */
  wastedKwhPerDay: number;
  monthlySavingPhp: number;
  billCoverage: number;
  paybackYears: number;
}

/**
 * Doc 02 §9 (zero export): saving = self-consumed × rate.
 * Self-consumed = min(production, daytime load) + battery shift, where
 * battery shift = min(surplus × eff, battery kWh × DoD, night need).
 */
export function savings(p: {
  productionKwhPerDay: number;
  dayLoadKwh: number;
  nightLoadKwh: number;
  batteryKwh: number;
  installedCostPhp: number;
  assumptions: Assumptions;
}): Savings {
  const a = p.assumptions;
  const direct = Math.min(p.productionKwhPerDay, p.dayLoadKwh);
  const surplus = Math.max(0, p.productionKwhPerDay - p.dayLoadKwh);
  const shifted = Math.min(surplus * a.chargeEfficiency, p.batteryKwh * a.batteryDoD, p.nightLoadKwh);
  const self = direct + shifted;
  const monthlySavingPhp = self * a.ratePhpPerKwh * a.daysPerMonth;
  const usage = p.dayLoadKwh + p.nightLoadKwh;
  return {
    directKwhPerDay: direct,
    shiftedKwhPerDay: shifted,
    selfConsumedKwhPerDay: self,
    wastedKwhPerDay: Math.max(0, surplus - shifted / a.chargeEfficiency),
    monthlySavingPhp,
    billCoverage: usage > 0 ? self / usage : 0,
    paybackYears: monthlySavingPhp > 0 ? p.installedCostPhp / (monthlySavingPhp * 12) : Infinity,
  };
}
