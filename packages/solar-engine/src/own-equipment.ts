/**
 * "Check the client's own equipment" (Billy 13 Dec 2026). An installer who can't get the recommended brands types the
 * panel, inverter and battery they actually have; the app runs the client's design again with them and says, in
 * plain words, whether the combination works, and the closest fix when it doesn't.
 *
 * Same sizing and safety checks as every design (project rule 1): nothing here is checked differently. The verdict
 * only sorts the checks into what the installer must do:
 *   no       a red check that equipment can't get around (wrong phase, 24 V inverter on a 48 V battery, too many panels
 *            for the inverter, strings over the DC limit ...). The closest fix is named.
 *   confirm  works on the numbers, but something is not proven: the battery is not on the inverter maker's list
 *            (yellow "confirm with the maker", never green), specs typed or read but not checked, unknown brand.
 *   changes  works, but the design changes against the app's own: fewer panels, lower bill cover, other battery count.
 *   works    every check passes with this equipment.
 */
import { type ProjectInput, computeProject, withCompatibility } from './project.js';
import { batteryInputLabel, batteryVoltageFits } from './checks.js';
import { designDcLimitV, maxSeries, minSeries, totalInputs } from './strings.js';
import type { DesignOption, OptionEquipment, OptionLabel } from './sizing.js';
import type { BatterySpec, CheckResult, InverterSpec, PanelSpec, StringDef } from './types.js';

export type OwnVerdict = 'works' | 'changes' | 'confirm' | 'no';

export interface OwnFix {
  kind: 'panel' | 'inverter' | 'battery';
  /** Engine id, for a "Use" button. */
  id: string;
  name: string;
}

export interface OwnFinding {
  level: 'ok' | 'warn' | 'fail';
  text: string;
  /** What to do about it, in plain words. */
  fix?: string;
  /** A listed product that fixes it. */
  use?: OwnFix;
}

export interface OwnEquipmentResult {
  verdict: OwnVerdict;
  headline: string;
  findings: OwnFinding[];
  /** The option designed with the installer's equipment. */
  option: DesignOption;
  /** The same option with the app's own equipment, to compare against. */
  appOption: DesignOption;
  /** Panels per string this panel can have on this inverter: cold Voc and hot Vmp limits. */
  stringRange: { min: number; max: number; dcLimitV: number; mpptMinV: number };
  /** How the panels are wired on this inverter, e.g. "MPPT 1: 8 + 8 · MPPT 2: 6". */
  wiring: string;
}

