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
  tierEquipment,
  type OptionLabel,
  type TierPick,
  withCompatibility,
  type BatterySpec,
  type PanelSpec,
} from '@armino4/solar-engine';
import { BATTERIES, INVERTERS, jobRegion, OFFERS, PANELS, PRICES, useJobRegion, useSampleCatalog, type ProjectState } from './state';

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
  /**
   * Each option's own equipment (Billy 2026-12-02): Good = cheapest compatible, Better = 2nd pick,
   * Best = top pick; installer picks win. With its runner-ups (the next two after the option's own).
   */
  tiers: Record<OptionLabel, TierPick & { panelRunnerUps: PanelCandidate[]; batteryRunnerUps: BatterySpec[] }>;
}

/** The panel and battery a design uses: the installer's choice, or the app's recommendation. */
export function equipment(
  p: Pick<ProjectState, 'panelId' | 'batteryId' | 'supplyPhase' | 'monthlyKwh' | 'assumptions' | 'surfaces' | 'inverterId' | 'optionPicks' | 'region' | 'companyRegion' | 'sample'>,
  compat: Compat = [],
): Equipment {
  useSampleCatalog(!!p.sample);
  // Prices from the suppliers serving this job's region (supplier regions, 2026-12-04).
  useJobRegion(jobRegion(p));
  const inv = withCompatibility(INVERTERS, compat);
  const recBattery = recommendBattery(BATTERIES, inv, p.supplyPhase, PRICES) ?? BATTERIES[0]!;
  const panel = PANELS.find((x) => x.id === p.panelId);
  const battery = BATTERIES.find((x) => x.id === p.batteryId);
  const used = battery ?? recBattery;
  const job = {
    planWithoutSurfaces: true,
    monthlyKwh: p.monthlyKwh,
    supplyPhase: p.supplyPhase,
    assumptions: p.assumptions,
    surfaces: p.surfaces,
    inverters: INVERTERS,
    inverterId: p.inverterId,
    prices: OFFERS,
    avoidBrands: catalog.AVOID_BRANDS,
    compatibility: compat,
  };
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
  const batteryRanked = rankBatteries(BATTERIES, inv, p.supplyPhase, PRICES);
  const batteryRunnerUps = runnerUps(
    batteryRanked.filter((b) => b === used || (batteryFit(b, inv, p.supplyPhase) !== 'fail' && priceOf(b.id) != null)),
    used,
    (b) => b.brand,
  );
  const byId = <T extends { id: string }>(xs: T[], id?: string) => (id ? xs.find((x) => x.id === id) : undefined);
  const picks = p.optionPicks ?? {};
  const t = tierEquipment(
    job,
    { panels: PANELS, batteries: BATTERIES },
    {
      panel,
      battery,
      ...(rec ? { panelRecommendation: rec } : {}),
      perOption: Object.fromEntries(
        Object.entries(picks).map(([label, x]) => [
          label,
          { panel: byId(PANELS, x?.panelId), battery: byId(BATTERIES, x?.batteryId), inverterId: byId(INVERTERS, x?.inverterId)?.id },
        ]),
      ),
    },
    phWarrantyOf,
  );
  // Runner-ups per option: the next two after the option's own model, same filters as above.
  const tierRunnerUps = (x: TierPick) => ({
    panelRunnerUps: runnerUps(
      ranked.filter((c) => c.panel === x.panel || (!c.largeFormat && c.eligibility < 2 && c.unitPricePhp != null && c.panels > 0)),
      ranked.find((c) => c.panel === x.panel),
      (c) => c.panel.brand,
    ),
    batteryRunnerUps: runnerUps(
      batteryRanked.filter((b) => b === x.battery || (batteryFit(b, inv, p.supplyPhase) !== 'fail' && priceOf(b.id) != null)),
      x.battery,
      (b) => b.brand,
    ),
  });
  const tiers = {
    Good: { ...t.Good, ...tierRunnerUps(t.Good) },
    Better: { ...t.Better, ...tierRunnerUps(t.Better) },
    Best: { ...t.Best, ...tierRunnerUps(t.Best) },
    'Near-zero': { ...t['Near-zero'], ...tierRunnerUps(t['Near-zero']) },
  };
  return {
    tiers,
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
