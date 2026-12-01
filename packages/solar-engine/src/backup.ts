/**
 * Brownout backup (2026-12-01, Billy approved from the feature research): the client ticks the loads
 * to keep running in a brownout and sees how long each option's battery carries them.
 *
 * The ticked loads also replace the flat backupLoadKw in the essential-loads checks (checks.ts) and the
 * drawings, so there is one figure for the backup panel, not two.
 */
import type { Assumptions, BackupLoad } from './types.js';

/**
 * Typical Philippine household loads (1 Dec 2026). Running watts are common nameplate/measured figures
 * for current models, not measured on site; hours/day is a typical day of use. Every value is editable.
 * Ticked by default: Billy's essential-loads panel of 30 Nov 2026 (lights, ref, wifi, fans, one 1 HP aircon),
 * plus a TV and phone charging.
 */
export const BACKUP_LOAD_PRESETS: BackupLoad[] = [
  { id: 'lights', name: 'LED lights', watts: 10, qty: 8, hoursPerDay: 6, on: true },
  // Inverter-type 2-door ref: the compressor runs about 10 of 24 hours (≈1.5 kWh/day).
  { id: 'ref', name: 'Refrigerator (inverter, 2-door)', watts: 150, qty: 1, hoursPerDay: 10, on: true, motor: true },
  { id: 'router', name: 'Wi-Fi router / modem', watts: 15, qty: 1, hoursPerDay: 24, on: true },
  { id: 'fan', name: 'Electric fan', watts: 60, qty: 2, hoursPerDay: 8, on: true, motor: true },
  { id: 'tv', name: 'LED TV 43–50"', watts: 80, qty: 1, hoursPerDay: 5, on: true },
  { id: 'chargers', name: 'Phones and laptop charging', watts: 65, qty: 1, hoursPerDay: 4, on: true },
  { id: 'aircon', name: 'Aircon 1 HP inverter (split)', watts: 900, qty: 1, hoursPerDay: 8, on: true, motor: true },
  { id: 'pump', name: 'Water pump 0.5 HP', watts: 450, qty: 1, hoursPerDay: 1, on: false, motor: true },
  { id: 'cctv', name: 'CCTV / NVR', watts: 40, qty: 1, hoursPerDay: 24, on: false },
  { id: 'pc', name: 'Desktop computer', watts: 200, qty: 1, hoursPerDay: 6, on: false },
  { id: 'ricecooker', name: 'Rice cooker', watts: 600, qty: 1, hoursPerDay: 1, on: false },
  { id: 'washer', name: 'Washing machine', watts: 500, qty: 1, hoursPerDay: 1, on: false, motor: true },
  { id: 'aircon2', name: 'Aircon 1.5 HP inverter (split)', watts: 1300, qty: 1, hoursPerDay: 8, on: false, motor: true },
];

/** Default battery-to-AC efficiency in backup (battery discharge + inverter), a typical hybrid figure. */
export const DEFAULT_BACKUP_EFFICIENCY = 0.95;

const ticked = (loads: BackupLoad[] = []) => loads.filter((l) => l.on && l.watts > 0 && l.qty > 0);

/** Everything ticked running at the same moment, kW. */
export const backupRunningKw = (loads: BackupLoad[] = []) => ticked(loads).reduce((s, l) => s + (l.watts * l.qty) / 1000, 0);

/** Energy the ticked loads use in a day, kWh. */
export const backupDailyKwh = (loads: BackupLoad[] = []) =>
  ticked(loads).reduce((s, l) => s + (l.watts * l.qty * Math.min(24, Math.max(0, l.hoursPerDay))) / 1000, 0);

/**
 * The essential load the backup checks and drawings use: the ticked loads' running total when any are
 * ticked, else the flat backupLoadKw (designs saved before the list, or an empty list).
 */
export function backupLoadKwOf(a: Pick<Assumptions, 'backupLoadKw' | 'backupLoads'>): number {
  const kw = backupRunningKw(a.backupLoads);
  return kw > 0 ? Math.round(kw * 100) / 100 : (a.backupLoadKw ?? 3);
}

