import type { Assumptions, Direction, SurfaceType } from './types.js';

/** Doc 02 §1 defaults (Metro Manila). Rate dated Nov 2026 — re-check monthly. */
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  ratePhpPerKwh: 15.55,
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
