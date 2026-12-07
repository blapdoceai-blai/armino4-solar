import { backupLoadKwOf } from './backup.js';
import { protectionChecks } from './protection-checks.js';
import { designDcLimitV, mpptLimits, stringVocCold, summariseMppts } from './strings.js';
import type {
  Assumptions,
  BatterySpec,
  CheckResult,
  InverterSpec,
  PanelSpec,
  StringDef,
  Surface,
  SupplyPhase,
} from './types.js';

export interface CheckInput {
  supplyPhase: SupplyPhase;
  panel: PanelSpec;
  inverter: InverterSpec;
  battery?: BatterySpec;
  batteryCount?: number;
  strings: StringDef[];
  surfaces: Surface[];
  totalPanels: number;
  assumptions: Assumptions;
  /** Brands to flag (doc 03 "avoid or verify"). */
  avoidBrands?: string[];
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Default essential load when a saved design predates the field (kW). */
const DEFAULT_BACKUP_LOAD_KW = 3;

/**
 * Essential-loads backup (Billy 2026-11-30: a separate backup panel; the 100 A main stays on the grid).
 * The inverter's backup output and the batteries' discharge current must both carry the backup load.
 */
/** The battery's nominal voltage is inside the inverter's battery range (e.g. a 24 V inverter takes 20–30 V only). */
export function batteryVoltageFits(inv: InverterSpec, b: BatterySpec): boolean {
  if (!inv.batteryVoltageRangeV) return true;
  const [lo, hi] = inv.batteryVoltageRangeV;
  return b.nominalV >= lo && b.nominalV <= hi;
}

/** "24 V" for a 20–30 V inverter input, "48 V" for 40–60 V, else the range. */
export function batteryInputLabel(inv: InverterSpec): string {
  if (!inv.batteryVoltageRangeV) return inv.batteryClass === 'HV' ? 'high-voltage' : '48 V';
  const [lo, hi] = inv.batteryVoltageRangeV;
  return hi <= 32 && lo >= 18 ? '24 V' : hi <= 70 && lo >= 36 ? '48 V' : `${lo}–${hi} V`;
}

export function backupChecks(inv: InverterSpec, a: Assumptions, battery?: BatterySpec, batteryCount = 0): CheckResult[] {
  const load = backupLoadKwOf({ backupLoadKw: a.backupLoadKw ?? DEFAULT_BACKUP_LOAD_KW, backupLoads: a.backupLoads });
  const out: CheckResult[] = [];
  if (!inv.batteryClass) return out;
  if (load > inv.acKw) {
    out.push({ code: 'BACKUP_INVERTER', status: 'fail', value: load, limit: inv.acKw, message: `Backup load ${r1(load)} kW is more than ${inv.model} can supply (${inv.acKw} kW). Move loads off the backup panel or use a bigger inverter.` });
  } else if (load > 0.8 * inv.acKw) {
    out.push({ code: 'BACKUP_INVERTER', status: 'warn', value: load, limit: r1(0.8 * inv.acKw), message: `Backup load ${r1(load)} kW is over 80% of ${inv.acKw} kW. Motor starts (aircon, pump, ref) may trip the backup output.` });
  } else {
    out.push({ code: 'BACKUP_INVERTER', status: 'pass', value: load, limit: inv.acKw, message: `${inv.model} can carry the ${r1(load)} kW backup load.` });
  }
  if (battery && batteryCount > 0 && battery.maxDischargeA) {
    const kw = r1((battery.nominalV * battery.maxDischargeA * batteryCount) / 1000);
    out.push(
      load > kw
        ? { code: 'BACKUP_BATTERY', status: 'fail', value: load, limit: kw, message: `${batteryCount} × ${battery.model} can discharge ${kw} kW, less than the ${r1(load)} kW backup load.` }
        : { code: 'BACKUP_BATTERY', status: 'pass', value: load, limit: kw, message: `Batteries can discharge ${kw} kW for the ${r1(load)} kW backup load.` },
    );
  }
  return out;
}

/**
 * Doc 02 §4–6 and project rule 1. Every design must run these.
 * `fail` blocks the quote until fixed or overridden by an engineer with a reason.
 */
export function runSafetyChecks(c: CheckInput): CheckResult[] {
  const { panel, inverter: inv, assumptions: a } = c;
  const out: CheckResult[] = [];
  const push = (r: CheckResult) => out.push(r);

  // Phase
  push(
    inv.phase === c.supplyPhase
      ? { code: 'PHASE', status: 'pass', value: inv.phase, limit: c.supplyPhase, message: `Inverter is ${inv.phase}-phase, matches supply.` }
      : {
          code: 'PHASE',
          status: 'fail',
          value: inv.phase,
          limit: c.supplyPhase,
          message: `${inv.model} is ${inv.phase}-phase but the supply is ${c.supplyPhase}-phase.`,
        },
  );

  // Battery class / voltage / compatibility
  if (c.battery) {
    const b = c.battery;
    const bClass = b.nominalV <= 60 ? 'LV' : 'HV';
    if (!inv.batteryClass) {
      push({ code: 'BATTERY_CLASS', status: 'fail', value: bClass, limit: 'none', message: `${inv.model} is grid-tie only — it cannot run a battery.` });
    } else if (inv.batteryClass !== bClass) {
      push({
        code: 'BATTERY_CLASS',
        status: 'fail',
        value: `${bClass} (${b.nominalV} V)`,
        limit: inv.batteryClass,
        message: `${inv.model} needs a ${inv.batteryClass} battery; ${b.model} is ${bClass} ${b.nominalV} V.`,
      });
    } else if (!batteryVoltageFits(inv, b)) {
      push({
        code: 'BATTERY_CLASS',
        status: 'fail',
        value: `${b.nominalV} V`,
        limit: batteryInputLabel(inv),
        message: `${inv.model} needs a ${batteryInputLabel(inv)} battery; ${b.model} is ${b.nominalV} V.`,
      });
    } else {
      push({ code: 'BATTERY_CLASS', status: 'pass', value: `${bClass} (${b.nominalV} V)`, limit: inv.batteryClass, message: `Battery voltage class matches (${bClass}).` });
    }
    if (inv.batteryVoltageRangeV) {
      const [lo, hi] = inv.batteryVoltageRangeV;
      const ok = b.nominalV >= lo && b.nominalV <= hi;
      push({
        code: 'BATTERY_VOLTAGE',
        status: ok ? 'pass' : 'fail',
        value: b.nominalV,
        limit: `${lo}–${hi} V`,
        message: ok
          ? `Battery ${b.nominalV} V is inside the inverter's battery range.`
          : `${inv.model} takes a ${batteryInputLabel(inv)} battery (${lo}–${hi} V); ${b.model} is ${b.nominalV} V. Pick a ${batteryInputLabel(inv)} battery or another inverter.`,
      });
    }
    const listed = inv.compatibleBatteryIds.includes(b.id);
    const claimed = !listed && (b.inverterBrandsListed ?? []).some((x) => x.toLowerCase() === inv.brand.toLowerCase());
    push({
      code: 'BATTERY_COMPAT',
      status: listed ? 'pass' : claimed ? 'warn' : 'fail',
      value: b.model,
      limit: 'inverter compatibility list',
      message: listed
        ? `${b.model} is on the ${inv.model} compatibility list.`
        : claimed
          ? b.brand.toLowerCase() === inv.brand.toLowerCase()
            ? `${b.model} and the ${inv.model} are both ${inv.brand}, but this battery is not yet confirmed on ${inv.brand}'s compatibility list for this inverter — confirm in writing before installing.`
            : `${b.brand}'s datasheet lists ${inv.brand} as compatible, but ${b.model} is not yet confirmed on ${inv.brand}'s own list for the ${inv.model} — confirm in writing before installing.`
          : `${b.model} is not confirmed on the ${inv.model} compatibility list — get written confirmation${(c.batteryCount ?? 1) > 1 ? ` for ${c.batteryCount} in parallel` : ''}.`,
    });
    if (!b.knownBrand) push({ code: 'BRAND_BATTERY', status: 'warn', value: b.brand, message: `Battery brand ${b.brand} is unknown — verify PH warranty support.` });
  }

  // Brand flags
  const avoid = (c.avoidBrands ?? []).map((x) => x.toLowerCase());
  if (avoid.includes(panel.brand.toLowerCase()))
    push({ code: 'BRAND_PANEL', status: 'fail', value: panel.brand, message: `${panel.brand} is on the avoid list — don't use for client systems.` });
  else if (!panel.tier1)
    push({ code: 'BRAND_PANEL', status: 'warn', value: panel.brand, message: `${panel.brand} ${panel.model} is not marked BNEF Tier 1 — verify.` });
  else push({ code: 'BRAND_PANEL', status: 'pass', value: panel.brand, message: `${panel.brand} is BNEF Tier 1.` });
  if (!inv.tier1OrKnownBrand) push({ code: 'BRAND_INVERTER', status: 'warn', value: inv.brand, message: `Inverter brand ${inv.brand} is unknown — verify PH warranty support.` });

  // Specs read automatically from a datasheet (or a best reading) that nobody has checked yet (2026-12-04).
  // The other checks run on them, so a misread Voc or MPPT range could pass a string that is unsafe.
  const unchecked = [
    panel.specsUnverified ? `panel ${panel.model}` : null,
    inv.specsUnverified ? `inverter ${inv.model}` : null,
    c.battery?.specsUnverified ? `battery ${c.battery.model}` : null,
  ].filter((x): x is string => !!x);
  if (unchecked.length)
    push({
      code: 'SPECS_UNVERIFIED',
      status: 'warn',
      value: unchecked.length,
      message: `Specs not checked against the datasheet yet: ${unchecked.join('; ')}. The safety checks use them as read, so have them checked before this goes to the client.`,
    });

  // PV-to-inverter
  const kwp = (c.totalPanels * panel.watts) / 1000;
  push({
    code: 'PV_MAX_INPUT',
    status: kwp <= inv.maxPvKwp ? 'pass' : 'fail',
    value: r1(kwp),
    limit: inv.maxPvKwp,
    message: `PV ${r1(kwp)} kWp vs inverter max ${inv.maxPvKwp} kWp (ratio ${(kwp / inv.acKw).toFixed(2)}×).`,
  });

  // All panels strung?
  const strung = c.strings.reduce((s, x) => s + x.series, 0);
  if (strung !== c.totalPanels)
    push({ code: 'STRINGS_COMPLETE', status: 'fail', value: strung, limit: c.totalPanels, message: `${c.totalPanels - strung} panel(s) not on any string.` });

  // Per-string / per-MPPT
  const limitV = designDcLimitV(inv);
  for (const m of summariseMppts(c.strings, panel, a)) {
    if (m.mppt > inv.mpptCount)
      push({ code: 'MPPT_EXISTS', status: 'fail', value: m.mppt, limit: inv.mpptCount, message: `MPPT ${m.mppt} does not exist on ${inv.model}.` });

    push({
      code: `VOC_COLD_MPPT${m.mppt}`,
      status: m.vocColdV < limitV ? 'pass' : 'fail',
      value: r1(m.vocColdV),
      limit: limitV,
      message: `MPPT ${m.mppt}: cold Voc ${r1(m.vocColdV)} V vs limit ${limitV} V${inv.standbyDcV ? ' (standby threshold)' : ''}.`,
    });
    const vmpMinNeeded = inv.mpptRangeV[0] * (1 + a.mpptMinMargin);
    push({
      code: `VMP_HOT_MPPT${m.mppt}`,
      status: m.vmpHotV >= vmpMinNeeded ? 'pass' : m.vmpHotV >= inv.mpptRangeV[0] ? 'warn' : 'fail',
      value: r1(m.vmpHotV),
      limit: `${inv.mpptRangeV[0]}–${inv.mpptRangeV[1]} V`,
      message: `MPPT ${m.mppt}: hot Vmp ${r1(m.vmpHotV)} V vs MPPT window ${inv.mpptRangeV[0]}–${inv.mpptRangeV[1]} V.`,
    });
    const maxVmpStc = Math.max(...m.strings.map((s) => s.series * panel.vmpV));
    if (maxVmpStc > inv.mpptRangeV[1])
      push({ code: `VMP_HIGH_MPPT${m.mppt}`, status: 'fail', value: r1(maxVmpStc), limit: inv.mpptRangeV[1], message: `MPPT ${m.mppt}: Vmp ${r1(maxVmpStc)} V above MPPT max.` });

    const lim = mpptLimits(inv, m.mppt);
    push({
      code: `ISC_MPPT${m.mppt}`,
      status: m.iscTotalA <= lim.maxIscA ? 'pass' : 'fail',
      value: r1(m.iscTotalA),
      limit: lim.maxIscA,
      message: `MPPT ${m.mppt}: ${m.strings.length} string(s), Isc ${r1(m.iscTotalA)} A vs max ${lim.maxIscA} A.`,
    });
    push({
      code: `IMP_MPPT${m.mppt}`,
      status: m.impTotalA <= lim.maxInputCurrentA ? 'pass' : 'warn',
      value: r1(m.impTotalA),
      limit: lim.maxInputCurrentA,
      message: `MPPT ${m.mppt}: operating current ${r1(m.impTotalA)} A vs max input ${lim.maxInputCurrentA} A${m.impTotalA > lim.maxInputCurrentA ? ' (clipped)' : ''}.`,
    });
    for (const p of m.perInput) {
      if (p.input > lim.inputs)
        push({ code: `INPUT_EXISTS_MPPT${m.mppt}`, status: 'fail', value: p.input, limit: lim.inputs, message: `MPPT ${m.mppt} has only ${lim.inputs} input(s).` });
      if (inv.maxInputCurrentPerInputA != null && p.impA > inv.maxInputCurrentPerInputA)
        push({
          code: `INPUT_CURRENT_MPPT${m.mppt}_IN${p.input}`,
          status: 'fail',
          value: r1(p.impA),
          limit: inv.maxInputCurrentPerInputA,
          message: `MPPT ${m.mppt} input ${p.input}: ${p.strings} strings paralleled = ${r1(p.impA)} A on a ${inv.maxInputCurrentPerInputA} A input — put each string on its own input.`,
        });
    }
    const lengths = new Set(m.strings.map((s) => s.series));
    if (m.strings.length > 1 && lengths.size > 1)
      push({ code: `PARALLEL_LENGTH_MPPT${m.mppt}`, status: 'fail', value: [...lengths].join('/'), message: `MPPT ${m.mppt}: parallel strings have different lengths.` });
    const surf = m.surfaceIds.map((id) => c.surfaces.find((s) => s.id === id)).filter((x): x is Surface => !!x);
    const names = m.surfaceIds.map((id) => c.surfaces.find((s) => s.id === id)?.name ?? id);
    const known = new Set(surf.filter((s) => s.direction !== 'unknown').map((s) => s.direction));
    const factors = new Set(surf.map((s) => s.orientationFactor));
    const groups = new Set(surf.map((s) => s.orientationGroup));
    const sameGroup = surf.length > 1 && groups.size === 1 && !groups.has(undefined);
    if (known.size > 1 || factors.size > 1)
      push({
        code: `ORIENTATION_MPPT${m.mppt}`,
        status: 'fail',
        value: names.join(' + '),
        message: `MPPT ${m.mppt} mixes surfaces with different orientation (${names.join(', ')}). Doc 02: different directions → different MPPTs.`,
      });
    else if (sameGroup)
      push({
        code: `ORIENTATION_MPPT${m.mppt}`,
        status: 'pass',
        value: names.join(' + '),
        message: `MPPT ${m.mppt} shares ${names.join(', ')}, confirmed same azimuth and tilt.`,
      });
    else if (surf.length > 1 && surf.some((s) => s.direction === 'unknown'))
      push({
        code: `ORIENTATION_MPPT${m.mppt}`,
        status: 'warn',
        value: names.join(' + '),
        message: `MPPT ${m.mppt} shares ${names.join(', ')} — confirm they face the same direction.`,
      });
  }

  // Never series everything
  const longest = Math.max(0, ...c.strings.map((s) => s.series));
  if (longest > 0 && stringVocCold(longest, panel, a) >= limitV)
    push({ code: 'STRING_TOO_LONG', status: 'fail', value: longest, message: `A ${longest}-panel string exceeds the inverter DC limit.` });


  // Essential-loads backup
  for (const r of backupChecks(inv, a, c.battery, c.batteryCount)) push(r);

  // Protection sizing from datasheet currents (doc 02 §5, §11 PV-06, AC-01, AC-02, BT-01, BT-02)
  for (const r of protectionChecks({ panel, inverter: inv, battery: c.battery, batteryCount: c.batteryCount, strings: c.strings })) push(r);
  return out;
}

export function blockingFailures(results: CheckResult[]): CheckResult[] {
  return results.filter((r) => r.status === 'fail');
}
