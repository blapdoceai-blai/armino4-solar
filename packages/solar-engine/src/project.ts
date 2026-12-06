/**
 * One call from project inputs to everything the screens and the database need:
 * Good / Better / Best options, each with its safety checks, purchasing list and savings.
 * The web app runs it for the live preview; the save-design server function runs the
 * same code so stored checks cannot be edited from the browser.
 */
import { nthBattery, type Verdict } from './battery.js';
import { buildBom } from './bom-builder.js';
import { batteryVoltageFits } from './checks.js';
import { pickPrices, PRICE_GROUPS, totalBom, type Bom, type BomLine, type PriceEntry } from './bom.js';
import { consumptionFromMonthlyKwh, type Consumption } from './consumption.js';
import { rowsFromArrays } from './mounting.js';
import { savings, type Savings } from './savings.js';
import { OPTION_LABELS, runnerUps, sizeOptions, type DesignOption, type InverterRule, type OptionEquipment, type OptionLabel } from './sizing.js';
import type { Assumptions, BatterySpec, InverterSpec, PanelSpec, Surface, SupplyPhase } from './types.js';
import { panelLabel } from './production.js';

export const ENGINE_VERSION = '0.2.0';

export interface ProjectSurface extends Surface {
  /** Panels per mounting row (Phase 1 lite layout). */
  panelsPerRow: number;
}

export interface BomEdit {
  qty?: number;
  unitPricePhp?: number | null;
}

export interface ProjectInput {
  monthlyKwh: number;
  supplyPhase: SupplyPhase;
  assumptions: Assumptions;
  surfaces: ProjectSurface[];
  panel: PanelSpec;
  battery: BatterySpec;
  inverters: InverterSpec[];
  /** The installer's fixed inverter (engine id). Absent: the smallest suitable one per option. */
  inverterId?: string;
  /** Supplier offers; several per item is fine (each option picks with pickPrices for its quantities). */
  prices: PriceEntry[];
  avoidBrands?: string[];
  /** Written inverter–battery confirmations (e.g. the compatibility table), by engine ids. */
  compatibility?: { inverterId: string; batteryId: string }[];
  /** Installer edits to engine lines, keyed by `${option}:${itemId}`. */
  bomEdits?: Record<string, BomEdit>;
  /** Installer-added lines per option. */
  bomExtra?: Partial<Record<OptionLabel, BomLine[]>>;
  /**
   * With no usable surfaces yet, size on an ideal roof (see billRecommendation) instead of
   * returning empty options. The result is then marked preliminary. Default false (server saves).
   */
  planWithoutSurfaces?: boolean;
  /**
   * Per-option equipment (Good / Better / Best tiers, see tierEquipment). Left out: every option
   * uses `panel` and `battery` above, as before.
   */
  perOption?: Partial<Record<OptionLabel, OptionEquipment>>;
  /** Only these options (default all four). */
  labels?: OptionLabel[];
}

export interface ProjectOption {
  option: DesignOption;
  bom: Bom;
  savings: Savings;
  /**
   * Doc 02 §6 payback of this option's last battery (the 2nd of 2), when it has more than one.
   * Best keeps it for the full night and brownouts even when it is "not worth it" (Billy, Dec 5, 2026).
   */
  extraBattery?: ExtraBatteryPayback;
}

export interface ExtraBatteryPayback {
  /** Which battery this is (2 = the 2nd battery). */
  count: number;
  /** The battery's unit price from the purchasing list; null when it has no price yet. */
  unitPricePhp: number | null;
  /** kWh a day it moves from daytime surplus to the night, on top of the batteries before it. */
  extraShiftedKwhPerDay: number;
  monthlySavingPhp: number;
  /** null without a price; Infinity when it shifts nothing. */
  paybackYears: number | null;
  verdict: Verdict | null;
}

