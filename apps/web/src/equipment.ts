import {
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
}

/** The panel and battery a design uses: the installer's choice, or the app's recommendation. */
export function equipment(p: Pick<ProjectState, 'panelId' | 'batteryId' | 'supplyPhase'>, compat: Compat = []): Equipment {
  const recPanel = recommendPanel(PANELS, catalog.PRICES) ?? PANELS[0]!;
  const recBattery = recommendBattery(BATTERIES, withCompatibility(INVERTERS, compat), p.supplyPhase, catalog.PRICES) ?? BATTERIES[0]!;
  const panel = PANELS.find((x) => x.id === p.panelId);
  const battery = BATTERIES.find((x) => x.id === p.batteryId);
  return {
    panel: panel ?? recPanel,
    battery: battery ?? recBattery,
    recPanel,
    recBattery,
    panelAuto: !panel,
    batteryAuto: !battery,
  };
}
