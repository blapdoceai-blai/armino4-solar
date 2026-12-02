/**
 * Load list builder (2026-12-02, Billy picked it from the feature list): for a client with no bill
 * history (a new house), build the monthly kWh and the day/night split from the appliances they will use.
 *
 * Each appliance: running watts × quantity × hours in the day (6 am–6 pm) and at night (6 pm–6 am) ×
 * use factor (share of the time it really draws its watts, e.g. a ref compressor cycling). The total gets
 * an allowance for things not listed (standby, small appliances). Night kWh ÷ daily kWh replaces the
 * flat night share, and the appliances marked "keep on in a brownout" become the brownout list
 * (backupLoads), so the essential-loads checks and the brownout hours use the same appliances.
 *
 * The same function runs in the browser and in save-design, so the stored design always matches the list.
 */
import type { Assumptions, BackupLoad } from './types.js';

export type UsageSource = 'bill' | 'appliances';

/** One appliance (or a group of the same ones) in the house. */
export interface ApplianceLoad {
  id: string;
  name: string;
  /** Running watts each (nameplate or measured). */
  watts: number;
  qty: number;
  /** Hours on between 6 am and 6 pm (0–12). */
  dayHours: number;
  /** Hours on between 6 pm and 6 am (0–12). */
  nightHours: number;
  /** Share of the on-time it draws its running watts (compressor cycling, thermostat). 1 = always. */
  useFactor: number;
  /** Kept on in a brownout: goes to the brownout list and the essential-loads checks. */
  backup?: boolean;
  /** Has a motor or compressor (start surge). */
  motor?: boolean;
}

/** A preset to add from the picker: the appliance with typical Philippine values. */
export interface AppliancePreset extends Omit<ApplianceLoad, 'id'> {
  key: string;
  group: 'Cooling' | 'Kitchen' | 'Laundry and cleaning' | 'Lights and electronics' | 'Water' | 'Other';
}

/**
 * Typical Philippine appliances (2 Dec 2026). Watts are common running figures for current models sold in
 * PH stores (nameplate, or measured for inverter types at an average load), not measured on site. Hours are
 * a typical Metro Manila household day. Use factor: inverter aircons run about 55–65% of rated power once the
 * room is cool; non-inverter units cycle less in PH heat (about 85–90%); refs cycle about 40–50%.
 * Every value is editable per client.
 */
