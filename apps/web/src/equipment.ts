import {
  batteryAlternatives,
  catalog,
  recommendBattery,
  recommendPanel,
  withCompatibility,
  type BatterySpec,
  type PanelSpec,
} from '@armino4/solar-engine';
import { BATTERIES, INVERTERS, PANELS, type ProjectState } from './state';

type Compat = { inverterId: string; batteryId: string }[];

export const priceOf = (id: string): number | null => catalog.PRICES.find((x) => x.itemId === id)?.unitPricePhp ?? null;

export interface Equipment {
  panel: PanelSpec;
  battery: BatterySpec;
  recPanel: PanelSpec;
  recBattery: BatterySpec;
  panelAuto: boolean;
  batteryAuto: boolean;
  /** Batteries that fit the inverter better than the chosen one, best first (shown on a red compatibility check). */
  batteryAlternatives: ReturnType<typeof batteryAlternatives>;
}

/** The panel and battery a design uses: the installer's choice, or the app's recommendation. */
export function equipment(p: Pick<ProjectState, 'panelId' | 'batteryId' | 'supplyPhase'>, compat: Compat = []): Equipment {
  const recPanel = recommendPanel(PANELS, catalog.PRICES) ?? PANELS[0]!;
  const inv = withCompatibility(INVERTERS, compat);
  const recBattery = recommendBattery(BATTERIES, inv, p.supplyPhase, catalog.PRICES) ?? BATTERIES[0]!;
  const panel = PANELS.find((x) => x.id === p.panelId);
  const battery = BATTERIES.find((x) => x.id === p.batteryId);
  const used = battery ?? recBattery;
  return {
    panel: panel ?? recPanel,
    battery: used,
    batteryAlternatives: batteryAlternatives(used, BATTERIES, inv, p.supplyPhase, catalog.PRICES),
    recPanel,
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
