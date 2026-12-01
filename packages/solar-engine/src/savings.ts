import type { Assumptions } from './types.js';

export interface Savings {
  /** kWh/day used directly from the panels during the day. */
  directKwhPerDay: number;
  /** kWh/day shifted to the night through the battery. */
  shiftedKwhPerDay: number;
  selfConsumedKwhPerDay: number;
  /** Surplus that is neither used, stored nor credited (all of it under zero export). */
  wastedKwhPerDay: number;
  /** Surplus sent to the grid under net metering (0 under zero export). */
  exportedKwhPerDay: number;
  /** Net-metering credit per month, ₱ (0 under zero export). Already included in monthlySavingPhp. */
  exportCreditMonthlyPhp: number;
  /** The credit was cut to what is left of the bill: more export earns nothing more (credits only offset the bill). */
  exportCreditCapped: boolean;
  /** Bill saving from energy used on site (direct + battery), ₱/month. */
  selfUseSavingPhp: number;
  monthlySavingPhp: number;
  /** Share of the energy bill saved (saving ÷ usage × rate). Equals self-consumed ÷ usage under zero export. */
  billCoverage: number;
  paybackYears: number;
  exportMode: Assumptions['exportMode'];
}

export const isNetMetering = (a: Pick<Assumptions, 'exportMode'>) => a.exportMode === 'net-metering';

/**
 * Doc 02 §9 (zero export): saving = self-consumed × rate.
 * Self-consumed = min(production, daytime load) + battery shift, where
 * battery shift = min(surplus × eff, battery kWh × DoD, night need).
 *
 * Net metering (2026-12-01): the surplus the battery doesn't take is exported and credited at
 * exportCreditPhpPerKwh (the DU's blended generation cost, not the retail rate). Credits only offset
 * the bill (ERC: banked and rolled over, no cash payout), so the credit is capped at what is left of
 * the energy bill after self-use (imports × rate).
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
  const net = isNetMetering(a);
  const direct = Math.min(p.productionKwhPerDay, p.dayLoadKwh);
  const surplus = Math.max(0, p.productionKwhPerDay - p.dayLoadKwh);
  const shifted = Math.min(surplus * a.chargeEfficiency, p.batteryKwh * a.batteryDoD, p.nightLoadKwh);
  const self = direct + shifted;
  const leftOver = Math.max(0, surplus - shifted / a.chargeEfficiency);
  const usage = p.dayLoadKwh + p.nightLoadKwh;
  const selfUseSavingPhp = self * a.ratePhpPerKwh * a.daysPerMonth;

  const exported = net ? leftOver : 0;
  const importsPhp = Math.max(0, usage - self) * a.ratePhpPerKwh * a.daysPerMonth;
  const rawCredit = exported * Math.max(0, a.exportCreditPhpPerKwh) * a.daysPerMonth;
  const exportCreditMonthlyPhp = Math.min(rawCredit, importsPhp);
  const capped = net && rawCredit > importsPhp + 1e-9;
  const credited = rawCredit > 0 ? exported * (exportCreditMonthlyPhp / rawCredit) : 0;

  const monthlySavingPhp = selfUseSavingPhp + exportCreditMonthlyPhp;
  const billPhp = usage * a.ratePhpPerKwh * a.daysPerMonth;
  return {
    directKwhPerDay: direct,
    shiftedKwhPerDay: shifted,
    selfConsumedKwhPerDay: self,
    wastedKwhPerDay: net ? Math.max(0, exported - credited) : leftOver,
    exportedKwhPerDay: exported,
    exportCreditMonthlyPhp,
    exportCreditCapped: capped,
    selfUseSavingPhp,
    monthlySavingPhp,
    billCoverage: billPhp > 0 ? monthlySavingPhp / billPhp : 0,
    paybackYears: monthlySavingPhp > 0 ? p.installedCostPhp / (monthlySavingPhp * 12) : Infinity,
    exportMode: net ? 'net-metering' : 'zero',
  };
}
