/**
 * Electric utilities (Billy, 2026-12-07): installers outside Meralco's franchise bill their clients'
 * savings against another distribution utility (DU): a private DU such as Visayan Electric or Davao
 * Light, or one of the ~120 electric cooperatives. The client's utility sets the default rate, the
 * net-metering export credit (the DU's blended generation cost, ERC rules) and the fixed charges.
 *
 * Every number is a dated starting point: scanning the client's own bill replaces the rate, and the
 * generation charge and fixed charges printed on the bill can replace the estimates.
 * Projects saved before 2026-12-07 have no utility and are Meralco (doc 04 stays Meralco).
 */
import type { Assumptions } from './types.js';

export interface ElectricUtility {
  id: string;
  /** Full name, as on the bill. */
  name: string;
  /** Short name used in sentences ("sent to Davao Light"). */
  short: string;
  kind: 'private' | 'cooperative' | 'other';
  /** PSA region codes it mainly serves (suggestion only; a region can have several utilities). */
  regions: string[];
  /** Residential rate, ₱/kWh, all-in (bill ₱ ÷ kWh). */
  ratePhpPerKwh: number;
  rateDate: string;
  rateSource: string;
  /** Generation charge, ₱/kWh (net-metering export credit). Null = not published: estimated from the rate. */
  generationPhpPerKwh: number | null;
  /** Fixed charges per month, ₱ with VAT. Null = not published: Meralco's figure is used as an estimate. */
  fixedChargesPhp: number | null;
}

/** Meralco Nov 2026: generation charge share of the all-in residential rate (₱10.63 of ₱16.82). */
export const GENERATION_SHARE_ESTIMATE = 10.63 / 16.82;
/** Meralco Nov 2026 fixed metering ₱6.00 + supply ₱17.00, + 12 % VAT (same figure as assumptions.ts). */
const MERALCO_FIXED = 25.76;

export const OTHER_UTILITY_ID = 'other';

export const ELECTRIC_UTILITIES: ElectricUtility[] = [
  {
    id: 'meralco',
    name: 'Manila Electric Company (Meralco)',
    short: 'Meralco',
    kind: 'private',
    regions: ['NCR', 'IV-A', 'III'],
    ratePhpPerKwh: 16.82,
    rateDate: '2026-11',
    rateSource: 'Real residential Meralco bill, 22 Oct – 21 Nov 2026',
    generationPhpPerKwh: 10.63,
    fixedChargesPhp: MERALCO_FIXED,
  },
  {
    id: 'visayan-electric',
    name: 'Visayan Electric Company (VECO)',
    short: 'Visayan Electric',
    kind: 'private',
    regions: ['VII'],
    ratePhpPerKwh: 14.96,
    rateDate: '2026-08',
    rateSource: 'SunStar Cebu, 20 Aug 2026 (August 2026 residential rate)',
    generationPhpPerKwh: null,
    fixedChargesPhp: null,
  },
  {
    id: 'davao-light',
    name: 'Davao Light and Power Company',
    short: 'Davao Light',
    kind: 'private',
    regions: ['XI'],
    ratePhpPerKwh: 13.33,
    rateDate: '2026-11',
    rateSource: 'SunStar Davao, 21 Oct 2026 (billing 11 Oct – 10 Nov 2026)',
    generationPhpPerKwh: null,
    fixedChargesPhp: null,
  },
  {
    id: 'beneco',
    name: 'Benguet Electric Cooperative (BENECO)',
    short: 'BENECO',
    kind: 'cooperative',
    regions: ['CAR'],
    ratePhpPerKwh: 11.65,
    rateDate: '2026-10',
    rateSource: 'Daily Tribune, 16 Oct 2026 (October 2026 blended residential rate)',
    generationPhpPerKwh: null,
    fixedChargesPhp: null,
  },
  {
    id: OTHER_UTILITY_ID,
    name: 'Other utility or electric cooperative',
    short: 'the electric cooperative',
    kind: 'other',
    regions: [],
    ratePhpPerKwh: 12.43,
    rateDate: '2026-06',
    rateSource: 'National average residential rate, June 2026 (ICSC, Philstar 25 Jul 2026)',
    generationPhpPerKwh: null,
    fixedChargesPhp: null,
  },
];