export interface BrownoutBackup {
  /** Usable from a full battery: kWh × DoD × battery-to-AC efficiency. */
  usableKwh: number;
  /** Ticked loads all on together, kW. */
  runningKw: number;
  /** Ticked loads' daily energy ÷ 24, kW (a typical hour of use). */
  averageKw: number;
  dailyKwh: number;
  /** From a full battery at typical use. Daytime solar not counted. */
  hoursTypical: number;
  /** From a full battery with every ticked load on at once. */
  hoursAllOn: number;
  /** Typical use, if the brownout starts at 6 pm on an average day (battery at its 6 pm charge). */
  hoursFrom6pm: number;
  /** Inverter rated (backup/EPS) output, kW. */
  inverterKw: number;
  /** All ticked loads on together are more than the inverter can supply. */
  overInverter: boolean;
  /** "2 × Electric fan" etc., for the quote. */
  loadNames: string[];
  efficiency: number;
}

/** How long one option's battery carries the ticked loads. Null without a battery or ticked loads. */
export function brownoutBackup(p: { batteryKwh: number; socAt6pm: number; inverterKw: number; assumptions: Assumptions }): BrownoutBackup | null {
  const a = p.assumptions;
  const loads = ticked(a.backupLoads);
  if (p.batteryKwh <= 0 || !loads.length) return null;
  const eff = a.backupEfficiency ?? DEFAULT_BACKUP_EFFICIENCY;
  const usableKwh = p.batteryKwh * a.batteryDoD * eff;
  const at6pmKwh = Math.max(0, p.batteryKwh * (p.socAt6pm - (1 - a.batteryDoD)) * eff);
  const runningKw = backupRunningKw(loads);
  const dailyKwh = backupDailyKwh(loads);
  const averageKw = dailyKwh / 24;
  const h = (kwh: number, kw: number) => (kw > 0 ? kwh / kw : Infinity);
  return {
    usableKwh,
    runningKw,
    averageKw,
    dailyKwh,
    hoursTypical: h(usableKwh, averageKw),
    hoursAllOn: h(usableKwh, runningKw),
    hoursFrom6pm: h(at6pmKwh, averageKw),
    inverterKw: p.inverterKw,
    overInverter: runningKw > p.inverterKw + 1e-9,
    loadNames: loads.map((l) => (l.qty > 1 ? `${l.qty} × ${l.name}` : l.name)),
    efficiency: eff,
  };
}

/** "about 21 hours", "about 2 days", "under 1 hour". */
export function hoursText(h: number): string {
  if (!Number.isFinite(h)) return 'no limit';
  if (h < 1) return 'under 1 hour';
  if (h >= 48) return `about ${Math.floor(h / 24)} days`;
  const r = Math.round(h);
  return `about ${r} hour${r === 1 ? '' : 's'}`;
}

/**
 * The worst case for clients (Billy 2026-12-01: one number, not two): "at least 10 hours",
 * rounded down so the client never gets less than promised.
 */
export function atLeastHoursText(h: number): string {
  if (!Number.isFinite(h)) return 'no limit';
  if (h < 1) return 'under 1 hour';
  if (h >= 48) return `at least ${Math.floor(h / 24)} days`;
  const r = Math.floor(h);
  return `at least ${r} hour${r === 1 ? '' : 's'}`;
}

/** Keep a list sent from the browser sane (save-design). Undefined when it is not a list. */
export function cleanBackupLoads(raw: unknown): BackupLoad[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const num = (x: unknown, max: number) => {
    const n = typeof x === 'number' ? x : typeof x === 'string' ? parseFloat(x) : NaN;
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0;
  };
  return raw.slice(0, 60).flatMap((x, i): BackupLoad[] => {
    if (typeof x !== 'object' || x === null) return [];
    const r = x as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
    if (!name) return [];
    return [
      {
        id: typeof r.id === 'string' && r.id ? r.id.slice(0, 40) : `load-${i}`,
        name,
        watts: num(r.watts, 20000),
        qty: Math.round(num(r.qty, 100)),
        hoursPerDay: num(r.hoursPerDay, 24),
        on: r.on === true,
        ...(r.motor === true ? { motor: true } : {}),
      },
    ];
  });
}