export interface OwnEquipmentInput {
  /** The client's job exactly as the design runs it (perOption = the app's equipment per option). */
  job: ProjectInput;
  /** Which option to check (the selected one). */
  label: OptionLabel;
  /** The installer's equipment; anything left out stays as the app picked it. */
  own: { panel?: PanelSpec; inverter?: InverterSpec; battery?: BatterySpec };
  /** Every battery the app knows, to name one that is on the inverter's list. */
  batteries?: BatterySpec[];
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const name = (x: { brand: string; model: string }) => (x.model.toLowerCase().startsWith(x.brand.toLowerCase()) ? x.model : `${x.brand} ${x.model}`);

/** "MPPT 1: 8 + 8 · MPPT 2: 6" (one number per string, its panels in series). */
export function ownWiringText(strings: StringDef[]): string {
  const by = new Map<number, number[]>();
  for (const s of strings) by.set(s.mppt, [...(by.get(s.mppt) ?? []), s.series]);
  return [...by.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([m, xs]) => `MPPT ${m}: ${xs.join(' + ')}`)
    .join(' · ');
}

/** Checks that equipment decides; the rest (roof directions, mounting) are the same whatever is bought. */
const INVERTER_CODES = /^(PHASE|PV_MAX_INPUT|STRINGS_COMPLETE|MPPT_EXISTS|VOC_COLD|VMP_HOT|VMP_HIGH|ISC_MPPT|IMP_MPPT|INPUT_EXISTS|INPUT_CURRENT|STRING_TOO_LONG|BACKUP_INVERTER)/;
const BATTERY_CODES = /^(BATTERY_CLASS|BATTERY_VOLTAGE|BACKUP_BATTERY)$/;

function runOption(job: ProjectInput, label: OptionLabel, eq?: OptionEquipment): DesignOption {
  const perOption = eq ? { ...job.perOption, [label]: eq } : job.perOption;
  const r = computeProject({ ...job, labels: [label], ...(perOption ? { perOption } : {}) });
  const o = r.options[0]?.option;
  if (!o) throw new Error(`No ${label} option`);
  return o;
}

const fails = (o: DesignOption) => o.checks.filter((c) => c.status === 'fail');

export function checkOwnEquipment(input: OwnEquipmentInput): OwnEquipmentResult {
  const { label, own } = input;
  // The installer's inverter must be one sizing can pick, even if it is not in the job's list.
  const inverters = own.inverter && !input.job.inverters.some((x) => x.id === own.inverter!.id) ? [...input.job.inverters, own.inverter] : input.job.inverters;
  const job: ProjectInput = { ...input.job, inverters };
  const base = job.perOption?.[label] ?? {};
  const appOption = runOption(job, label);
  const panel = own.panel ?? appOption.panel;
  const battery = own.battery ?? appOption.battery;
  const ownEq: OptionEquipment = {
    ...base,
    panel,
    battery,
    // No inverter typed: the app picks the one that suits this panel and battery, as in any design.
    inverterId: own.inverter?.id ?? base.inverterId,
  };
  const option = runOption(job, label, ownEq);
  const inv = option.inverter;
  const a = job.assumptions;
  const findings: OwnFinding[] = [];
  const failed = fails(option);
  const statusOf = (code: string) => option.checks.find((c) => c.code === code)?.status;

  // The closest fix for an inverter problem: the inverter the app picks for this panel and battery.
  let invFix: OwnFix | undefined;
  const kwpDown = option.production.kWp < appOption.production.kWp * 0.95;
  const offsetDown = option.offset < appOption.offset - 0.03;
  const invProblem = failed.some((c) => INVERTER_CODES.test(c.code)) || kwpDown || offsetDown;
  if (invProblem && own.inverter) {
    // The installer can get this brand: a bigger one of the same brand first (smallest that works), else the app's pick.
    const works = (o: DesignOption) => !fails(o).some((c) => c.code !== 'BATTERY_COMPAT') && o.production.kWp >= appOption.production.kWp * 0.95;
    const sameBrand = inverters
      .filter((x) => x.id !== inv.id && x.brand.toLowerCase() === inv.brand.toLowerCase() && x.phase === job.supplyPhase && x.batteryClass === inv.batteryClass)
      .sort((x, y) => x.acKw - y.acKw || (x.specsUnverified ? 1 : 0) - (y.specsUnverified ? 1 : 0));
    for (const x of sameBrand) {
      try {
        if (works(runOption(job, label, { ...base, panel, battery, inverterId: x.id }))) {
          invFix = { kind: 'inverter', id: x.id, name: name(x) };
          break;
        }
      } catch {
        /* try the next */
      }
    }
    if (!invFix) {
      try {
        const auto = runOption(job, label, { ...base, panel, battery, inverterId: undefined, inverterRule: 'top' });
        if (auto.inverter.id !== inv.id && works(auto)) invFix = { kind: 'inverter', id: auto.inverter.id, name: name(auto.inverter) };
      } catch {
        /* no suitable inverter in the list */
      }
    }
  }
  // A battery on this inverter's list (or one the battery maker says fits), for a battery problem.
  const listedBattery = (() => {
    const invC = withCompatibility([inv], job.compatibility)[0]!;
    const fitsV = (b: BatterySpec) => (b.nominalV <= 60 ? 'LV' : 'HV') === invC.batteryClass && batteryVoltageFits(invC, b);
    const all = input.batteries ?? [];
    const onList = all.find((b) => b.id !== battery.id && invC.compatibleBatteryIds.includes(b.id) && fitsV(b));
    return onList ? ({ kind: 'battery', id: onList.id, name: name(onList) } as OwnFix) : undefined;
  })();

  // 1. Red: equipment that does not work together.
  const seen = new Set<string>();
  for (const c of failed) {
    if (c.code === 'BATTERY_COMPAT') continue;
    const group = c.code.replace(/_MPPT\d+.*$/, '');
    if (seen.has(group) && /MPPT\d/.test(c.code)) continue;
    seen.add(group);
    findings.push(failFinding(c, { inv, battery, panel, invFix, listedBattery, panels: option.production.panels, a }));
  }

  // 2. Battery compatibility: on the list = green; not on it (but the voltage fits) = yellow, confirm with the maker.
  const compat = option.checks.find((c) => c.code === 'BATTERY_COMPAT');
  const classOk = statusOf('BATTERY_CLASS') !== 'fail' && statusOf('BATTERY_VOLTAGE') !== 'fail';
  if (compat && classOk) {
    if (compat.status === 'pass') findings.push({ level: 'ok', text: `${name(battery)} is on ${inv.brand}'s compatibility list for the ${name(inv)}.` });
    else
      findings.push({
        level: 'warn',
        text:
          compat.status === 'warn'
            ? `${compat.message}`
            : `${name(battery)} is the right voltage for the ${name(inv)} (${batteryInputLabel(inv)}), but it is not on ${inv.brand}'s compatibility list in the app.`,
        fix: `Ask ${inv.brand} or the supplier to confirm in writing that this battery talks to this inverter (BMS over CAN or RS485).${
          compat.status === 'fail' ? ' Until then the design shows a red battery check that an engineer can override with the reason.' : ''
        }`,
        ...(listedBattery ? { use: listedBattery } : {}),
      });
  }

  // 3. Yellow: specs nobody has checked, unknown brands.
  for (const code of ['SPECS_UNVERIFIED', 'BRAND_PANEL', 'BRAND_INVERTER', 'BRAND_BATTERY']) {
    const c = option.checks.find((x) => x.code === code && x.status === 'warn');
    if (c)
      findings.push({
        level: 'warn',
        text: c.message,
        fix: code === 'SPECS_UNVERIFIED' ? 'Add its datasheet so the values can be checked.' : 'Check that the brand has a Philippine distributor and warranty support.',
      });
  }
  // Other yellow checks this equipment brings that the app's design doesn't have (e.g. hot Vmp close to the MPPT minimum).
  const appWarn = new Set(appOption.checks.filter((c) => c.status === 'warn').map((c) => c.code));
  for (const c of option.checks)
    if (c.status === 'warn' && !appWarn.has(c.code) && !/^(SPECS_UNVERIFIED|BRAND_|BATTERY_COMPAT)/.test(c.code)) findings.push({ level: 'warn', text: c.message });

  // 4. What changes against the app's design.
  const changes: OwnFinding[] = [];
  if (!failed.length && (kwpDown || offsetDown)) {
    const inputs = totalInputs(inv);
    const short = option.skippedSurfaces.filter((x) => x.reasons.includes('too-short'));
    const surfaceName = (id: string) => job.surfaces.find((x) => x.id === id)?.name ?? id;
    const why = short.length
      ? ` ${short.map((x) => surfaceName(x.surfaceId)).join(', ')} ${short.length === 1 ? 'has' : 'have'} too few panels for a string on this inverter: it needs at least ${short[0]!.minSeries} in series to stay above its ${short[0]!.mpptMinV} V MPPT minimum on a hot day.`
      : own.inverter && option.strings.length >= inputs
        ? ` The ${name(inv)} has ${inputs} string input${inputs === 1 ? '' : 's'}, all used.`
        : option.skippedSurfaces.length
          ? ' The inverter has no free MPPT input left for some surfaces.'
          : '';
    changes.push({
      level: 'warn',
      text: `Smaller system: ${option.production.panels} panels, ${r1(option.production.kWp)} kWp, about ${pct(option.offset)} of the bill (the app's design: ${appOption.production.panels} panels, ${r1(appOption.production.kWp)} kWp, ${pct(appOption.offset)}).${why}`,
      ...(invFix ? { fix: `For the full design use the ${invFix.name}, or accept the smaller system.`, use: invFix } : {}),
    });
  }
  if (!own.inverter && option.inverter.id !== appOption.inverter.id)
    changes.push({ level: 'ok', text: `Inverter: ${name(option.inverter)} suits this equipment (the app's design: ${name(appOption.inverter)}).` });
  if (option.batteryCount !== appOption.batteryCount || option.battery.id !== appOption.battery.id)
    changes.push({
      level: 'ok',
      text: `Battery: ${option.batteryCount} × ${name(option.battery)} = ${r1(option.batteryKwh)} kWh (the app's design: ${appOption.batteryCount} × ${r1(appOption.battery.kwh)} kWh = ${r1(appOption.batteryKwh)} kWh).`,
    });
  if (option.production.panels !== appOption.production.panels && !kwpDown && !offsetDown && !failed.length)
    changes.push({ level: 'ok', text: `${option.production.panels} panels of ${panel.watts} W = ${r1(option.production.kWp)} kWp, about ${pct(option.offset)} of the bill.` });
  findings.push(...changes);

  // 5. Wiring: the string range this panel has on this inverter.
  const range = { min: minSeries(panel, inv, a), max: maxSeries(panel, inv, a), dcLimitV: designDcLimitV(inv), mpptMinV: inv.mpptRangeV[0] };
  const wiring = ownWiringText(option.strings);
  if (!failed.length)
    findings.push({
      level: 'ok',
      text: `Strings: ${wiring}. On this inverter a string of ${panel.watts} W panels can be ${range.min} to ${range.max} panels long (cold Voc under ${range.dcLimitV} V, hot Vmp above ${range.mpptMinV} V).`,
    });

  const hasFail = findings.some((f) => f.level === 'fail');
  const hasWarn = findings.some((f) => f.level === 'warn' && !changes.includes(f));
  const verdict: OwnVerdict = hasFail ? 'no' : hasWarn ? 'confirm' : changes.some((f) => f.level === 'warn') || option.production.panels !== appOption.production.panels ? 'changes' : 'works';
  const combo = [own.panel && 'panel', own.inverter && 'inverter', own.battery && 'battery'].filter(Boolean).join(', ');
  const headline =
    verdict === 'no'
      ? `Does not work for this design: ${findings.filter((f) => f.level === 'fail').length} problem${findings.filter((f) => f.level === 'fail').length === 1 ? '' : 's'} to fix.`
      : verdict === 'confirm'
        ? `Works on the numbers, but confirm the points in yellow before you buy.`
        : verdict === 'changes'
          ? `Works, with changes to the design (see below).`
          : `Works: every safety check passes with this ${combo || 'equipment'}.`;
  return { verdict, headline, findings, option, appOption, stringRange: range, wiring };
}

function failFinding(
  c: CheckResult,
  x: {
    inv: InverterSpec;
    battery: BatterySpec;
    panel: PanelSpec;
    invFix?: OwnFix;
    listedBattery?: OwnFix;
    panels: number;
    a: ProjectInput['assumptions'];
  },
): OwnFinding {
  const { inv, panel, invFix } = x;
  const useInv = invFix ? { use: invFix } : {};
  const otherInv = invFix ? `Use the ${invFix.name} instead.` : 'Pick another inverter.';
  if (c.code === 'PV_MAX_INPUT') {
    const most = Math.floor((inv.maxPvKwp * 1000) / panel.watts + 1e-9);
    return {
      level: 'fail',
      text: `Too many panels for the ${name(inv)}: the design needs ${x.panels} × ${panel.watts} W = ${r1((x.panels * panel.watts) / 1000)} kWp, the inverter takes at most ${inv.maxPvKwp} kWp (${most} panels).`,
      fix: `${otherInv} Or cut the design to ${most} panels (Max panels on the roof), which covers less of the bill.`,
      ...useInv,
    };
  }
  if (c.code === 'PHASE') return { level: 'fail', text: c.message, fix: otherInv, ...useInv };
  if (BATTERY_CODES.test(c.code) && c.code !== 'BACKUP_BATTERY')
    return {
      level: 'fail',
      text: c.message,
      fix: x.listedBattery ? `Use a battery this inverter takes, e.g. the ${x.listedBattery.name}, or another inverter.` : `Use a ${batteryInputLabel(inv)} battery, or another inverter.`,
      ...(x.listedBattery ? { use: x.listedBattery } : useInv),
    };
  if (c.code === 'BACKUP_BATTERY') return { level: 'fail', text: c.message, fix: 'Add a battery, or move loads off the backup panel.' };
  if (c.code === 'BACKUP_INVERTER') return { level: 'fail', text: c.message, fix: `Move loads off the backup panel, or ${otherInv.charAt(0).toLowerCase()}${otherInv.slice(1)}`, ...useInv };
  if (c.code === 'BRAND_PANEL') return { level: 'fail', text: c.message, fix: 'Use another panel brand.' };
  if (/^(VOC_COLD|STRING_TOO_LONG|VMP_HIGH)/.test(c.code))
    return { level: 'fail', text: `${c.message} The panels' voltage in series is too high for this inverter.`, fix: otherInv, ...useInv };
  if (/^(STRINGS_COMPLETE|VMP_HOT|MPPT_EXISTS|INPUT_EXISTS)/.test(c.code))
    return { level: 'fail', text: `${c.message} This inverter can't string all the panels the design needs.`, fix: otherInv, ...useInv };
  if (/^(ISC_MPPT|INPUT_CURRENT)/.test(c.code)) return { level: 'fail', text: `${c.message} The panels' current is too high for one input.`, fix: otherInv, ...useInv };
  return { level: 'fail', text: c.message, ...(INVERTER_CODES.test(c.code) ? { fix: otherInv, ...useInv } : {}) };
}