/** The last battery's own payback (doc 02 §6), priced from the option's purchasing list. */
export function extraBatteryPayback(
  option: Pick<DesignOption, 'batteryCount' | 'battery' | 'surplusKwh' | 'assumptions'>,
  nightNeedKwh: number,
  lines: BomLine[],
): ExtraBatteryPayback | undefined {
  if (option.batteryCount < 2) return undefined;
  const line = lines.find((l) => l.section === 'battery' && l.itemId === option.battery.id);
  const unitPricePhp = line?.unitPricePhp ?? null;
  const r = nthBattery({
    surplusKwh: option.surplusKwh,
    unitKwh: option.battery.kwh,
    unitPricePhp: unitPricePhp ?? 0,
    nightNeedKwh,
    count: option.batteryCount,
    assumptions: option.assumptions,
  });
  return {
    count: option.batteryCount,
    unitPricePhp,
    extraShiftedKwhPerDay: r.extraShiftedKwhPerDay,
    monthlySavingPhp: r.monthlySavingPhp,
    paybackYears: unitPricePhp == null ? null : r.paybackYears,
    verdict: unitPricePhp == null ? null : r.verdict,
  };
}

export interface ProjectResult {
  consumption: Consumption;
  options: ProjectOption[];
  engineVersion: string;
  /** Sized on the ideal roof because no surfaces were entered yet: not for quoting. */
  preliminary?: boolean;
}

/**
 * Stand-in for sizing from the bill alone: a flat/south roof with room for every panel, split in
 * two sections so it can use both MPPTs (one surface lands on one MPPT).
 */
export const IDEAL_ROOF: ProjectSurface[] = ['A', 'B'].map((x) => ({
  id: `ideal-roof-${x.toLowerCase()}`,
  name: `Ideal roof ${x} (bill only)`,
  type: 'roof',
  direction: 'S',
  orientationFactor: 1,
  maxPanels: 100,
  panelsPerRow: 8,
}));

export interface BillRecommendation {
  label: OptionLabel;
  targetOffset: number;
  panels: number;
  kWp: number;
  batteryCount: number;
  /** The inverter's PV limit capped the count before the target was reached. */
  cappedByInverter: boolean;
}

/**
 * Step 1 of sizing: how many panels the bill calls for, before the site is surveyed.
 * Assumes an ideal roof with room for every panel; the surfaces then limit it (computeProject).
 */
export function billRecommendation(i: Omit<ProjectInput, 'surfaces'>): BillRecommendation[] {
  const a = i.assumptions;
  const consumption = consumptionFromMonthlyKwh(i.monthlyKwh, a);
  return sizeOptions({
    consumption,
    surfaces: IDEAL_ROOF,
    panel: i.panel,
    inverters: withCompatibility(chosenInverters(i.inverters, i.inverterId), i.compatibility),
    battery: i.battery,
    supplyPhase: i.supplyPhase,
    assumptions: a,
    inverterPrices: inverterPrices(i.prices),
    avoidBrands: i.avoidBrands,
    perOption: i.perOption,
  }).map((o) => ({
    label: o.label,
    targetOffset: o.targetOffset,
    panels: o.production.panels,
    kWp: o.production.kWp,
    batteryCount: o.batteryCount,
    cappedByInverter: o.limitedBySite,
  }));
}

export function withCompatibility(inverters: InverterSpec[], compat: { inverterId: string; batteryId: string }[] = []): InverterSpec[] {
  return inverters.map((inv) => {
    const extra = compat.filter((c) => c.inverterId === inv.id).map((c) => c.batteryId);
    if (!extra.length) return inv;
    return { ...inv, compatibleBatteryIds: [...new Set([...inv.compatibleBatteryIds, ...extra])] };
  });
}

/**
 * A fixed choice limits sizing to that one inverter, even when it does not suit the supply or the
 * battery: the safety checks then say why (phase, battery class). An unknown id falls back to auto.
 */
export function chosenInverters(inverters: InverterSpec[], inverterId?: string): InverterSpec[] {
  const one = inverterId ? inverters.find((x) => x.id === inverterId) : undefined;
  return one ? [one] : inverters;
}

/** Inverters that suit the supply phase and the battery's voltage class (what Auto picks from). */
export function suitableInverters(inverters: InverterSpec[], supplyPhase: SupplyPhase, battery: BatterySpec): InverterSpec[] {
  const cls = battery.nominalV <= 60 ? 'LV' : 'HV';
  return inverters.filter((x) => x.phase === supplyPhase && x.batteryClass === cls && batteryVoltageFits(x, battery));
}

