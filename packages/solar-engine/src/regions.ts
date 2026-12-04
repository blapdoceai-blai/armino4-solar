/**
 * Supplier regions (Billy, 2026-12-04): a Visayas or Mindanao installer should be priced from suppliers
 * that deliver to the job, not from Metro Manila lists.
 *
 * Regions follow the PSA list: 18 regions since the Negros Island Region (RA 12000, June 2024).
 * A supplier serves a job region when it delivers nationwide, lists that region, or lists no regions
 * but its island group is the job's island group. The same rule is in SQL (supplier_serves_region,
 * migration 62); keep them in step.
 */
import type { PriceEntry } from './bom.js';

export type IslandGroup = 'luzon' | 'visayas' | 'mindanao';

export interface PhRegion {
  code: string;
  name: string;
  island: IslandGroup;
}

export const PH_REGIONS: PhRegion[] = [
  { code: 'NCR', name: 'NCR (Metro Manila)', island: 'luzon' },
  { code: 'CAR', name: 'CAR (Cordillera)', island: 'luzon' },
  { code: 'I', name: 'Region I (Ilocos)', island: 'luzon' },
  { code: 'II', name: 'Region II (Cagayan Valley)', island: 'luzon' },
  { code: 'III', name: 'Region III (Central Luzon)', island: 'luzon' },
  { code: 'IV-A', name: 'Region IV-A (CALABARZON)', island: 'luzon' },
  { code: 'IV-B', name: 'MIMAROPA', island: 'luzon' },
  { code: 'V', name: 'Region V (Bicol)', island: 'luzon' },
  { code: 'VI', name: 'Region VI (Western Visayas)', island: 'visayas' },
  { code: 'NIR', name: 'NIR (Negros Island Region)', island: 'visayas' },
  { code: 'VII', name: 'Region VII (Central Visayas)', island: 'visayas' },
  { code: 'VIII', name: 'Region VIII (Eastern Visayas)', island: 'visayas' },
  { code: 'IX', name: 'Region IX (Zamboanga Peninsula)', island: 'mindanao' },
  { code: 'X', name: 'Region X (Northern Mindanao)', island: 'mindanao' },
  { code: 'XI', name: 'Region XI (Davao)', island: 'mindanao' },
  { code: 'XII', name: 'Region XII (SOCCSKSARGEN)', island: 'mindanao' },
  { code: 'XIII', name: 'Region XIII (Caraga)', island: 'mindanao' },
  { code: 'BARMM', name: 'BARMM', island: 'mindanao' },
];

export const ISLAND_GROUPS: { code: IslandGroup; name: string }[] = [
  { code: 'luzon', name: 'Luzon' },
  { code: 'visayas', name: 'Visayas' },
  { code: 'mindanao', name: 'Mindanao' },
];

export const regionOf = (code: string | null | undefined): PhRegion | undefined => PH_REGIONS.find((r) => r.code === code);
export const islandName = (g: string | null | undefined): string | undefined => ISLAND_GROUPS.find((x) => x.code === g)?.name;

/** Where a supplier delivers. */
export interface SupplierArea {
  island: IslandGroup | null;
  /** Region codes; empty = the whole island group. */
  regions: string[];
  nationwide: boolean;
}

/** True when the supplier delivers to the job region. No job region = every supplier counts. */
export function servesRegion(area: SupplierArea | undefined, jobRegion: string | null | undefined): boolean {
  const job = regionOf(jobRegion);
  if (!job || !area) return true; // no job region, or an offer from before regions (tests, dev prices)
  if (area.nationwide) return true;
  if (area.regions.length) return area.regions.includes(job.code);
  return area.island === job.island;
}

/** Short words for where an out-of-region supplier is: "Luzon", "Luzon (NCR)", or "another area". */
export function areaLabel(area: SupplierArea | undefined): string {
  const island = islandName(area?.island);
  if (!island) return 'a supplier whose area is not set';
  return area!.regions.length ? `${island} (${area!.regions.join(', ')})` : island;
}

/**
 * The offers a job may use: per item, only suppliers that serve the job region. When no local
 * supplier has the item, the other regions' offers stay and carry `shipFrom` (the BOM line then says
 * "from Luzon, add shipping"). Without a job region the offers are returned unchanged.
 */
export function regionalOffers(offers: PriceEntry[], jobRegion: string | null | undefined): PriceEntry[] {
  if (!regionOf(jobRegion)) return offers;
  const byItem = new Map<string, PriceEntry[]>();
  for (const o of offers) byItem.set(o.itemId, [...(byItem.get(o.itemId) ?? []), o]);
  const out: PriceEntry[] = [];
  for (const xs of byItem.values()) {
    const local = xs.filter((o) => servesRegion(o.area, jobRegion));
    if (local.length) out.push(...local.map(({ shipFrom: _drop, ...o }) => o));
    else out.push(...xs.map((o) => ({ ...o, shipFrom: areaLabel(o.area) })));
  }
  return out;
}