export const APPLIANCE_PRESETS: AppliancePreset[] = [
  {
    key: 'ac-1hp-inv',
    group: 'Cooling',
    name: 'Aircon 1 HP split, inverter',
    watts: 900,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.6,
    motor: true,
  },
  {
    key: 'ac-15hp-inv',
    group: 'Cooling',
    name: 'Aircon 1.5 HP split, inverter',
    watts: 1300,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.6,
    motor: true,
  },
  {
    key: 'ac-2hp-inv',
    group: 'Cooling',
    name: 'Aircon 2 HP split, inverter',
    watts: 1750,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.6,
    motor: true,
  },
  {
    key: 'ac-25hp-inv',
    group: 'Cooling',
    name: 'Aircon 2.5 HP split, inverter',
    watts: 2200,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.6,
    motor: true,
  },
  {
    key: 'ac-1hp-win',
    group: 'Cooling',
    name: 'Aircon 1 HP window, non-inverter',
    watts: 950,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.9,
    motor: true,
  },
  {
    key: 'ac-15hp-win',
    group: 'Cooling',
    name: 'Aircon 1.5 HP window, non-inverter',
    watts: 1350,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.9,
    motor: true,
  },
  {
    key: 'ac-2hp-split',
    group: 'Cooling',
    name: 'Aircon 2 HP split, non-inverter',
    watts: 1900,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.9,
    motor: true,
  },
  {
    key: 'fan-stand',
    group: 'Cooling',
    name: 'Electric fan (stand/desk)',
    watts: 60,
    qty: 1,
    dayHours: 4,
    nightHours: 8,
    useFactor: 1,
    motor: true,
  },
  {
    key: 'fan-ceiling',
    group: 'Cooling',
    name: 'Ceiling fan',
    watts: 75,
    qty: 1,
    dayHours: 4,
    nightHours: 6,
    useFactor: 1,
    motor: true,
  },
  {
    key: 'ref-inv',
    group: 'Kitchen',
    name: 'Refrigerator 2-door, inverter',
    watts: 150,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 0.4,
    motor: true,
  },
  {
    key: 'ref-noninv',
    group: 'Kitchen',
    name: 'Refrigerator 2-door, non-inverter',
    watts: 180,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 0.5,
    motor: true,
  },
  {
    key: 'freezer',
    group: 'Kitchen',
    name: 'Chest freezer',
    watts: 150,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 0.5,
    motor: true,
  },
  {
    key: 'rice-cooker',
    group: 'Kitchen',
    name: 'Rice cooker',
    watts: 600,
    qty: 1,
    dayHours: 0.5,
    nightHours: 0.5,
    useFactor: 1,
  },
  {
    key: 'induction',
    group: 'Kitchen',
    name: 'Induction cooker',
    watts: 1800,
    qty: 1,
    dayHours: 0.5,
    nightHours: 0.5,
    useFactor: 0.7,
  },
  {
    key: 'microwave',
    group: 'Kitchen',
    name: 'Microwave oven',
    watts: 1000,
    qty: 1,
    dayHours: 0.1,
    nightHours: 0.1,
    useFactor: 1,
  },
  {
    key: 'kettle',
    group: 'Kitchen',
    name: 'Electric kettle',
    watts: 1500,
    qty: 1,
    dayHours: 0.1,
    nightHours: 0.1,
    useFactor: 1,
  },
  {
    key: 'oven',
    group: 'Kitchen',
    name: 'Electric oven / turbo broiler',
    watts: 1300,
    qty: 1,
    dayHours: 0.3,
    nightHours: 0.3,
    useFactor: 0.7,
  },
  {
    key: 'water-dispenser',
    group: 'Kitchen',
    name: 'Water dispenser (hot and cold)',
    watts: 500,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 0.15,
  },
  {
    key: 'washer-auto',
    group: 'Laundry and cleaning',
    name: 'Washing machine, automatic',
    watts: 500,
    qty: 1,
    dayHours: 1,
    nightHours: 0,
    useFactor: 1,
    motor: true,
  },
  {
    key: 'washer-twin',
    group: 'Laundry and cleaning',
    name: 'Washing machine, twin tub',
    watts: 400,
    qty: 1,
    dayHours: 1,
    nightHours: 0,
    useFactor: 1,
    motor: true,
  },
  {
    key: 'iron',
    group: 'Laundry and cleaning',
    name: 'Flat iron',
    watts: 1000,
    qty: 1,
    dayHours: 0.3,
    nightHours: 0,
    useFactor: 0.6,
  },
  {
    key: 'vacuum',
    group: 'Laundry and cleaning',
    name: 'Vacuum cleaner',
    watts: 1200,
    qty: 1,
    dayHours: 0.2,
    nightHours: 0,
    useFactor: 1,
    motor: true,
  },
  {
    key: 'lights',
    group: 'Lights and electronics',
    name: 'LED bulb / tube',
    watts: 10,
    qty: 10,
    dayHours: 1,
    nightHours: 5,
    useFactor: 1,
  },
  {
    key: 'tv-43',
    group: 'Lights and electronics',
    name: 'LED TV 43–50"',
    watts: 80,
    qty: 1,
    dayHours: 3,
    nightHours: 4,
    useFactor: 1,
  },
  {
    key: 'tv-55',
    group: 'Lights and electronics',
    name: 'LED TV 55–65"',
    watts: 130,
    qty: 1,
    dayHours: 3,
    nightHours: 4,
    useFactor: 1,
  },
  {
    key: 'router',
    group: 'Lights and electronics',
    name: 'Wi-Fi router / modem',
    watts: 15,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 1,
  },
  {
    key: 'laptop',
    group: 'Lights and electronics',
    name: 'Laptop',
    watts: 65,
    qty: 1,
    dayHours: 6,
    nightHours: 2,
    useFactor: 1,
  },
  {
    key: 'desktop',
    group: 'Lights and electronics',
    name: 'Desktop computer with monitor',
    watts: 250,
    qty: 1,
    dayHours: 6,
    nightHours: 2,
    useFactor: 1,
  },
  {
    key: 'phones',
    group: 'Lights and electronics',
    name: 'Phone charging',
    watts: 15,
    qty: 3,
    dayHours: 0,
    nightHours: 3,
    useFactor: 1,
  },
  {
    key: 'cctv',
    group: 'Lights and electronics',
    name: 'CCTV / NVR',
    watts: 40,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 1,
  },
  {
    key: 'console',
    group: 'Lights and electronics',
    name: 'Game console',
    watts: 150,
    qty: 1,
    dayHours: 1,
    nightHours: 2,
    useFactor: 1,
  },
  {
    key: 'pump',
    group: 'Water',
    name: 'Water pump 0.5 HP',
    watts: 450,
    qty: 1,
    dayHours: 0.7,
    nightHours: 0.3,
    useFactor: 1,
    motor: true,
  },
  {
    key: 'pump-1hp',
    group: 'Water',
    name: 'Water pump 1 HP',
    watts: 900,
    qty: 1,
    dayHours: 0.7,
    nightHours: 0.3,
    useFactor: 1,
    motor: true,
  },
  {
    key: 'shower-heater',
    group: 'Water',
    name: 'Shower water heater',
    watts: 3500,
    qty: 1,
    dayHours: 0.2,
    nightHours: 0.1,
    useFactor: 1,
  },
  {
    key: 'ev-charger',
    group: 'Other',
    name: 'EV charger 7 kW (home wallbox)',
    watts: 7000,
    qty: 1,
    dayHours: 0,
    nightHours: 2,
    useFactor: 1,
  },
  {
    key: 'aquarium',
    group: 'Other',
    name: 'Aquarium pump and light',
    watts: 20,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 1,
  },
  {
    key: 'hair-dryer',
    group: 'Other',
    name: 'Hair dryer',
    watts: 1200,
    qty: 1,
    dayHours: 0.1,
    nightHours: 0.1,
    useFactor: 1,
  },
];