export function computeProject(input: ProjectInput): ProjectResult {
  const preliminary = !!input.planWithoutSurfaces && !input.surfaces.some((s) => s.maxPanels > 0);
  const i = preliminary ? { ...input, surfaces: IDEAL_ROOF } : input;
  const a = i.assumptions;
  const consumption = consumptionFromMonthlyKwh(i.monthlyKwh, a);
  const options = sizeOptions({
    consumption,
    surfaces: i.surfaces,
    panel: i.panel,
    inverters: withCompatibility(chosenInverters(i.inverters, i.inverterId), i.compatibility),
    battery: i.battery,
    supplyPhase: i.supplyPhase,
    assumptions: a,
    inverterPrices: inverterPrices(i.prices),
    avoidBrands: i.avoidBrands,
    perOption: i.perOption,
    labels: i.labels,
  });

  const result = options.map((option): ProjectOption => {
    const rows = option.arrays.flatMap((arr) => {
      const s = i.surfaces.find((x) => x.id === arr.surfaceId);
      return rowsFromArrays([arr], s?.panelsPerRow ?? 7);
    });
    const engineBom = buildBom({
      panel: option.panel,
      inverter: option.inverter,
      battery: option.battery,
      batteryCount: option.batteryCount,
      totalPanels: option.production.panels,
      strings: option.strings,
      rows,
      // The price for this option's panel count: a pallet price only from a full pallet.
      prices: pickPrices(i.prices, PRICE_GROUPS, { [option.panel.id]: option.production.panels }),
      assumptions: a,
    });
    const lines = engineBom.lines.map((l): BomLine => {
      const e = i.bomEdits?.[`${option.label}:${l.itemId}`];
      if (!e) return l;
      return {
        ...l,
        qty: e.qty ?? l.qty,
        unitPricePhp: e.unitPricePhp !== undefined ? e.unitPricePhp : l.unitPricePhp,
        source: 'manual',
      };
    });
    const bom = totalBom([...lines, ...(i.bomExtra?.[option.label] ?? [])]);
    const sv = savings({
      productionKwhPerDay: option.production.dailyKwh,
      dayLoadKwh: consumption.dayKwh,
      nightLoadKwh: consumption.nightKwh,
      batteryKwh: option.batteryKwh,
      installedCostPhp: bom.totalPhp,
      assumptions: a,
    });
    const extraBattery = extraBatteryPayback(option, consumption.nightKwh, bom.lines);
    return { option, bom, savings: sv, ...(extraBattery ? { extraBattery } : {}) };
  });
  return { consumption, options: result, engineVersion: ENGINE_VERSION, ...(preliminary ? { preliminary } : {}) };
}


const unitPrice = (prices: PriceEntry[], id: string) => prices.find((x) => x.itemId === id)?.unitPricePhp ?? null;

/**
 * The panel the app recommends: priced first, then Tier 1, then the lowest ₱ per watt.
 * Without a job (no surfaces or bill yet); recommendPanelForJob is the rule for a design.
 */
export function recommendPanel(panels: PanelSpec[], prices: PriceEntry[]): PanelSpec | undefined {
  const picked = pickPrices(prices);
  const score = (x: PanelSpec) => {
    const p = unitPrice(picked, x.id);
    return [p == null ? 1 : 0, x.tier1 ? 0 : 1, p == null ? 0 : p / x.watts] as const;
  };
  return [...panels].sort((a, b) => cmp(score(a), score(b)))[0];
}

export type PhWarranty = 'yes' | 'no' | 'unknown';

export interface PanelCandidate {
  panel: PanelSpec;
  /** Brand has warranty support in the Philippines (local office or distributor that handles claims). */
  phWarranty: PhWarranty;
  /** 0 = Tier 1 with PH warranty support, 1 = Tier 1 with support not confirmed, 2 = neither (or avoided). */
  eligibility: 0 | 1 | 2;
  /** Panels and kWp of the Better option with this panel. */
  panels: number;
  kWp: number;
  /** The roof takes about as much power with this panel as with the best one (within 5 %). */
  fitsRoof: boolean;
  /** Wider than the 1,134 mm modules surfaces are counted in (e.g. 2384 × 1303 mm 700 W class). */
  largeFormat: boolean;
  /** Price for this job's quantity, with its supplier; null = no price. */
  unitPricePhp: number | null;
  supplier: string | null;
  /** Only a minimum-quantity price exists and the job is below it. */
  shortOfMinQty?: number;
  phpPerW: number | null;
}

