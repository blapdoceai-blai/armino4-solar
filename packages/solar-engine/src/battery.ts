import { specificYield } from './assumptions.js';
import type { Assumptions } from './types.js';

/** Doc 02 §6: battery kWh = night target ÷ (DoD × efficiency). */
export function batteryKwhForTarget(targetKwh: number, a: Assumptions): number {
  return targetKwh / (a.batteryDoD * a.chargeEfficiency);
}

/** Doc 02 §6: a battery bigger than surplus × efficiency won't fill. Returns max useful nameplate kWh. */
export function batteryCapBySurplus(surplusKwh: number, a: Assumptions): number {
  return (surplusKwh * a.chargeEfficiency) / a.batteryDoD;
}

export interface NightCoverage {
  usableKwh: number;
  nightShareCovered: number;
  hoursCovered: number;
  /** "HH:MM" 24-h clock, or null if it lasts the whole 12-h night. */
  runsOutAt: string | null;
  lastsNight: boolean;
}

function clock(startHour: number, hours: number): string {
  const totalMin = Math.round((startHour + hours) * 60) % (24 * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Doc 02 §6: usable tonight = capacity × (SOC at 6 pm − cut-off);
 * hours = usable ÷ (night need ÷ 12); runs out at 6 pm + hours.
 */
export function nightCoverage(p: {
  capacityKwh: number;
  socAt6pm: number;
  nightLoadKwh: number;
  assumptions: Assumptions;
}): NightCoverage {
  const cutoff = 1 - p.assumptions.batteryDoD;
  const usableKwh = Math.max(0, p.capacityKwh * (p.socAt6pm - cutoff));
  const perHour = p.nightLoadKwh / 12;
  const hoursCovered = perHour > 0 ? usableKwh / perHour : Infinity;
  const lastsNight = hoursCovered >= 12;
  return {
    usableKwh,
    nightShareCovered: Math.min(1, usableKwh / p.nightLoadKwh),
    hoursCovered,
    runsOutAt: lastsNight ? null : clock(18, hoursCovered),
    lastsNight,
  };
}

export type Verdict = 'worth it' | 'borderline' | 'not worth it';

export interface SecondBatteryResult {
  extraShiftedKwhPerDay: number;
  monthlySavingPhp: number;
  paybackYears: number;
  verdict: Verdict;
  /** On most days the batteries before this one fill (surplus × eff > (n − 1) × cap × DoD). */
  firstFills: boolean;
  /** The batteries before this one still run out before morning (night need > (n − 1) × cap × DoD). */
  firstRunsOut: boolean;
}

/**
 * Doc 02 §6, exactly as written:
 * extra = min(surplus × eff, 2 × cap × DoD) − min(surplus × eff, cap × DoD)
 * payback = price ÷ (extra × rate × 30 × 12). Under net metering the rate becomes rate − credit ÷ eff. ≤ 2.5 yr worth it; 2.5–4 borderline; > 4 not.
 *
 * Note: the doc formula does not cap the shifted energy at the night need. Set
 * `capAtNightNeed` to also limit it (more conservative); default false to match doc 04.
 */
export function secondBattery(p: {
  surplusKwh: number;
  unitKwh: number;
  unitPricePhp: number;
  nightNeedKwh: number;
  assumptions: Assumptions;
  capAtNightNeed?: boolean;
}): SecondBatteryResult {
  return nthBattery({ ...p, count: 2 });
}

/**
 * The same doc 02 §6 rule for the last of `count` batteries (count 2 = the 2nd battery):
 * extra = min(surplus × eff, n × cap × DoD) − min(surplus × eff, (n − 1) × cap × DoD).
 * Best keeps its extra battery for the full night and brownouts even when this says "not worth it"
 * (Billy, Dec 5, 2026), and shows this payback next to it.
 */
export function nthBattery(p: {
  surplusKwh: number;
  unitKwh: number;
  unitPricePhp: number;
  nightNeedKwh: number;
  count: number;
  assumptions: Assumptions;
  capAtNightNeed?: boolean;
}): SecondBatteryResult {
  const a = p.assumptions;
  const n = Math.max(1, Math.round(p.count));
  const into = p.surplusKwh * a.chargeEfficiency;
  const one = p.unitKwh * a.batteryDoD;
  const before = (n - 1) * one;
  const cap = p.capAtNightNeed ? p.nightNeedKwh : Infinity;
  const extra = Math.max(0, Math.min(into, n * one, cap) - Math.min(into, before, cap));
  // Net metering (2026-12-01): each kWh the extra battery shifts would otherwise have been exported and
  // credited, so it is worth only the rate minus the credit lost on the extra/eff kWh that charged it.
  const perKwh =
    a.exportMode === 'net-metering' ? Math.max(0, a.ratePhpPerKwh - Math.max(0, a.exportCreditPhpPerKwh) / a.chargeEfficiency) : a.ratePhpPerKwh;
  const monthlySavingPhp = extra * perKwh * a.daysPerMonth;
  const paybackYears = monthlySavingPhp > 0 ? p.unitPricePhp / (monthlySavingPhp * 12) : Infinity;
  const verdict: Verdict = paybackYears <= 2.5 ? 'worth it' : paybackYears <= 4 ? 'borderline' : 'not worth it';
  return {
    extraShiftedKwhPerDay: extra,
    monthlySavingPhp,
    paybackYears,
    verdict,
    firstFills: into > before,
    firstRunsOut: p.nightNeedKwh > before,
  };
}

export interface BatteryFill {
  /** Hours of sun to take the battery from its cutoff to 100%; null if it does not charge at all. */
  hours: number | null;
  /** Fills within the day's sun hours. */
  fills: boolean;
  /** Share of the battery filled by the end of the sun hours (1 = full). */
  reached: number;
  /** Charging power at midday after the house's daytime load, kW. */
  chargeKw: number;
}

/**
 * How long the panels take to fill the battery from its cutoff (1 − DoD) to 100%, in sunny,
 * cloudy or rainy weather (weather = output vs. a full-sun day). Midday PV power is
 * kWp × derating × weather; the house's daytime load (spread over 12 h) comes off first;
 * the inverter's power caps the charge. The sun window is the peak sun hours.
 *
 * The day's energy also caps it: the battery can take no more than the day's production
 * minus the whole daytime load (the same surplus the option card uses for "won't fill on an
 * average day"), so the table and the card always agree.
 */
export function batteryFill(p: {
  kWp: number;
  batteryKwh: number;
  dayKwh: number;
  inverterKw: number;
  weather: number;
  assumptions: Assumptions;
  /** Production on a full-sun day, kWh (with orientation). Default kWp × sun hours × derating. */
  dailyKwh?: number;
}): BatteryFill {
  const a = p.assumptions;
  const needKwh = (p.batteryKwh * a.batteryDoD) / a.chargeEfficiency;
  const chargeKw = Math.min(p.kWp * a.derating * p.weather - p.dayKwh / 12, p.inverterKw);
  const surplusKwh = (p.dailyKwh ?? p.kWp * specificYield(a)) * p.weather - p.dayKwh;
  if (chargeKw <= 0 || needKwh <= 0 || surplusKwh <= 0) return { hours: null, fills: false, reached: 0, chargeKw: Math.max(0, chargeKw) };
  const hours = needKwh / chargeKw;
  const reached = Math.min(1, (chargeKw * a.peakSunHours) / needKwh, surplusKwh / needKwh);
  return { hours, fills: hours <= a.peakSunHours + 1e-9 && surplusKwh >= needKwh - 1e-9, reached, chargeKw };
}