export const utilityById = (id: string | null | undefined): ElectricUtility =>
  ELECTRIC_UTILITIES.find((u) => u.id === (id || 'meralco')) ?? ELECTRIC_UTILITIES[0]!;

/** The client's utility; projects without one are Meralco. */
export const utilityOf = (a: Pick<Assumptions, 'utilityId'>): ElectricUtility => utilityById(a.utilityId);

/** Short name for sentences: "Meralco", "Davao Light", or the typed co-op name ("CEBECO I"). */
export function utilityShort(a: Pick<Assumptions, 'utilityId' | 'utilityName'>): string {
  const u = utilityOf(a);
  if (u.id === OTHER_UTILITY_ID) return a.utilityName?.trim() || u.short;
  return u.short;
}

export const isMeralco = (a: Pick<Assumptions, 'utilityId'>): boolean => utilityOf(a).id === 'meralco';

/** Utilities that mainly serve a region, then the rest (the Other entry always last). */
export function utilitiesForRegion(region: string | null | undefined): ElectricUtility[] {
  const local = ELECTRIC_UTILITIES.filter((u) => region && u.regions.includes(region));
  const rest = ELECTRIC_UTILITIES.filter((u) => !local.includes(u) && u.id !== OTHER_UTILITY_ID);
  return [...local, ...rest, utilityById(OTHER_UTILITY_ID)];
}

/** True when the utility is known not to serve the region (Meralco in Cebu): the screens ask to check. */
export function utilityOutsideRegion(a: Pick<Assumptions, 'utilityId'>, region: string | null | undefined): boolean {
  const u = utilityOf(a);
  return !!region && u.regions.length > 0 && !u.regions.includes(region);
}

/** The default export credit for a utility: its generation charge, else an estimate from its rate. */
export function exportCreditDefault(u: ElectricUtility): { php: number; estimated: boolean } {
  if (u.generationPhpPerKwh != null) return { php: u.generationPhpPerKwh, estimated: false };
  return { php: Math.round(u.ratePhpPerKwh * GENERATION_SHARE_ESTIMATE * 100) / 100, estimated: true };
}

/**
 * The assumptions a utility sets when picked: rate, export credit and fixed charges, with their dates.
 * Everything stays editable; scanning the client's bill replaces the rate.
 */
export function utilityAssumptions(id: string, name?: string): Partial<Assumptions> {
  const u = utilityById(id);
  const credit = exportCreditDefault(u);
  return {
    utilityId: u.id,
    utilityName: u.id === OTHER_UTILITY_ID ? name ?? '' : undefined,
    ratePhpPerKwh: u.ratePhpPerKwh,
    rateDate: u.rateDate,
    exportCreditPhpPerKwh: credit.php,
    exportCreditDate: u.rateDate,
    fixedChargesPhpPerMonth: u.fixedChargesPhp ?? MERALCO_FIXED,
    fixedChargesDate: u.fixedChargesPhp != null ? u.rateDate : '2026-11',
  };
}

/** "Meralco's", "Davao Light's", "the electric cooperative's". */
export const possessive = (name: string): string => `${name}'s`;

/** Capitalized for the start of a sentence ("The electric cooperative's ..."). */
export const capFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Whether the utility printed on a scanned bill is the client's chosen one (loose: "MERALCO" ~ Meralco,
 * "Davao Light & Power Co., Inc." ~ Davao Light). Unknown co-op names never nag.
 */
export function utilityMatches(printed: string, a: Pick<Assumptions, 'utilityId' | 'utilityName'>): boolean {
  const p = squash(printed);
  if (!p) return true;
  const u = utilityOf(a);
  if (u.id === OTHER_UTILITY_ID) {
    const typed = squash(a.utilityName ?? '');
    return !typed || p.includes(typed) || typed.includes(p);
  }
  return [u.short, u.name, u.id].some((n) => {
    const q = squash(n);
    return p.includes(q) || q.includes(p);
  }) || (u.id === 'visayan-electric' && p.includes('veco')) || (u.id === 'meralco' && p.includes('manilaelectric'));
}

/** The listed utility a scanned bill most likely comes from, or null (co-ops not on the list). */
export function utilityFromBill(printed: string): ElectricUtility | null {
  return ELECTRIC_UTILITIES.find((u) => u.id !== OTHER_UTILITY_ID && utilityMatches(printed, { utilityId: u.id })) ?? null;
}
