import { BACKUP_LOAD_PRESETS, DEFAULT_BACKUP_EFFICIENCY } from './backup.js';
import { DEFAULT_LOAD_ALLOWANCE } from './load-list.js';
import type { Assumptions, Direction, SurfaceType } from './types.js';

/**
 * Doc 02 §1 defaults (Metro Manila). Rate ₱16.82/kWh is from a real residential Meralco bill,
 * billing period 22 Oct – 21 Nov 2026 (changed from doc 02's ₱15.55 on 2026-11-29). Re-check monthly.
 */
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  ratePhpPerKwh: 16.82,
  rateDate: '2026-11',
  daysPerMonth: 30,
  peakSunHours: 4.5,
  derating: 0.8,
  nightShare: 0.4,
  batteryDoD: 0.9,
  chargeEfficiency: 0.95,
  coldVocFactor: 1.02,
  hotCellTempC: 70,
  mpptMinMargin: 0.1,
  targetOffsetGood: 0.8,
  targetOffsetBetter: 1.0,
  targetOffsetBest: 1.0,
  brownoutReserveKwh: 3,
  mountingSparesPct: 0.1,
  // 30 Nov 2026: typical PH values, not measured on site; editable per project.
  cloudyFactor: 0.5,
  rainyFactor: 0.2,
  // 30 Nov 2026: essential-loads panel (lights, ref, wifi, fans, one 1 HP aircon). A typical figure, not
  // measured; enter the client's real loads.
  backupLoadKw: 3,
  // 1 Dec 2026: brownout loads list (typical PH watts, editable); the ticked ones replace backupLoadKw.
  backupLoads: BACKUP_LOAD_PRESETS,
  backupEfficiency: DEFAULT_BACKUP_EFFICIENCY,
  // 1 Dec 2026: zero export stays the default (doc 02 §9, doc 04). Net metering (RA 9513, ERC net-metering rules)
  // credits each exported kWh at the DU's blended generation cost, not the retail rate. Proxy: Meralco's
  // generation charge for November 2026, ₱10.6349/kWh (Meralco GC table 11-2026). Re-check monthly.
  exportMode: 'zero',
  exportCreditPhpPerKwh: 10.63,
  exportCreditDate: '2026-11',
  // 6 Dec 2026: Meralco Nov 2026 fixed metering ₱6.00 + fixed supply ₱17.00 per customer per month, + 12% VAT.
  // What stays on a Near-zero bill. Re-check monthly against the client's bill.
  fixedChargesPhpPerMonth: 25.76,
  fixedChargesDate: '2026-11',
  // 2 Dec 2026: usage from bills by default; 'appliances' builds it from the load list (new houses).
  usageSource: 'bill',
  loadAllowance: DEFAULT_LOAD_ALLOWANCE,
};

export function withAssumptions(overrides: Partial<Assumptions> = {}): Assumptions {
  return { ...DEFAULT_ASSUMPTIONS, ...overrides };
}

/** Effective kWh per kWp per day = sun hours × derating (default 3.6). */
export function specificYield(a: Assumptions): number {
  return a.peakSunHours * a.derating;
}

/** Default orientation factor per doc 02 §1. Roofs and carports = 1.0; W/E walls 0.5; N wall 0.3. */
export function defaultOrientationFactor(type: SurfaceType, direction: Direction): number {
  if (type !== 'wall') return 1;
  if (direction === 'N' || direction === 'NE' || direction === 'NW') return 0.3;
  return 0.5;
}
