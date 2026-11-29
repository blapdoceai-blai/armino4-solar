import { specificYield } from './assumptions.js';
import type { ArrayOnSurface, Assumptions, PanelSpec, Surface } from './types.js';

export interface Production {
  panels: number;
  kWp: number;
  dailyKwh: number;
  monthlyKwh: number;
  bySurface: { surfaceId: string; panels: number; dailyKwh: number }[];
}

/** Doc 02 §3: minimum kWp = daily kWh ÷ (sun hours × derating). */
export function minimumKwp(dailyKwh: number, a: Assumptions): number {
  return dailyKwh / specificYield(a);
}

export function panelsForKwp(kwp: number, panel: PanelSpec): number {
  return Math.ceil((kwp * 1000) / panel.watts - 1e-9);
}

/** Doc 02 §3: daily production = Σ(panels × W ÷ 1000 × 3.6 × orientation factor). */
export function production(
  arrays: ArrayOnSurface[],
  surfaces: Surface[],
  panel: PanelSpec,
  a: Assumptions,
): Production {
  const y = specificYield(a);
  const bySurface = arrays.map((arr) => {
    const s = surfaces.find((x) => x.id === arr.surfaceId);
    if (!s) throw new Error(`Unknown surface ${arr.surfaceId}`);
    return {
      surfaceId: arr.surfaceId,
      panels: arr.panels,
      dailyKwh: ((arr.panels * panel.watts) / 1000) * y * s.orientationFactor,
    };
  });
  const panels = bySurface.reduce((s, x) => s + x.panels, 0);
  const dailyKwh = bySurface.reduce((s, x) => s + x.dailyKwh, 0);
  return {
    panels,
    kWp: (panels * panel.watts) / 1000,
    dailyKwh,
    monthlyKwh: dailyKwh * a.daysPerMonth,
    bySurface,
  };
}

/** Offset % = monthly production ÷ monthly usage. */
export function offset(prodMonthlyKwh: number, usageMonthlyKwh: number): number {
  return prodMonthlyKwh / usageMonthlyKwh;
}

/** Daily solar surplus available for the battery = production − daytime load (never negative). */
export function surplus(prodDailyKwh: number, dayLoadKwh: number): number {
  return Math.max(0, prodDailyKwh - dayLoadKwh);
}
