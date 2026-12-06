import { INVERTER_CURRENTS } from './catalog/inverter-currents-2026-11-30.js';
import { specificYield } from './assumptions.js';
import { brownoutBackup, type BrownoutBackup } from './backup.js';
import { batteryCapBySurplus, batteryKwhForTarget, nightCoverage, type NightCoverage } from './battery.js';
import { batteryVoltageFits, runSafetyChecks } from './checks.js';
import type { Consumption } from './consumption.js';
import { nearZeroBill, type NearZeroBill } from './near-zero.js';
import { NET_METERING_CAP_KW } from './net-metering-pack.js';
import { offset, production, surplus, type Production } from './production.js';
import { proposeStrings, StringAllocator, stringVmpHot } from './strings.js';
import type {
  ArrayOnSurface,
  Assumptions,
  BatterySpec,
  CheckResult,
  InverterSpec,
  PanelSpec,
  StringDef,
  Surface,
  SupplyPhase,
} from './types.js';

export type OptionLabel = 'Good' | 'Better' | 'Best' | 'Near-zero';

/** Every option, in card order (Near-zero bill added 2026-12-06 as the 4th, premium option). */
export const OPTION_LABELS: readonly OptionLabel[] = ['Good', 'Better', 'Best', 'Near-zero'];

/**
 * How an option picks its inverter (Billy 2026-12-02, equipment tiers):
 * top = the #1 recommendation, second = the 2nd pick (first runner-up, other brands first),
 * cheapest = the lowest-priced one that takes every panel and suits the battery.
 */
export type InverterRule = 'top' | 'second' | 'cheapest';

/** Equipment for one option when the options don't all share the same panel and battery. */
export interface OptionEquipment {
  panel?: PanelSpec;
  battery?: BatterySpec;
  /** A fixed inverter for this option only (engine id). */
  inverterId?: string;
  inverterRule?: InverterRule;
}

export interface SizingInput {
  consumption: Consumption;
  surfaces: Surface[];
  panel: PanelSpec;
  inverters: InverterSpec[];
  battery: BatterySpec;
  supplyPhase: SupplyPhase;
  assumptions: Assumptions;
  avoidBrands?: string[];
  /** Price per inverter id (₱). Breaks ties between inverters of the same size: cheaper first, unpriced last. */
  inverterPrices?: Record<string, number>;
  /** Per-option panel, battery and inverter rule; anything left out uses the shared one above. */
  perOption?: Partial<Record<OptionLabel, OptionEquipment>>;
  /** Only size these options (default all four). */
  labels?: OptionLabel[];
}

/**
 * A surface the sizing wanted but could not use on this inverter (Billy 2026-11-30: say why on
 * screen instead of leaving it out silently).
 * - too-short: its most panels in series stay below the inverter's MPPT minimum on a hot day.
 * - inputs-full: every MPPT already holds panels facing another way, or has no input left.
 */
export interface SkippedSurface {
  surfaceId: string;
  reasons: ('too-short' | 'inputs-full')[];
  inverterModel: string;
  /** Fewest panels in series that clear the MPPT minimum (with margin) on a hot day. */
  minSeries: number;
  /** Hot-day voltage of the surface's most panels in one string, V. */
  hotVmpV: number;
  /** Inverter MPPT minimum, V. */
  mpptMinV: number;
}

