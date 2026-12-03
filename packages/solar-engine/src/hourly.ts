/**
 * Doc 08 §4: the hourly model behind "A day with your system" and the two-stage savings.
 * One representative day per season: solar first to the house, surplus charges the battery
 * (× charge efficiency) up to full, the rest is exported; at night the battery runs the house
 * down to its cut-off, then the grid takes over.
 *
 * The daily totals follow the engine's own assumptions (doc 02): solar = kWp × sun hours × derating
 * × orientation factor, and the load profile is rescaled so 6 pm–6 am carries the night share.
 * So the hourly day agrees with Sizing; only the season factor changes the solar.
 */
import type { Assumptions, Direction, SurfaceType } from './types.js';

export type Season = 'dry' | 'rainy' | 'average';
export const SEASONS: Season[] = ['dry', 'average', 'rainy'];

/** Doc 08 §4 step 4: sun hours × 1.05 in the dry season, × 0.8 in the rainy season. */
export const SEASON_PSH_FACTOR: Record<Season, number> = { dry: 1.05, rainy: 0.8, average: 1 };

/**
 * Metro Manila (PAGASA climate Type I): dry November to April, rainy May to October.
 * Index 0 = January. Doc 08 §4: monthly totals use the season of each month.
 */
export const MONTH_SEASON: Season[] = ['dry', 'dry', 'dry', 'dry', 'rainy', 'rainy', 'rainy', 'rainy', 'rainy', 'rainy', 'dry', 'dry'];

export type LoadProfileKind = 'residential' | 'home-office' | 'commercial-daytime' | 'custom';

/**
 * Relative use per hour (index 0 = midnight to 1 am). Typical shapes, not measured: a logger's
 * hourly kW can replace them ('custom'). Each is rescaled to the day total and night share.
 */
export const LOAD_PROFILES: Record<Exclude<LoadProfileKind, 'custom'>, number[]> = {
  // Low midnight–5 am (aircon on low, ref), morning bump, medium midday, evening peak 6–10 pm.
  residential: [0.9, 0.8, 0.75, 0.7, 0.7, 0.8, 1.1, 1.3, 1.1, 0.9, 0.9, 1.0, 1.1, 1.0, 0.95, 0.95, 1.0, 1.2, 1.6, 1.8, 1.8, 1.7, 1.4, 1.1],
  // Someone works from home: higher, flatter daytime.
  'home-office': [0.8, 0.7, 0.65, 0.6, 0.6, 0.7, 1.0, 1.2, 1.3, 1.4, 1.4, 1.4, 1.3, 1.4, 1.4, 1.4, 1.3, 1.3, 1.5, 1.6, 1.5, 1.4, 1.2, 1.0],
  // Shop or office open 8 am–6 pm.
  'commercial-daytime': [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.5, 1.2, 1.8, 2.0, 2.0, 2.0, 1.8, 2.0, 2.0, 2.0, 1.9, 1.6, 0.8, 0.5, 0.4, 0.3, 0.3, 0.3],
};

export const LOAD_PROFILE_NAMES: Record<LoadProfileKind, string> = {
  residential: 'Typical home',
  'home-office': 'Home with someone working from home',
  'commercial-daytime': 'Daytime business',
  custom: 'Hourly use from a logger',
};

/** One group of panels facing one way. */
export interface HourlyArray {
  kWp: number;
  /** Doc 02 §1: roofs and carports 1.0, W/E walls 0.5, N wall 0.3. */
  orientationFactor: number;
  direction?: Direction;
  type?: SurfaceType;
}

const SUNRISE = 6;
const SUNSET = 18;

/** Panels facing west (or east) produce later (or earlier) in the day. Walls more than roofs. */
export function skewOf(a: Pick<HourlyArray, 'direction' | 'type'>): number {
  const d = a.direction ?? 'unknown';
  const west = d === 'W' || d === 'SW' || d === 'NW';
  const east = d === 'E' || d === 'SE' || d === 'NE';
  if (!west && !east) return 0;
  const k = a.type === 'wall' ? 0.9 : 0.4;
  return west ? k : -k;
}

/**
 * Share of a day's solar produced in each hour (sums to 1). A sine from 6 am to 6 pm, tilted toward
 * the afternoon for west-facing panels (morning for east): weight = sin(π (t−6)/12) × (1 + skew (t−12)/6).
 */
export function solarShape(skew = 0): number[] {
  const w = Array.from({ length: 24 }, (_, h) => {
    // Average over the hour with 6 sub-steps.
    let s = 0;
    for (let k = 0; k < 6; k++) {
      const t = h + (k + 0.5) / 6;
      if (t <= SUNRISE || t >= SUNSET) continue;
      s += Math.sin((Math.PI * (t - SUNRISE)) / (SUNSET - SUNRISE)) * Math.max(0, 1 + (skew * (t - 12)) / 6);
    }
    return s / 6;
  });
  const total = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / total);
}