/**
 * The list a new client starts with: a typical 3-bedroom Metro Manila house with one inverter aircon
 * used at night. Ticked for brownout: lights, ref, router, fans, TV, phones (Billy's essential-loads
 * panel of 30 Nov 2026 without the aircon; tick it if the client wants it).
 */
const STARTER: [key: string, patch?: Partial<ApplianceLoad>][] = [
  ['lights', { backup: true }],
  ['ref-inv', { backup: true }],
  ['fan-stand', { qty: 2, backup: true }],
  ['ac-1hp-inv'],
  ['tv-43', { backup: true }],
  ['router', { backup: true }],
  ['phones', { backup: true }],
  ['rice-cooker'],
  ['washer-auto'],
  ['iron'],
  ['pump'],
];

/** A new appliance row from a preset (fresh id). */
export function applianceFromPreset(key: string, id: string, patch: Partial<ApplianceLoad> = {}): ApplianceLoad | null {
  const p = APPLIANCE_PRESETS.find((x) => x.key === key);
  if (!p) return null;
  const { key: _k, group: _g, ...rest } = p;
  return { id, ...rest, ...patch };
}

export function starterLoadList(): ApplianceLoad[] {
  return STARTER.map(([key, patch], i) => applianceFromPreset(key, `${key}-${i}`, patch)!);
}

/** Default allowance for loads not on the list (standby, small appliances, growth): +10%. */
export const DEFAULT_LOAD_ALLOWANCE = 0.1;

const clampH = (h: number) => Math.min(12, Math.max(0, Number.isFinite(h) ? h : 0));
const clampUse = (u: number) => Math.min(1, Math.max(0, Number.isFinite(u) ? u : 1));
const valid = (l: ApplianceLoad) => l.watts > 0 && l.qty > 0;

export interface ApplianceRow {
  id: string;
  name: string;
  dayKwh: number;
  nightKwh: number;
  dailyKwh: number;
  monthlyKwh: number;
  /** Share of the list's total (before allowance). */
  share: number;
}

export interface LoadListSummary {
  rows: ApplianceRow[];
  /** Listed appliances only, kWh/day. */
  listedDailyKwh: number;
  allowance: number;
  /** With the allowance. */
  dayKwh: number;
  nightKwh: number;
  dailyKwh: number;
  monthlyKwh: number;
  /** Night (6 pm–6 am) ÷ daily: replaces the flat night share. 0 when the list is empty. */
  nightShare: number;
  monthlyPhp: number;
  /** Every listed appliance running at once, kW (connected load, not a demand estimate). */
  connectedKw: number;
  /** Appliances that use the most, largest first (up to 3), for "where the kWh go". */
  biggest: ApplianceRow[];
}

/** kWh per day of one appliance row, split day / night. */
export function applianceKwh(l: ApplianceLoad): {
  dayKwh: number;
  nightKwh: number;
} {
  if (!valid(l)) return { dayKwh: 0, nightKwh: 0 };
  const kw = (l.watts * l.qty * clampUse(l.useFactor)) / 1000;
  return {
    dayKwh: kw * clampH(l.dayHours),
    nightKwh: kw * clampH(l.nightHours),
  };
}

