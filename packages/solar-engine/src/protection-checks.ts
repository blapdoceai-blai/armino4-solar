/**
 * Protection and conductor checks (doc 02 §5 and §11): sizes come from the datasheet currents, never
 * from fixed sizes. Codes carry the Safety & Compliance Matrix ID first (PV-06, AC-01, AC-02, BT-01, BT-02).
 *
 * The matrix (Reference_Files/ARMINO4_Safety_Compliance_Matrix.xlsx) is not on file yet, so the exact
 * formulas, severities and PEC table references must be checked against it and approved by a PEE
 * before Phase 1 is sold (doc 07 safety gate).
 */
import { acProtection, batteryProtection, inverterCurrents } from './bom-builder.js';
import { summariseMppts } from './strings.js';
import { DEFAULT_ASSUMPTIONS } from './assumptions.js';
import type { BatterySpec, CheckResult, InverterSpec, PanelSpec, StringDef } from './types.js';

export interface ProtectionInput {
  panel: PanelSpec;
  inverter: InverterSpec;
  battery?: BatterySpec;
  batteryCount?: number;
  strings: StringDef[];
}

const r1 = (x: number) => Math.round(x * 10) / 10;

export function protectionChecks(c: ProtectionInput): CheckResult[] {
  const out: CheckResult[] = [];
  const { panel, inverter: inv } = c;

  // PV-06 string fuse: needed with 3+ strings in parallel on one MPPT; rating ≥ 1.56 × Isc and ≤ module max series fuse.
  const needFuseA = 1.56 * panel.iscA;
  for (const m of summariseMppts(c.strings, panel, DEFAULT_ASSUMPTIONS)) {
    const parallel = m.strings.length;
    const maxFuse = panel.maxSeriesFuseA;
    if (maxFuse == null) {
      out.push({ code: `PV06_STRING_FUSE_MPPT${m.mppt}`, status: 'warn', value: r1(needFuseA), message: `MPPT ${m.mppt}: module max series fuse not on file; string fuse ≥ ${r1(needFuseA)} A (1.56 × Isc) cannot be checked against it.` });
      continue;
    }
    const ok = needFuseA <= maxFuse;
    out.push({
      code: `PV06_STRING_FUSE_MPPT${m.mppt}`,
      status: ok ? 'pass' : parallel >= 3 ? 'fail' : 'warn',
      value: r1(needFuseA),
      limit: maxFuse,
      message: ok
        ? `MPPT ${m.mppt}: ${parallel} string(s); gPV fuse ≥ ${r1(needFuseA)} A and ≤ ${maxFuse} A module max series fuse${parallel >= 3 ? ' (required)' : ' (not required for 1–2 strings, used as practice)'}.`
        : `MPPT ${m.mppt}: 1.56 × Isc = ${r1(needFuseA)} A is above the module max series fuse ${maxFuse} A — no fuse size fits.`,
    });
  }

  // AC-01 / AC-02: inverter grid and load ports.
  const cur = inverterCurrents(inv);
  const ac = acProtection(inv);
  const acKnown = cur.maxAcOutputA != null || cur.maxAcInputA != null;
  out.push({
    code: 'AC01_AC_BREAKER',
    status: !acKnown ? 'warn' : ac.breakerA < ac.needA - 1e-9 ? 'fail' : 'pass',
    value: ac.breakerA,
    limit: r1(ac.needA),
    message: acKnown
      ? `AC breaker ${ac.breakerA} A ≥ 1.25 × ${r1(ac.currentA)} A = ${r1(ac.needA)} A (datasheet max AC current).`
      : `AC breaker ${ac.breakerA} A estimated from ${inv.acKw} kW ÷ 230 V — enter the datasheet max AC input/output current.`,
  });
  out.push({
    code: 'AC02_AC_CONDUCTOR',
    status: ac.wireA >= ac.breakerA ? 'pass' : 'fail',
    value: `${ac.mm2} mm² (${ac.wireA} A)`,
    limit: ac.breakerA,
    message:
      ac.wireA >= ac.breakerA
        ? `THHN ${ac.mm2} mm² copper, ${ac.wireA} A at 75 °C, protects under the ${ac.breakerA} A breaker. Apply temperature and conduit-fill derating per PEC for the actual run.`
        : `THHN ${ac.mm2} mm² (${ac.wireA} A) is below the ${ac.breakerA} A breaker — use a larger conductor.`,
  });

  // BT-01 / BT-02: battery circuit.
  if (c.battery && inv.batteryClass) {
    const bp = batteryProtection(inv, c.battery, c.batteryCount ?? 1);
    const portKnown = cur.maxBatteryCurrentA != null;
    out.push({
      code: 'BT01_BATTERY_CABLE',
      status: !portKnown ? 'warn' : bp.cableA >= bp.needA - 1e-9 ? 'pass' : 'fail',
      value: `${bp.mm2} mm² (${bp.cableA} A)`,
      limit: r1(bp.needA),
      message: portKnown
        ? `Battery cable ${bp.mm2} mm² flexible copper (${bp.cableA} A) ≥ 1.25 × ${r1(bp.currentA)} A = ${r1(bp.needA)} A; keep < 2 m and equal lengths.`
        : `Battery port current not on file; cable sized from ${inv.acKw} kW ÷ 48 V — enter the datasheet max charge/discharge current.`,
    });
    const isc = c.battery.shortCircuitA;
    out.push({
      code: 'BT02_BATTERY_OCPD',
      status: isc == null ? 'warn' : 'pass',
      value: `${bp.mccbA} A DC MCCB / ${bp.fuseA} A class T per battery`,
      limit: isc ?? 'battery Isc not on file',
      message:
        isc == null
          ? `DC breaker ${bp.mccbA} A at the inverter, ${bp.fuseA} A fuse per battery. Battery short-circuit current is not on file: confirm the breaker's DC interrupting rating (Icu) is above it before purchase.`
          : `DC breaker ${bp.mccbA} A, ${bp.fuseA} A fuse per battery; DC interrupting rating must be ≥ ${isc} A (battery short-circuit current).`,
    });
  }
  return out;
}