export interface DesignOption {
  label: OptionLabel;
  targetOffset: number;
  /** The panel and battery this option uses (they can differ per option: Good / Better / Best tiers). */
  panel: PanelSpec;
  battery: BatterySpec;
  arrays: ArrayOnSurface[];
  production: Production;
  offset: number;
  surplusKwh: number;
  inverter: InverterSpec;
  batteryCount: number;
  batteryKwh: number;
  /** Battery bigger than surplus × eff ÷ DoD won't fill on an average day. */
  batteryFillsOnAverageDay: boolean;
  strings: StringDef[];
  unstrung: ArrayOnSurface[];
  night: NightCoverage;
  socAt6pm: number;
  /** How long the battery carries the ticked brownout loads (null: no battery or no loads ticked). */
  brownout: BrownoutBackup | null;
  checks: CheckResult[];
  /** The siteless max was hit before the target. */
  limitedBySite: boolean;
  /** Surfaces left out because their panels can't be strung on the inverter. */
  skippedSurfaces: SkippedSurface[];
  /**
   * The next-best inverters that also take this option's panels and string them all, best first,
   * other brands first (Billy 2026-12-01: show the 2nd and 3rd recommendation).
   */
  inverterRunnerUps: InverterSpec[];
  /** Near-zero bill option only: the bill left each month, and whether only the fixed charges remain. */
  nearZero?: NearZeroBill;
  assumptions: Assumptions;
}

/** The next `n` after `chosen` in a best-first list, preferring brands not shown yet. */
export function runnerUps<T>(ranked: T[], chosen: T | undefined, brand: (x: T) => string, n = 2): T[] {
  const rest = ranked.filter((x) => x !== chosen);
  const out: T[] = [];
  const seen = new Set(chosen ? [brand(chosen).toLowerCase()] : []);
  for (const x of rest) {
    if (out.length >= n) break;
    if (!seen.has(brand(x).toLowerCase())) {
      out.push(x);
      seen.add(brand(x).toLowerCase());
    }
  }
  for (const x of rest) if (out.length < n && !out.includes(x)) out.push(x);
  return out;
}

/**
 * Fill surfaces best-orientation first, in counts that can be strung validly on the inverter
 * (equal strings, one per input, orientation rules), until daily production ≥ target.
 */
export function fillSurfaces(
  targetDailyKwh: number,
  surfaces: Surface[],
  panel: PanelSpec,
  inv: InverterSpec,
  a: Assumptions,
): { arrays: ArrayOnSurface[]; strings: StringDef[]; limitedBySite: boolean; skipped: SkippedSurface[] } {
  const alloc = new StringAllocator(panel, inv, a);
  const perPanel = (panel.watts / 1000) * specificYield(a);
  const ordered = [...surfaces].sort((x, y) => y.orientationFactor - x.orientationFactor || y.maxPanels - x.maxPanels);
  const arrays: ArrayOnSurface[] = [];
  const skipped: SkippedSurface[] = [];
  let remaining = targetDailyKwh;
  for (const s of ordered) {
    if (remaining <= 1e-9) break;
    const options: number[] = [];
    for (let n = 1; n <= s.maxPanels; n++) if (alloc.fit(s, n)) options.push(n);
    if (options.length === 0) {
      if (s.maxPanels > 0) {
        const reasons: SkippedSurface['reasons'] = [];
        if (s.maxPanels < alloc.nMin) reasons.push('too-short');
        if (!alloc.hasRoomFor(s)) reasons.push('inputs-full');
        skipped.push({
          surfaceId: s.id,
          reasons,
          inverterModel: inv.model,
          minSeries: alloc.nMin,
          hotVmpV: Math.round(stringVmpHot(s.maxPanels, panel, a)),
          mpptMinV: inv.mpptRangeV[0],
        });
      }
      continue;
    }
    const need = Math.ceil(remaining / (perPanel * s.orientationFactor) - 1e-9);
    const n = options.find((x) => x >= need) ?? options[options.length - 1]!;
    alloc.place(s, n);
    arrays.push({ surfaceId: s.id, panels: n });
    remaining -= n * perPanel * s.orientationFactor;
  }
  return { arrays, strings: alloc.strings, limitedBySite: remaining > 1e-9, skipped };
}

/**
 * Inverters for this supply and battery class, smallest first. Only those with the best battery fit
 * are kept: on the inverter maker's list, else named by the battery's datasheet, else any. So a SOFAR
 * battery gets a SOFAR inverter and a GoodWe-listed battery a GoodWe one.
 */
