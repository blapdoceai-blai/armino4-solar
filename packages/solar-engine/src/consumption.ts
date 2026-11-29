import type { Assumptions, Bill } from './types.js';

export interface Consumption {
  monthlyKwh: number;
  dailyKwh: number;
  nightKwh: number;
  dayKwh: number;
  monthlyPhp: number;
}

/** Doc 02 §2: monthly kWh = bill ₱ ÷ rate; daily = monthly ÷ 30; night = daily × night share. */
export function consumptionFromMonthlyKwh(monthlyKwh: number, a: Assumptions): Consumption {
  const dailyKwh = monthlyKwh / a.daysPerMonth;
  const nightKwh = dailyKwh * a.nightShare;
  return {
    monthlyKwh,
    dailyKwh,
    nightKwh,
    dayKwh: dailyKwh - nightKwh,
    monthlyPhp: monthlyKwh * a.ratePhpPerKwh,
  };
}

export function consumptionFromBillPhp(billPhp: number, a: Assumptions): Consumption {
  if (!(a.ratePhpPerKwh > 0)) throw new Error('Rate must be > 0');
  return consumptionFromMonthlyKwh(billPhp / a.ratePhpPerKwh, a);
}

/**
 * Average of up to the 12 most recent bills (doc 07 screen 2).
 * Uses each bill's kWh when known, otherwise ₱ ÷ rate.
 */
export function consumptionFromBills(bills: Bill[], a: Assumptions): Consumption {
  const recent = bills.slice(-12);
  if (recent.length === 0) throw new Error('At least one bill is required');
  const kwhs = recent.map((b) => {
    if (b.kwh != null) return b.kwh;
    if (b.amountPhp != null) return b.amountPhp / a.ratePhpPerKwh;
    throw new Error(`Bill ${b.period} has neither kWh nor amount`);
  });
  const avg = kwhs.reduce((s, x) => s + x, 0) / kwhs.length;
  return consumptionFromMonthlyKwh(avg, a);
}