/** kWh per hour for one day: each array's daily kWh (kWp × sun hours × factor × derating × orientation) on its own curve. */
export function solarDay(arrays: HourlyArray[], a: Pick<Assumptions, 'peakSunHours' | 'derating'>, seasonFactor = 1): number[] {
  const out = new Array<number>(24).fill(0);
  for (const arr of arrays) {
    const day = arr.kWp * a.peakSunHours * seasonFactor * a.derating * arr.orientationFactor;
    solarShape(skewOf(arr)).forEach((f, h) => (out[h]! += day * f));
  }
  return out;
}

const isNight = (h: number) => h < SUNRISE || h >= SUNSET;

/**
 * kWh per hour for one day of use. The shape is scaled so the day totals `dailyKwh` and the
 * hours 6 pm–6 am carry `nightShare` of it (the same split Sizing uses).
 */
export function loadDay(dailyKwh: number, nightShare: number, kind: LoadProfileKind = 'residential', custom?: number[]): number[] {
  const shape = kind === 'custom' && custom && custom.length === 24 ? custom.map((x) => Math.max(0, x)) : LOAD_PROFILES[kind === 'custom' ? 'residential' : kind];
  const nightW = shape.reduce((s, x, h) => s + (isNight(h) ? x : 0), 0);
  const dayW = shape.reduce((s, x, h) => s + (isNight(h) ? 0 : x), 0);
  return shape.map((x, h) => {
    if (isNight(h)) return nightW > 0 ? (x / nightW) * dailyKwh * nightShare : (dailyKwh * nightShare) / 12;
    return dayW > 0 ? (x / dayW) * dailyKwh * (1 - nightShare) : (dailyKwh * (1 - nightShare)) / 12;
  });
}

export interface HourRow {
  hour: number;
  solar: number;
  load: number;
  /** Solar used directly by the house. */
  direct: number;
  /** Solar into the battery (before charging losses). */
  battIn: number;
  /** Battery to the house. */
  battOut: number;
  /** Solar sent to the grid (or, under zero export, not used). */
  export: number;
  grid: number;
  /** Battery state of charge at the end of the hour, 0–1. */
  soc: number;
}

export interface DayTotals {
  solar: number;
  load: number;
  direct: number;
  battIn: number;
  battOut: number;
  export: number;
  grid: number;
  /** direct + battOut */
  selfUse: number;
}

export interface DayResult {
  season: Season;
  hours: HourRow[];
  totals: DayTotals;
  /** Battery reaches its cut-off at night ("HH:MM", 24 h), or null if it lasts until the sun is back (or there is no battery). */
  batteryEmptyAt: string | null;
  /** The battery carries the house through the night without the grid. */
  lastsNight: boolean;
  /** The battery reaches full during the day. */
  fillsUp: boolean;
  /** Night use the battery could not cover, kWh (from the grid between 6 pm and 6 am). */
  nightFromGridKwh: number;
}

export interface HourlyInput {
  arrays: HourlyArray[];
  dailyLoadKwh: number;
  batteryKwh: number;
  /** Charge/discharge power limit, kW (inverter battery port). Absent: no limit. */
  batteryMaxKw?: number;
  loadProfile?: LoadProfileKind;
  customLoad?: number[];
  assumptions: Pick<Assumptions, 'peakSunHours' | 'derating' | 'nightShare' | 'batteryDoD' | 'chargeEfficiency'>;
}

const clockAt = (hour: number, frac: number) => {
  const min = Math.round((hour + frac) * 60) % 1440;
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
};

/**
 * Doc 08 §4 step 3, one day. Runs the same day 4 times from an empty battery and keeps the last,
 * so the battery starts the day the way the night before left it (steady state).
 */