/** How well an inverter suits a battery: 0 = confirmed in writing, 1 = brand named by the battery maker, 2 = same voltage class only. */
export function inverterBatteryFit(i: InverterSpec, b: BatterySpec): 0 | 1 | 2 {
  return i.compatibleBatteryIds.includes(b.id) ? 0 : (b.inverterBrandsListed ?? []).some((x) => x.toLowerCase() === i.brand.toLowerCase()) ? 1 : 2;
}

function candidates(input: SizingInput): InverterSpec[] {
  const ranked = rankedInverters(input);
  const best = Math.min(...ranked.map((i) => inverterBatteryFit(i, input.battery)));
  return ranked.filter((i) => inverterBatteryFit(i, input.battery) === best);
}

/** Every inverter for this supply and battery class: best battery fit first, then the order below. */
function rankedInverters(input: SizingInput): InverterSpec[] {
  const b = input.battery;
  const fit = (i: InverterSpec) => inverterBatteryFit(i, b);
  const price = (i: InverterSpec) => input.inverterPrices?.[i.id] ?? Infinity;
  const all = input.inverters
    .filter((i) => i.phase === input.supplyPhase && i.batteryClass != null)
    .filter((i) => i.batteryClass === (b.nominalV <= 60 ? 'LV' : 'HV') && batteryVoltageFits(i, b));
  // With prices given, a priced inverter always comes before an unpriced one (Billy 2026-11-30:
  // the quote can't go out with a ₱0 inverter), then the smallest that takes the panels. Between two
  // of the same size the better one wins, not the cheaper (Billy 2026-12-01): datasheet-checked specs,
  // more grid-to-load pass-through, more battery current, more MPPTs; price only last.
  const unpriced = (i: InverterSpec) => (input.inverterPrices && input.inverterPrices[i.id] == null ? 1 : 0);
  const quality = (i: InverterSpec) => {
    const t = INVERTER_CURRENTS[i.id];
    return [i.acPassThroughA ?? t?.acPassThroughA, i.maxBatteryCurrentA ?? t?.maxBatteryCurrentA, i.mpptCount] as const;
  };
  // Higher is better; a value missing on either side (not entered from the datasheet) is skipped.
  const better = (x: InverterSpec, y: InverterSpec) => {
    const a = quality(x);
    const b = quality(y);
    for (let k = 0; k < a.length; k++) if (a[k] != null && b[k] != null && a[k] !== b[k]) return b[k]! - a[k]!;
    return 0;
  };
  return [...all].sort(
      (x, y) =>
        fit(x) - fit(y) ||
        unpriced(x) - unpriced(y) ||
        x.acKw - y.acKw ||
        (x.specsUnverified ? 1 : 0) - (y.specsUnverified ? 1 : 0) ||
        better(x, y) ||
        price(x) - price(y),
    );
}

function pickInverter(kwp: number, input: SizingInput): InverterSpec {
  const fits = candidates(input);
  const ok = fits.find((i) => i.maxPvKwp >= kwp);
  const chosen = ok ?? fits[fits.length - 1] ?? input.inverters[0];
  if (!chosen) throw new Error('No inverter candidates');
  return chosen;
}

/** The smallest suitable inverter that takes the array and can string every panel; else the largest. */
function pickInverterForArrays(kwp: number, arrays: { surfaceId: string; panels: number }[], input: SizingInput): InverterSpec {
  const fallback = pickInverter(Infinity, input);
  for (const inv of candidates(input).filter((i) => i.maxPvKwp >= kwp)) {
    if (proposeStrings(arrays, input.surfaces, input.panel, inv, input.assumptions).unstrung.length === 0) return inv;
  }
  return fallback;
}