export interface PanelRecommendation {
  panel: PanelSpec;
  /** Why this panel, in one or two sentences for the installer. */
  reason: string;
  /** All candidates, best first. */
  ranked: PanelCandidate[];
}

/**
 * The rule for a design: Tier 1 brands with PH warranty support first (Billy, 2026-11-30), panels
 * that fit the roof, priced for the quantity this job needs (a pallet price only from a full pallet).
 * Then the best, not the cheapest (Billy, 2026-12-01): the most kWp on this roof, then the smallest
 * power loss in the heat (temperature coefficient of Pmax), and only then the lowest ₱ per watt.
 * Large-format panels (wider than STANDARD_PANEL_WIDTH_MM) are never picked automatically (2026-12-01):
 * a surface's panel count is measured in standard 1,134 mm modules, so a wider one may not fit the same
 * count. The installer can still choose one and re-count the surface.
 */
export const STANDARD_PANEL_WIDTH_MM = 1140;
/** Power lost per °C above 25 °C, as a positive number (unknown = 0.40 %/°C, worse than any datasheet so far). */
const heatLoss = (p: PanelSpec) => Math.abs(p.tempCoeffPmaxPct ?? -0.4);
export function recommendPanelForJob(
  input: Omit<ProjectInput, 'panel' | 'bomEdits' | 'bomExtra'>,
  panels: PanelSpec[],
  phWarranty: (brand: string) => PhWarranty = () => 'unknown',
): PanelRecommendation | undefined {
  if (!panels.length) return undefined;
  const avoid = (input.avoidBrands ?? []).map((b) => b.toLowerCase());
  const raw = panels.map((panel) => {
    let n = 0;
    let kWp = 0;
    try {
      const r = computeProject({ ...input, panel });
      const o = r.options[1] ?? r.options[r.options.length - 1];
      n = o?.option.production.panels ?? 0;
      kWp = o?.option.production.kWp ?? 0;
    } catch {
      /* not designable with this panel: ranks last */
    }
    const pr = pickPrices(input.prices, PRICE_GROUPS, { [panel.id]: n }).find((x) => x.itemId === panel.id);
    const w = phWarranty(panel.brand);
    const eligibility: 0 | 1 | 2 = avoid.includes(panel.brand.toLowerCase()) || !panel.tier1 || w === 'no' ? 2 : w === 'yes' ? 0 : 1;
    return {
      panel,
      phWarranty: w,
      eligibility,
      panels: n,
      kWp,
      unitPricePhp: pr?.unitPricePhp ?? null,
      supplier: pr?.supplier ?? null,
      ...(pr?.minQty && n < pr.minQty ? { shortOfMinQty: pr.minQty } : {}),
      phpPerW: pr ? pr.unitPricePhp / panel.watts : null,
    };
  });
  const large = (p: PanelSpec) => p.widthMm > STANDARD_PANEL_WIDTH_MM;
  const standard = raw.filter((x) => !large(x.panel));
  const maxKwp = Math.max(...(standard.length ? standard : raw).map((x) => x.kWp));
  const ranked: PanelCandidate[] = raw
    .map((x) => ({ ...x, largeFormat: large(x.panel), fitsRoof: x.kWp > 0 && x.kWp >= maxKwp * 0.95 }))
    .sort((a, b) =>
      cmp(
        [a.largeFormat ? 1 : 0, a.panel.specsUnverified ? 1 : 0, a.eligibility, a.fitsRoof ? 0 : 1, a.phpPerW == null ? 1 : 0, a.shortOfMinQty ? 1 : 0, -Math.round(a.kWp * 10), heatLoss(a.panel), a.phpPerW ?? 0],
        [b.largeFormat ? 1 : 0, b.panel.specsUnverified ? 1 : 0, b.eligibility, b.fitsRoof ? 0 : 1, b.phpPerW == null ? 1 : 0, b.shortOfMinQty ? 1 : 0, -Math.round(b.kWp * 10), heatLoss(b.panel), b.phpPerW ?? 0],
      ),
    );
  const best = ranked[0]!;
  const peso = (x: number) => `₱${x.toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;
  const parts: string[] = [];
  parts.push(
    best.eligibility === 0
      ? 'Tier 1 with PH warranty support'
      : best.eligibility === 1
        ? 'Tier 1 (PH warranty support not confirmed yet)'
        : 'No Tier 1 panel with PH warranty support is available: verify the brand',
  );
  parts.push(`the most power on this roof (${best.kWp.toFixed(2)} kWp)`);
  if (best.panel.tempCoeffPmaxPct != null) parts.push(`${Math.abs(best.panel.tempCoeffPmaxPct)}%/°C power loss in the heat`);
  if (best.phpPerW != null) parts.push(`${peso(best.unitPricePhp!)} each for ${best.panels} panels (${peso(best.phpPerW)}/W, ${best.supplier})`);
  else parts.push('no supplier price yet');
  const cheaperNoFit = ranked.filter((x) => !x.largeFormat && x.eligibility === best.eligibility && !x.fitsRoof && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW);
  let reason = parts.join(', ') + '.';
  const cheaperFit = ranked.filter(
    (x) => x !== best && !x.largeFormat && x.eligibility === best.eligibility && x.fitsRoof && !x.shortOfMinQty && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW,
  );
  if (cheaperFit.length)
    reason += ` Cheaper but not as good here: ${cheaperFit.map((x) => `${panelLabel(x.panel)} (${x.kWp.toFixed(2)} kWp${x.panel.tempCoeffPmaxPct != null ? `, ${Math.abs(x.panel.tempCoeffPmaxPct)}%/°C` : ''}, ${peso(x.phpPerW!)}/W)`).join(', ')}.`;
  if (cheaperNoFit.length)
    reason += ` Cheaper per watt but less power on this roof: ${cheaperNoFit.map((x) => `${panelLabel(x.panel)} (${x.kWp.toFixed(1)} kWp vs ${best.kWp.toFixed(1)})`).join(', ')}.`;
  const pallet = ranked.filter((x) => x.eligibility === best.eligibility && x.fitsRoof && x.shortOfMinQty && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW);
  if (pallet.length && !best.shortOfMinQty)
    reason += ` Cheaper only by the pallet, more than this job needs: ${pallet.map((x) => `${panelLabel(x.panel)} (${x.shortOfMinQty}+ pcs)`).join(', ')}.`;
  const bigger = ranked.filter((x) => x.largeFormat && !best.largeFormat && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW);
  if (bigger.length)
    reason += ` Cheaper per watt but larger format, so not picked automatically (choose it and re-count the surface): ${bigger.map((x) => `${panelLabel(x.panel)} (${x.panel.lengthMm} × ${x.panel.widthMm} mm)`).join(', ')}.`;
  if (best.shortOfMinQty) reason += ` Only a price from ${best.shortOfMinQty} pcs exists: ask for the per-piece price.`;
  return { panel: best.panel, reason, ranked };
}

/**
 * Whether a battery can pass with some inverter that suits this supply:
 * 'pass' (on the inverter maker's list), 'warn' (the battery's datasheet names the brand), 'fail'.
 */
export function batteryFit(battery: BatterySpec, inverters: InverterSpec[], supplyPhase: SupplyPhase): 'pass' | 'warn' | 'fail' {
  const fits = suitableInverters(inverters, supplyPhase, battery);
  if (fits.some((x) => x.compatibleBatteryIds.includes(battery.id))) return 'pass';
  const brands = (battery.inverterBrandsListed ?? []).map((b) => b.toLowerCase());
  if (fits.some((x) => brands.includes(x.brand.toLowerCase()))) return 'warn';
  return 'fail';
}

const FIT_RANK = { pass: 0, warn: 1, fail: 2 } as const;

/** Lifetime energy per kWh of capacity: cycle life × depth of discharge (8000 × 95% = 7,600). */
export function batteryLifetimeCycles(x: BatterySpec): number | null {
  return x.cycleLife != null && x.dodPct != null ? Math.round((x.cycleLife * x.dodPct) / 100) : null;
}

/** IP65 or better: can be installed outdoors or in a garage. */
export function batteryOutdoorRated(x: BatterySpec): boolean {
  const n = Number(/IP(\d\d)/i.exec(x.ip ?? '')?.[1] ?? 0);
  return n >= 65;
}

function batteryScore(x: BatterySpec, inverters: InverterSpec[], supplyPhase: SupplyPhase, prices: PriceEntry[]): readonly number[] {
  const p = unitPrice(prices, x.id);
  const life = batteryLifetimeCycles(x);
  return [
    FIT_RANK[batteryFit(x, inverters, supplyPhase)],
    // Specs nobody has checked against the datasheet yet are never the first pick (2026-12-04).
    x.specsUnverified ? 1 : 0,
    p == null ? 1 : 0,
    x.knownBrand ? 0 : 1,
    life == null ? 1 : 0,
    -(life ?? 0),
    -(x.warrantyYears ?? 0),
    batteryOutdoorRated(x) ? 0 : 1,
    p == null ? 0 : p / x.kwh,
  ];
}

/**
 * The battery the app recommends. Billy 2026-12-01: "I want the best among them, not the price."
 * 1. Compatibility with the inverter (confirmed > the battery maker names the brand > not listed).
 * 2. Sold by a supplier (has a price): a model nobody sells us can't go on a quote.
 * 3. Known brand.
 * 4. Lifetime from the datasheet: cycle life × depth of discharge (unknown ranks last).
 * 5. Longer warranty.
 * 6. Outdoor-rated (IP65 or better).
 * 7. Only then the lower ₱ per kWh.
 * Pass `inverters` already merged with written confirmations (withCompatibility).
 */
export function recommendBattery(batteries: BatterySpec[], inverters: InverterSpec[], supplyPhase: SupplyPhase, prices: PriceEntry[]): BatterySpec | undefined {
  return rankBatteries(batteries, inverters, supplyPhase, prices)[0];
}

/** Every battery, best first, by the same rule as recommendBattery. */
export function rankBatteries(batteries: BatterySpec[], inverters: InverterSpec[], supplyPhase: SupplyPhase, prices: PriceEntry[]): BatterySpec[] {
  return [...batteries].sort((a, b) => cmp(batteryScore(a, inverters, supplyPhase, prices), batteryScore(b, inverters, supplyPhase, prices)));
}

/** Batteries with better compatibility than `current`, best first (for the red BATTERY_COMPAT remark). */
export function batteryAlternatives(
  current: BatterySpec,
  batteries: BatterySpec[],
  inverters: InverterSpec[],
  supplyPhase: SupplyPhase,
  prices: PriceEntry[],
): { battery: BatterySpec; fit: 'pass' | 'warn'; unitPricePhp: number | null }[] {
  const mine = FIT_RANK[batteryFit(current, inverters, supplyPhase)];
  return batteries
    .map((battery) => ({ battery, fit: batteryFit(battery, inverters, supplyPhase), unitPricePhp: unitPrice(prices, battery.id) }))
    .filter((x): x is { battery: BatterySpec; fit: 'pass' | 'warn'; unitPricePhp: number | null } => x.fit !== 'fail' && FIT_RANK[x.fit] < mine)
    .sort((a, b) => cmp(batteryScore(a.battery, inverters, supplyPhase, prices), batteryScore(b.battery, inverters, supplyPhase, prices)));
}

function cmp(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/** Lowest current price per inverter id, for the same-size tie-break in sizing. */
export function inverterPrices(offers: PriceEntry[] = []): Record<string, number> {
  return Object.fromEntries(pickPrices(offers).map((p) => [p.itemId, p.unitPricePhp]));
}


export type TierKind = 'cheapest' | 'second' | 'top';

/** What one option uses and why (Billy 2026-12-02: Good = cheapest compatible, Better = 2nd pick, Best = top pick). */
export interface TierPick {
  label: OptionLabel;
  kind: TierKind;
  panel: PanelSpec;
  battery: BatterySpec;
  inverterRule: InverterRule;
  /** This option's own fixed inverter (the installer's pick for this option only). */
  inverterId?: string;
  /** Short headline for the option card: "Cheapest compatible", "2nd pick", "Top pick". */
  headline: string;
  /** Where the option could not follow its tier, one short note per item (e.g. no other priced battery). */
  notes: string[];
}

export interface TierChoices {
  /** Installer picks for every option (Setup pickers). */
  panel?: PanelSpec;
  battery?: BatterySpec;
  /** Installer picks for one option only (the Use buttons on an option card). */
  perOption?: Partial<Record<OptionLabel, { panel?: PanelSpec; battery?: BatterySpec; inverterId?: string }>>;
  /** recommendPanelForJob's result for the top battery, when the caller already has it (saves a re-run). */
  panelRecommendation?: PanelRecommendation;
}

// Near-zero bill uses the best equipment, like Best (2026-12-06).
const TIER_OF: Record<OptionLabel, TierKind> = { Good: 'cheapest', Better: 'second', Best: 'top', 'Near-zero': 'top' };
const HEADLINE: Record<TierKind, string> = { cheapest: 'Cheapest compatible', second: '2nd pick', top: 'Top pick' };

/**
 * Good / Better / Best differ in equipment, not only in size (Billy 2026-12-02):
 * - Best uses the #1 recommendation for panel, battery and inverter (the best-not-cheapest rule).
 * - Better uses the 2nd pick of each (the first runner-up shown on the card, other brands first).
 * - Good uses the cheapest that is compatible: the lowest ₱/W standard-size Tier 1 panel, the
 *   lowest-priced battery some inverter here accepts, and the lowest-priced inverter that takes every
 *   panel and suits that battery.
 * Only priced models from eligible brands are tiered (unverified specs stay eligible). Each option must
 * pass every safety check (no red): when a tier's pick fails one, the next model down the list is tried
 * and, last, the top pick; the card says so in `notes`. Sizes stay as before (Good ~80 %, Better ~100 %,
 * Best 100 % + night + brownout reserve). Installer picks always win over the tier.
 */
export function tierEquipment(
  input: Omit<ProjectInput, 'panel' | 'battery' | 'bomEdits' | 'bomExtra' | 'perOption' | 'labels'>,
  catalog: { panels: PanelSpec[]; batteries: BatterySpec[] },
  choices: TierChoices = {},
  phWarranty: (brand: string) => PhWarranty = () => 'unknown',
): Record<OptionLabel, TierPick> {
  const inv = withCompatibility(input.inverters, input.compatibility);
  const priced = pickPrices(input.prices);
  const price = (id: string) => unitPrice(priced, id);
  const ranked = rankBatteries(catalog.batteries, inv, input.supplyPhase, priced);
  const okBatteries = ranked.filter((b) => batteryFit(b, inv, input.supplyPhase) !== 'fail' && price(b.id) != null);
  const topBattery = choices.battery ?? ranked[0] ?? catalog.batteries[0]!;
  const secondBattery = runnerUps(okBatteries, topBattery, (b) => b.brand, 1)[0];
  const cheapBatteries = [...okBatteries].sort((x, y) => price(x.id)! - price(y.id)!);

  const rec = choices.panelRecommendation ?? recommendPanelForJob({ ...input, battery: topBattery }, catalog.panels, phWarranty);
  const topPanel = choices.panel ?? rec?.panel ?? catalog.panels[0]!;
  const okPanels = (rec?.ranked ?? []).filter((x) => !x.largeFormat && x.eligibility < 2 && x.unitPricePhp != null && x.panels > 0);
  const secondPanel = runnerUps(okPanels, okPanels.find((x) => x.panel === topPanel), (x) => x.panel.brand, 1)[0]?.panel;
  const cheapPanels = okPanels.filter((x) => !x.shortOfMinQty).sort((x, y) => x.phpPerW! - y.phpPerW!).map((x) => x.panel);

  const uniq = <T>(xs: (T | undefined)[]) => [...new Set(xs.filter((x): x is T => x != null))];
  const passes = (label: OptionLabel, eq: OptionEquipment) => {
    try {
      const r = computeProject({ ...input, panel: eq.panel!, battery: eq.battery!, perOption: { [label]: eq }, labels: [label] });
      return !r.options[0]!.option.checks.some((c) => c.status === 'fail');
    } catch {
      return false;
    }
  };

  const pick = (label: OptionLabel): TierPick => {
    const kind = TIER_OF[label];
    const own = choices.perOption?.[label] ?? {};
    const fixedPanel = own.panel ?? choices.panel;
    const fixedBattery = own.battery ?? choices.battery;
    const panels = fixedPanel ? [fixedPanel] : uniq(kind === 'top' ? [topPanel] : kind === 'second' ? [secondPanel, topPanel] : [...cheapPanels.slice(0, 3), topPanel]);
    const batteries = fixedBattery
      ? [fixedBattery]
      : uniq(kind === 'top' ? [topBattery] : kind === 'second' ? [secondBattery, topBattery] : [...cheapBatteries.slice(0, 3), topBattery]);
    const rules: InverterRule[] = own.inverterId || input.inverterId ? ['top'] : kind === 'top' ? ['top'] : [kind, 'top'];
    // Every combination, fewest steps away from the tier's own pick first.
    const combos = panels
      .flatMap((p, pi) => batteries.flatMap((b, bi) => rules.map((r, ri) => ({ p, b, r, steps: pi + bi + ri }))))
      .sort((x, y) => x.steps - y.steps)
      .slice(0, 24);
    const eqOf = (c: (typeof combos)[number]): OptionEquipment => ({ panel: c.p, battery: c.b, inverterRule: c.r, ...(own.inverterId ? { inverterId: own.inverterId } : {}) });
    const chosen = combos.find((c) => passes(label, eqOf(c))) ?? combos[0]!;
    const notes: string[] = [];
    const what = kind === 'second' ? '2nd pick' : 'cheapest';
    if (kind !== 'top') {
      if (fixedPanel) notes.push('panel is your pick');
      else if (chosen.p !== panels[0]) notes.push(`panel is ${chosen.p === topPanel ? 'the top pick' : 'the next cheapest'}: the ${what} failed a safety check here`);
      else if (kind === 'second' && !secondPanel) notes.push('panel is the top pick: no other priced Tier 1 panel');
      if (fixedBattery) notes.push('battery is your pick');
      else if (chosen.b !== batteries[0]) notes.push(`battery is ${chosen.b === topBattery ? 'the top pick' : 'the next cheapest'}: the ${what} failed a safety check here`);
      else if (kind === 'second' && !secondBattery) notes.push('battery is the top pick: no other compatible priced battery');
      if (own.inverterId || input.inverterId) notes.push('inverter is your pick');
      else if (chosen.r !== rules[0]) notes.push(`inverter is the top pick: the ${what} failed a safety check here`);
    } else {
      if (fixedPanel) notes.push('panel is your pick');
      if (fixedBattery) notes.push('battery is your pick');
      if (own.inverterId || input.inverterId) notes.push('inverter is your pick');
    }
    return {
      label,
      kind,
      panel: chosen.p,
      battery: chosen.b,
      inverterRule: chosen.r,
      ...(own.inverterId ? { inverterId: own.inverterId } : {}),
      headline: HEADLINE[kind],
      notes,
    };
  };
  return Object.fromEntries(OPTION_LABELS.map((l) => [l, pick(l)])) as Record<OptionLabel, TierPick>;
}

/** The per-option equipment for computeProject from tierEquipment's picks. */
export function perOptionOf(t: Record<OptionLabel, TierPick>): Record<OptionLabel, OptionEquipment> {
  const one = (x: TierPick): OptionEquipment => ({ panel: x.panel, battery: x.battery, inverterRule: x.inverterRule, ...(x.inverterId ? { inverterId: x.inverterId } : {}) });
  return Object.fromEntries(OPTION_LABELS.filter((l) => t[l]).map((l) => [l, one(t[l])])) as Record<OptionLabel, OptionEquipment>;
}