export function simulateDay(p: HourlyInput, season: Season = 'average'): DayResult {
  const a = p.assumptions;
  const solar = solarDay(p.arrays, a, SEASON_PSH_FACTOR[season]);
  const load = loadDay(p.dailyLoadKwh, a.nightShare, p.loadProfile, p.customLoad);
  const cap = Math.max(0, p.batteryKwh);
  const minSoc = 1 - a.batteryDoD;
  const maxKw = p.batteryMaxKw && p.batteryMaxKw > 0 ? p.batteryMaxKw : Infinity;
  let soc = minSoc;
  let rows: HourRow[] = [];
  let emptyAt: string | null = null;
  for (let pass = 0; pass < 4; pass++) {
    rows = [];
    emptyAt = null;
    // Start the day at 6 pm so the night that follows the sunny hours is simulated in order.
    for (let k = 0; k < 24; k++) {
      const h = (SUNSET + k) % 24;
      const s = solar[h]!;
      const l = load[h]!;
      const direct = Math.min(s, l);
      let surplus = s - direct;
      let short = l - direct;
      let battIn = 0;
      let battOut = 0;
      if (cap > 0 && surplus > 0) {
        const room = (1 - soc) * cap;
        battIn = Math.min(surplus, room / a.chargeEfficiency, maxKw);
        soc += (battIn * a.chargeEfficiency) / cap;
        surplus -= battIn;
      }
      if (cap > 0 && short > 0) {
        const avail = Math.max(0, (soc - minSoc) * cap);
        battOut = Math.min(short, avail, maxKw);
        soc -= battOut / cap;
        // The hour the battery hits its cut-off with the house still needing power at night.
        if (emptyAt === null && isNight(h) && soc <= minSoc + 1e-9) emptyAt = clockAt(h, battOut / short);
        short -= battOut;
      }
      soc = Math.min(1, Math.max(minSoc, soc));
      rows.push({ hour: h, solar: s, load: l, direct, battIn, battOut, export: Math.max(0, surplus), grid: Math.max(0, short), soc });
    }
  }
  // Present midnight to midnight.
  rows.sort((x, y) => x.hour - y.hour);
  const sum = (f: (r: HourRow) => number) => rows.reduce((t, r) => t + f(r), 0);
  const totals: DayTotals = {
    solar: sum((r) => r.solar),
    load: sum((r) => r.load),
    direct: sum((r) => r.direct),
    battIn: sum((r) => r.battIn),
    battOut: sum((r) => r.battOut),
    export: sum((r) => r.export),
    grid: sum((r) => r.grid),
    selfUse: sum((r) => r.direct + r.battOut),
  };
  const nightFromGridKwh = rows.filter((r) => isNight(r.hour)).reduce((t, r) => t + r.grid, 0);
  return {
    season,
    hours: rows,
    totals,
    batteryEmptyAt: cap > 0 ? emptyAt : null,
    lastsNight: cap > 0 && nightFromGridKwh < 0.05,
    fillsUp: cap > 0 && rows.some((r) => r.soc >= 0.999),
    nightFromGridKwh,
  };
}

export interface MonthEnergy {
  month: number; // 1–12
  season: Season;
  solarKwh: number;
  loadKwh: number;
  /** Solar used directly + from the battery. */
  selfKwh: number;
  gridKwh: number;
  exportKwh: number;
}

export interface HourlyResult {
  days: Record<Season, DayResult>;
  months: MonthEnergy[];
  year: { solarKwh: number; loadKwh: number; selfKwh: number; gridKwh: number; exportKwh: number };
}

/** All three seasons, then each month from its season's day × days per month. */
export function hourlyModel(p: HourlyInput, daysPerMonth = 30): HourlyResult {
  const days = { dry: simulateDay(p, 'dry'), rainy: simulateDay(p, 'rainy'), average: simulateDay(p, 'average') };
  const months = MONTH_SEASON.map((season, i) => {
    const t = days[season].totals;
    return {
      month: i + 1,
      season,
      solarKwh: t.solar * daysPerMonth,
      loadKwh: t.load * daysPerMonth,
      selfKwh: t.selfUse * daysPerMonth,
      gridKwh: t.grid * daysPerMonth,
      exportKwh: t.export * daysPerMonth,
    };
  });
  const y = (f: (m: MonthEnergy) => number) => months.reduce((s, m) => s + f(m), 0);
  return {
    days,
    months,
    year: { solarKwh: y((m) => m.solarKwh), loadKwh: y((m) => m.loadKwh), selfKwh: y((m) => m.selfKwh), gridKwh: y((m) => m.gridKwh), exportKwh: y((m) => m.exportKwh) },
  };
}

const to12h = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

/**
 * Doc 08 §4 step 5 and §5: the 24-hour chart caption. Says when the battery runs out, and says so
 * plainly when the battery is small for the night.
 */
export function dayCaption(d: DayResult, batteryKwh: number): string {
  const label = d.season === 'average' ? 'an average day' : d.season === 'dry' ? 'a dry-season day' : 'a rainy-season day';
  if (batteryKwh <= 0) return `No battery: on ${label} the house uses the grid from sunset to sunrise.`;
  if (d.lastsNight) return `On ${label} the battery lasts the whole night until the sun is back.`;
  const fill = d.fillsUp ? '' : ' The battery does not fill up on this day.';
  const at = d.batteryEmptyAt ? `the battery lasts until about ${to12h(d.batteryEmptyAt)}` : 'the battery runs out during the night';
  const nightLoad = d.hours.filter((r) => isNight(r.hour)).reduce((t, r) => t + r.load, 0);
  const small = d.nightFromGridKwh > 0.25 * nightLoad ? ' The battery is small for this night use, so the rest of the night comes from the grid.' : ' The rest of the night comes from the grid.';
  return `On ${label} ${at}.${small}${fill}`;
}
