import {
  batteryAlternatives,
  batteryFit,
  rankBatteries,
  runnerUps,
  catalog,
  phWarrantyOf,
  recommendBattery,
  recommendPanel,
  recommendPanelForJob,
  type PanelCandidate,
  withCompatibility,
  type BatterySpec,
  type PanelSpec,
} from '@armino4/solar-engine';
import { BATTERIES, INVERTERS, OFFERS, PANELS, PRICES, type ProjectState } from './state';

type Compat = { inverterId: string; batteryId: string }[];

export const priceOf = (id: string): number | null => PRICES.find((x) => x.itemId === id)?.unitPricePhp ?? null;

export interface Equipment {
  panel: PanelSpec;
  battery: BatterySpec;
  recPanel: PanelSpec;
  /** Why the app recommends recPanel (shown on the Recommended line). */
  panelReason: string;
  /** Every panel ranked for this job, best first. */
  panelRanking: PanelCandidate[];
  recBattery: BatterySpec;
  panelAuto: boolean;
  batteryAuto: boolean;
  /** Batteries that fit the inverter better than the chosen one, best first (shown on a red compatibility check). */
  batteryAlternatives: ReturnType<typeof batteryAlternatives>;
  /** 2nd and 3rd best panel and battery after the one in use, other brands first (Billy 2026-12-01). */
  panelRunnerUps: PanelCandidate[];
  batteryRunnerUps: BatterySpec[];
}

/** The panel and battery a design uses: the installer's choice, or the app's recommendation. */
export function equipment(
  p: Pick<ProjectState, 'panelId' | 'batteryId' | 'supplyPhase' | 'monthlyKwh' | 'assumptions' | 'surfaces' | 'inverterId'>,
  compat: Compat = [],
): Equipment {
  const inv = withCompatibility(INVERTERS, compat);
  const recBattery = recommendBattery(BATTERIES, inv, p.supplyPhase, PRICES) ?? BATTERIES[0]!;
  const panel = PANELS.find((x) => x.id === p.panelId);
  const battery = BATTERIES.find((x) => x.id === p.batteryId);
  const used = battery ?? recBattery;
  const rec = recommendPanelForJob(
    {
      planWithoutSurfaces: true,
      monthlyKwh: p.monthlyKwh,
      supplyPhase: p.supplyPhase,
      assumptions: p.assumptions,
      surfaces: p.surfaces,
      battery: used,
      inverters: INVERTERS,
      inverterId: p.inverterId,
      prices: OFFERS,
      avoidBrands: catalog.AVOID_BRANDS,
      compatibility: compat,
    },
    PANELS,
    phWarrantyOf,
  );
  const recPanel = rec?.panel ?? recommendPanel(PANELS, OFFERS) ?? PANELS[0]!;
  const usedPanel = panel ?? recPanel;
  const ranked = rec?.ranked ?? [];
  // Runner-ups are only models the app could recommend: standard size, an eligible brand, a price;
  // batteries that some inverter here names (no red compatibility check).
  const panelRunnerUps = runnerUps(
    ranked.filter((x) => x.panel === usedPanel || (!x.largeFormat && x.eligibility < 2 && x.unitPricePhp != null && x.panels > 0)),
    ranked.find((x) => x.panel === usedPanel),
    (x) => x.panel.brand,
  );
  const batteryRunnerUps = runnerUps(
    rankBatteries(BATTERIES, inv, p.supplyPhase, PRICES).filter((b) => b === used || (batteryFit(b, inv, p.supplyPhase) !== 'fail' && priceOf(b.id) != null)),
    used,
    (b) => b.brand,
  );
  return {
    panelRunnerUps,
    batteryRunnerUps,
    panel: panel ?? recPanel,
    battery: used,
    batteryAlternatives: batteryAlternatives(used, BATTERIES, inv, p.supplyPhase, PRICES),
    recPanel,
    panelReason: rec?.reason ?? '',
    panelRanking: rec?.ranked ?? [],
    recBattery,
    panelAuto: !panel,
    batteryAuto: !battery,
  };
}

/**
 * Main equipment in this option with no price: the quote would show it at ₱0, so it needs a price
 * first (typed on the BOM screen, or added to the catalog).
 */
export function unpricedMainItems(lines: { itemId: string; description: string; qty: number; unitPricePhp: number | null }[], ids: string[]): string[] {
  return lines.filter((l) => ids.includes(l.itemId) && l.qty > 0 && l.unitPricePhp == null).map((l) => l.description);
}