export function loadListSummary(list: ApplianceLoad[], a: Pick<Assumptions, 'daysPerMonth' | 'ratePhpPerKwh' | 'loadAllowance'>): LoadListSummary {
  const allowance = Math.max(0, a.loadAllowance ?? DEFAULT_LOAD_ALLOWANCE);
  const base = list.map((l) => {
    const k = applianceKwh(l);
    return {
      id: l.id,
      name: l.name,
      dayKwh: k.dayKwh,
      nightKwh: k.nightKwh,
      dailyKwh: k.dayKwh + k.nightKwh,
    };
  });
  const listedDay = base.reduce((s, r) => s + r.dayKwh, 0);
  const listedNight = base.reduce((s, r) => s + r.nightKwh, 0);
  const listedDailyKwh = listedDay + listedNight;
  const rows: ApplianceRow[] = base.map((r) => ({
    ...r,
    monthlyKwh: r.dailyKwh * a.daysPerMonth,
    share: listedDailyKwh > 0 ? r.dailyKwh / listedDailyKwh : 0,
  }));
  const f = 1 + allowance;
  const dailyKwh = listedDailyKwh * f;
  const monthlyKwh = dailyKwh * a.daysPerMonth;
  return {
    rows,
    listedDailyKwh,
    allowance,
    dayKwh: listedDay * f,
    nightKwh: listedNight * f,
    dailyKwh,
    monthlyKwh,
    nightShare: listedDailyKwh > 0 ? listedNight / listedDailyKwh : 0,
    monthlyPhp: monthlyKwh * a.ratePhpPerKwh,
    connectedKw: list.filter(valid).reduce((s, l) => s + (l.watts * l.qty) / 1000, 0),
    biggest: [...rows]
      .filter((r) => r.dailyKwh > 0)
      .sort((x, y) => y.dailyKwh - x.dailyKwh)
      .slice(0, 3),
  };
}

/**
 * The brownout list from the appliances: every row becomes a brownout load (ticked when marked backup).
 * hoursPerDay is the effective running time (on-hours × use factor), as the brownout list counts it.
 */
export function backupLoadsFromAppliances(list: ApplianceLoad[]): BackupLoad[] {
  return list.filter(valid).map((l) => ({
    id: l.id,
    name: l.name,
    watts: l.watts,
    qty: l.qty,
    hoursPerDay: Math.round((clampH(l.dayHours) + clampH(l.nightHours)) * clampUse(l.useFactor) * 100) / 100,
    on: !!l.backup,
    ...(l.motor ? { motor: true } : {}),
  }));
}

/**
 * When the usage comes from the appliance list, the list sets the monthly kWh, the night share and the
 * brownout loads. Otherwise (bills, or an empty list) the inputs pass through unchanged.
 */
export function applyLoadList<T extends { monthlyKwh: number; assumptions: Assumptions }>(x: T): T {
  const a = x.assumptions;
  if (a.usageSource !== 'appliances' || !a.loadList?.length) return x;
  const s = loadListSummary(a.loadList, a);
  if (!(s.dailyKwh > 0)) return x;
  return {
    ...x,
    monthlyKwh: Math.round(s.monthlyKwh * 10) / 10,
    assumptions: {
      ...a,
      nightShare: Math.round(s.nightShare * 1000) / 1000,
      backupLoads: backupLoadsFromAppliances(a.loadList),
    },
  };
}

/** Keep a list sent from the browser sane (save-design). Undefined when it is not a list. */
export function cleanLoadList(raw: unknown): ApplianceLoad[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const num = (x: unknown, max: number, dflt = 0) => {
    const n = typeof x === 'number' ? x : typeof x === 'string' ? parseFloat(x) : NaN;
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : dflt;
  };
  return raw.slice(0, 80).flatMap((x, i): ApplianceLoad[] => {
    if (typeof x !== 'object' || x === null) return [];
    const r = x as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
    if (!name) return [];
    return [
      {
        id: typeof r.id === 'string' && r.id ? r.id.slice(0, 40) : `appliance-${i}`,
        name,
        watts: num(r.watts, 50000),
        qty: Math.round(num(r.qty, 200)),
        dayHours: num(r.dayHours, 12),
        nightHours: num(r.nightHours, 12),
        useFactor: num(r.useFactor, 1, 1),
        ...(r.backup === true ? { backup: true } : {}),
        ...(r.motor === true ? { motor: true } : {}),
      },
    ];
  });
}