function provisionalInverter(targetDailyKwh: number, input: SizingInput): InverterSpec {
  const fits = candidates(input);
  const first = pickInverter(Infinity, input);
  const largestPerBrand = [...new Set(fits.map((i) => i.brand))].map((brand) => fits.filter((i) => i.brand === brand).at(-1)!);
  const placed = (inv: InverterSpec) =>
    fillSurfaces(targetDailyKwh, input.surfaces, input.panel, inv, input.assumptions).arrays.reduce((n, x) => n + x.panels, 0);
  let best = first;
  let most = placed(first);
  for (const inv of largestPerBrand) {
    const n = placed(inv);
    if (n > most) [best, most] = [inv, n];
  }
  return best;
}

/** The sizing input for one option: its own panel, battery and (if fixed) inverter. */
function optionInput(label: OptionLabel, input: SizingInput): SizingInput {
  const eq = input.perOption?.[label];
  if (!eq) return input;
  const fixed = eq.inverterId ? input.inverters.find((x) => x.id === eq.inverterId) : undefined;
  return {
    ...input,
    panel: eq.panel ?? input.panel,
    battery: eq.battery ?? input.battery,
    inverters: fixed ? [fixed] : input.inverters,
  };
}

function buildOption(label: OptionLabel, targetOffset: number, shared: SizingInput): DesignOption {
  const input = optionInput(label, shared);
  const rule: InverterRule = shared.perOption?.[label]?.inverterRule ?? 'top';
  const { consumption: c, surfaces, panel, battery, assumptions: a } = input;
  // First pass with a large suitable inverter to get string rules, then pick the real inverter.
  // Brands string differently (Deye's MPPT starts at 150 V, so a 4-panel string can't go on it), so
  // the largest of each brand is tried and the one that places the most panels sets the layout.
  const provisional = provisionalInverter(c.dailyKwh * targetOffset, input);
  let { arrays, limitedBySite, skipped } = fillSurfaces(c.dailyKwh * targetOffset, surfaces, panel, provisional, a);
  let prod = production(arrays, surfaces, panel, a);
  let sur = surplus(prod.dailyKwh, c.dayKwh);

  const unit = battery.kwh;
  let batteryCount: number;
  if (label === 'Good') batteryCount = 1;
  else if (label === 'Better') {
    const want = Math.min(batteryKwhForTarget(c.nightKwh, a), batteryCapBySurplus(sur, a));
    batteryCount = Math.max(1, Math.round(want / unit));
  } else {
    const want = batteryKwhForTarget(c.nightKwh, a) + a.brownoutReserveKwh / a.batteryDoD;
    batteryCount = Math.max(1, Math.ceil(want / unit - 1e-9));
    // Best: add panels (within site) so the battery can fill.
    const needDaily = c.dayKwh + (batteryCount * unit * a.batteryDoD) / a.chargeEfficiency;
    if (needDaily > prod.dailyKwh) {
      const r = fillSurfaces(needDaily, surfaces, panel, provisional, a);
      arrays = r.arrays;
      limitedBySite = limitedBySite || r.limitedBySite;
      skipped = r.skipped;
      prod = production(arrays, surfaces, panel, a);
      sur = surplus(prod.dailyKwh, c.dayKwh);
    }
    // Near-zero bill: keep adding panels (within the roof) until only the fixed charges remain.
    if (label === 'Near-zero') {
      const batteryKwh = batteryCount * unit;
      const bill = () =>
        nearZeroBill({ productionKwhPerDay: prod.dailyKwh, dayLoadKwh: c.dayKwh, nightLoadKwh: c.nightKwh, batteryKwh, assumptions: a, kWp: prod.kWp });
      const step = (panel.watts / 1000) * specificYield(a) * 0.5;
      for (let k = 0; k < 400 && !bill().reached && !limitedBySite; k++) {
        if (a.exportMode === 'net-metering' && prod.kWp > NET_METERING_CAP_KW) break;
        const r = fillSurfaces(prod.dailyKwh + step, surfaces, panel, provisional, a);
        const next = production(r.arrays, surfaces, panel, a);
        limitedBySite = r.limitedBySite;
        if (next.dailyKwh <= prod.dailyKwh + 1e-9) break;
        arrays = r.arrays;
        skipped = r.skipped;
        prod = next;
        sur = surplus(prod.dailyKwh, c.dayKwh);
      }
    }
  }
  const batteryKwh = batteryCount * unit;
  const top = pickInverterForArrays(prod.kWp, arrays, input);
  const takesAll = (i: InverterSpec) =>
    i.maxPvKwp >= prod.kWp && proposeStrings(arrays, surfaces, panel, i, a).unstrung.length === 0;
  // Only inverters the battery maker names (or better), so a runner-up doesn't bring a red check.
  const alternatives = rankedInverters(input).filter(
    (i) => i === top || (inverterBatteryFit(i, battery) <= Math.max(1, inverterBatteryFit(top, battery)) && takesAll(i)),
  );
  let inverter = top;
  if (rule === 'second') inverter = runnerUps(alternatives, top, (i) => i.brand, 1)[0] ?? top;
  else if (rule === 'cheapest') {
    const priced = alternatives.filter((i) => input.inverterPrices?.[i.id] != null);
    // Stable sort: same price keeps the best-first order.
    inverter = [...priced].sort((x, y) => input.inverterPrices![x.id]! - input.inverterPrices![y.id]!)[0] ?? top;
  }
  const { strings, unstrung } = proposeStrings(arrays, surfaces, panel, inverter, a);
  const inverterRunnerUps = runnerUps(alternatives, inverter, (i) => i.brand);
  const cutoff = 1 - a.batteryDoD;
  const socAt6pm = Math.min(1, cutoff + (sur * a.chargeEfficiency) / batteryKwh);
  const checks = runSafetyChecks({
    supplyPhase: input.supplyPhase,
    panel,
    inverter,
    battery,
    batteryCount,
    strings,
    surfaces,
    totalPanels: prod.panels,
    assumptions: a,
    avoidBrands: input.avoidBrands,
  });
  const nearZero =
    label === 'Near-zero'
      ? nearZeroBill({ productionKwhPerDay: prod.dailyKwh, dayLoadKwh: c.dayKwh, nightLoadKwh: c.nightKwh, batteryKwh, assumptions: a, kWp: prod.kWp })
      : undefined;
  return {
    label,
    targetOffset: nearZero ? offset(prod.monthlyKwh, c.monthlyKwh) : targetOffset,
    panel,
    battery,
    arrays,
    production: prod,
    offset: offset(prod.monthlyKwh, c.monthlyKwh),
    surplusKwh: sur,
    inverter,
    batteryCount,
    batteryKwh,
    batteryFillsOnAverageDay: batteryKwh <= batteryCapBySurplus(sur, a) + 1e-9,
    strings,
    unstrung,
    night: nightCoverage({ capacityKwh: batteryKwh, socAt6pm, nightLoadKwh: c.nightKwh, assumptions: a }),
    socAt6pm,
    brownout: brownoutBackup({ batteryKwh, socAt6pm, inverterKw: inverter.acKw, assumptions: a }),
    checks,
    limitedBySite,
    skippedSurfaces: skipped,
    inverterRunnerUps,
    ...(nearZero ? { nearZero } : {}),
    assumptions: a,
  };
}

/**
 * Doc 07 screen 4: Good (~80%, 1 battery), Better (~100%, battery to surplus), Best (100% + full night +
 * brownout reserve), and (2026-12-06) Near-zero bill: Best's battery with panels added until only the
 * Meralco fixed charges remain (near-zero.ts).
 */
export function sizeOptions(input: SizingInput): DesignOption[] {
  const a = input.assumptions;
  const targets: Record<OptionLabel, number> = {
    Good: a.targetOffsetGood,
    Better: a.targetOffsetBetter,
    Best: a.targetOffsetBest,
    'Near-zero': a.targetOffsetBest,
  };
  return (input.labels ?? OPTION_LABELS).map((label) => buildOption(label, targets[label], input));
}
