import {
  catalog,
  dyness,
  dynessPowerbrick,
  datasheets,
  sofar,
  dah,
  goodwe6k,
  deye,
  deye12,
  deye202612,
  datasheets202612,
  jinko590,
  pickPrices,
  regionalOffers,
  applyLoadList,
  DEFAULT_ASSUMPTIONS,
  DEFAULT_TERMS,
  type QuoteTerms,
  type PriceEntry,
  type Assumptions,
  type BomLine,
  type Direction,
  type SupplyPhase,
  type Surface,
  type SurfaceType,
  type OptionLabel,
  OPTION_LABELS,
} from '@armino4/solar-engine';
import { SAMPLE_BATTERIES, SAMPLE_INVERTERS, SAMPLE_PANELS, sampleOffers } from './sample-data';

export interface SurfaceInput extends Surface {
  panelsPerRow: number;
}

export interface Override {
  by: string;
  reason: string;
  at: string;
}

/** Link to the saved client in Supabase (absent in the local preview). */
export interface CloudLink {
  clientId: string;
  siteId: string;
  /** Saved design id per option label. */
  designIds: Record<string, string>;
  /** inputsKey() at the last save; differs from the current one when there are unsaved changes. */
  savedInputs: string;
  /** Shown once after opening, e.g. when the recommended equipment changed since the save. */
  notice?: string;
}

export interface OptionPick {
  panelId?: string;
  batteryId?: string;
  inverterId?: string;
}

export interface ProjectState {
  clientName: string;
  supplyPhase: SupplyPhase;
  /**
   * Job site region code (supplier regions, 2026-12-04): prices come from suppliers serving it.
   * Blank = the installer company's region (companyRegion); both blank = every supplier counts.
   */
  region?: string;
  /** The installer company's region, read with the client (not saved with the client). */
  companyRegion?: string;
  /** Average monthly consumption, kWh (from bills; up to 12-month average). */
  monthlyKwh: number;
  assumptions: Assumptions;
  surfaces: SurfaceInput[];
  /** Panel engine id; '' = follow the app's recommendation. */
  panelId: string;
  /** Battery engine id; '' = follow the app's recommendation. */
  batteryId: string;
  /** Fixed inverter (engine id); undefined = Auto, the smallest suitable one per option. */
  inverterId?: string;
  /**
   * The installer's picks for one option only (the Use buttons on an option card), by engine id.
   * Anything not picked follows the option's tier: Good cheapest compatible, Better 2nd pick, Best top pick.
   */
  optionPicks?: Partial<Record<OptionLabel, OptionPick>>;
  selectedOption: OptionLabel;
  /** Engineer overrides keyed by `${option}:${checkCode}`. */
  overrides: Record<string, Override>;
  /** BOM edits keyed by `${option}:${itemId}`. */
  bomEdits: Record<string, { qty?: number; unitPricePhp?: number | null }>;
  /** Extra lines the installer added, per option. */
  bomExtra: Record<string, BomLine[]>;
  /** Quote terms (markup, labour, permits, contingency, validity, warranties). Not part of the design. */
  quoteTerms?: QuoteTermsInput;
  /** Permit drawing settings (title block and cable runs). Not part of the design. */
  drawing?: DrawingInfo;
  cloud?: CloudLink;
  /** The ready-made sample client (sample-data.ts): own equipment and example prices, never saved. */
  sample?: boolean;
}

/** Title-block fields and estimated one-way cable runs for the permit drawings (E-7 voltage drop). */
export interface DrawingInfo {
  siteAddress?: string;
  revision?: string;
  /** YYYY-MM-DD; blank = today. */
  date?: string;
  pvStringM?: number;
  batteryM?: number;
  acM?: number;
}

export type QuoteTermsInput = Omit<QuoteTerms, 'issuedOn'> & {
  /** The installer typed a labour price for this quote; otherwise the company's standard rates apply. */
  laborManual?: boolean;
  /** Same for permits. */
  permitsManual?: boolean;
  /**
   * Price with the older markup method (markup + labour + permits + contingency) instead of doc 07's
   * turnkey build-up. Off by default since 3 Dec 2026. `pricing` (when set) holds this quote's own
   * turnkey rates; absent = the company's pricing defaults.
   */
  markupMethod?: boolean;
};
export const defaultTerms = (): QuoteTermsInput => ({ ...DEFAULT_TERMS, warranties: {} });

/**
 * Supplier prices the app uses: each supplier's latest price per item, the cheapest per item picked
 * like the server does (VAT-adjusted, mounting as one supplier's set; Billy, 2026-11-30).
 *
 * Billy 2026-12-02: no price list is built into the website code any more (anyone could read it
 * there). After sign-in, owners, engineers and sales load them from the database
 * (cloud/prices.ts, the same latest_prices view save-design reads); crew get none. Empty until then.
 */
export let OFFERS: PriceEntry[] = [];
/** One price per item without a job quantity (pallet prices left out where a per-piece price exists). */
export let PRICES: PriceEntry[] = [];
/** Every supplier's offers, before the job's region narrows them (OFFERS). */
let ALL_OFFERS: PriceEntry[] = [];
let OFFERS_REGION: string | undefined;
export function setOffers(offers: PriceEntry[]): void {
  useSampleCatalog(false);
  ALL_OFFERS = offers;
  OFFERS_REGION = undefined;
  OFFERS = offers;
  PRICES = pickPrices(offers);
}

/** The job's region: the client's, else the installer company's (blank = none). */
export const jobRegion = (p: Pick<ProjectState, 'region' | 'companyRegion'>): string | undefined => p.region || p.companyRegion || undefined;

/**
 * Narrows OFFERS and PRICES to the suppliers serving this job's region (Billy 2026-12-04), the same
 * way save-design does; another region's price only when no local supplier has the item.
 */
export function useJobRegion(region: string | undefined): void {
  if (region === OFFERS_REGION) return;
  OFFERS_REGION = region;
  OFFERS = regionalOffers(ALL_OFFERS, region);
  PRICES = pickPrices(OFFERS);
}

export const PANELS = [catalog.TCL_615, ...datasheets.DATASHEET_PANELS, ...dah.DAH_PANELS, ...jinko590.JINKO_590_PANELS, ...datasheets202612.DATASHEET_PANELS_2026_12];
export const INVERTERS = [...goodwe6k.GOODWE_6K_INVERTERS, ...datasheets.DATASHEET_INVERTERS, catalog.GOODWE_ES_UNIQ_12K, ...sofar.SOFAR_INVERTERS, ...deye.DEYE_INVERTERS, ...deye12.DEYE_SG01LP1_INVERTERS, ...deye202612.DEYE_2026_12_INVERTERS, catalog.GOODWE_GW12K_ET];
export const BATTERIES = [catalog.TIANNENG_16, catalog.TIANNENG_5, ...dyness.DYNESS_BATTERIES, ...dynessPowerbrick.DYNESS_POWERBRICKS, ...sofar.SOFAR_BATTERIES];

/** The real equipment and prices, put aside while the sample client is on screen. */
let real: { lists: unknown[][]; offers: PriceEntry[] } | null = null;
const fill = (list: unknown[], items: unknown[]) => void list.splice(0, list.length, ...items);

/**
 * Swaps the equipment lists and prices to the sample client's own set and back. equipment() calls it for every
 * design with that design's `sample` flag, so a real client never sees an example price and the sample never
 * shows a supplier's. Loading real prices or specs switches back first; the next sample design switches again.
 */
export function useSampleCatalog(on: boolean): void {
  if (on === !!real) return;
  const lists: unknown[][] = [PANELS, INVERTERS, BATTERIES];
  if (on) {
    real = { lists: lists.map((l) => [...l]), offers: ALL_OFFERS };
    [SAMPLE_PANELS, SAMPLE_INVERTERS, SAMPLE_BATTERIES].forEach((items, i) => fill(lists[i]!, items));
    ALL_OFFERS = sampleOffers();
  } else {
    const back = real!;
    back.lists.forEach((items, i) => fill(lists[i]!, items));
    ALL_OFFERS = back.offers;
    real = null;
  }
  OFFERS_REGION = undefined;
  OFFERS = ALL_OFFERS;
  PRICES = pickPrices(ALL_OFFERS);
}

/**
 * Specs from the catalog table after sign-in, the same rows save-design designs with (migration 50, 2026-12-04).
 * Products added after this build join the lists. A built-in product takes the table's values too, so a
 * datasheet read and checked there (no "(specs unverified)" tag) shows on Sizing as it will be saved;
 * fields the table lacks (compatible batteries, brand flags) keep the built-in values.
 * Returns how many products were added or changed.
 */
const REQUIRED: Record<'panel' | 'inverter' | 'battery', string[]> = {
  panel: ['watts', 'vocV', 'vmpV', 'iscA', 'impA', 'lengthMm', 'widthMm'],
  inverter: ['acKw', 'mpptCount', 'inputsPerMppt', 'maxDcV', 'maxInputCurrentPerMpptA', 'maxIscPerMpptA', 'maxPvKwp'],
  battery: ['nominalV', 'ah', 'kwh'],
};
export function addCatalogSpecs(rows: { type: string; engine_key: string | null; specs: unknown }[]): number {
  useSampleCatalog(false);
  let added = 0;
  for (const r of rows) {
    const t = r.type as 'panel' | 'inverter' | 'battery';
    const s = r.specs as Record<string, unknown> | null;
    if (!REQUIRED[t] || !r.engine_key || !s || s.id !== r.engine_key || !REQUIRED[t].every((k) => typeof s[k] === 'number')) continue;
    const list = (t === 'panel' ? PANELS : t === 'inverter' ? INVERTERS : BATTERIES) as unknown as Record<string, unknown>[];
    const at = list.findIndex((x) => x.id === r.engine_key);
    if (at >= 0) {
      const old = list[at]!;
      const merged: Record<string, unknown> = { ...old, ...s };
      // Checked in the table = no flag there; the built-in flag must not survive the merge.
      if (s.specsUnverified === true) merged.specsUnverified = true;
      else delete merged.specsUnverified;
      if (Array.isArray(old.compatibleBatteryIds) || Array.isArray(s.compatibleBatteryIds))
        merged.compatibleBatteryIds = [...new Set([...((old.compatibleBatteryIds as string[]) ?? []), ...((s.compatibleBatteryIds as string[]) ?? [])])];
      if (JSON.stringify(merged) === JSON.stringify(old)) continue;
      list[at] = merged;
      added++;
      continue;
    }
    if (t === 'inverter' && !Array.isArray(s.compatibleBatteryIds)) s.compatibleBatteryIds = [];
    list.push(s);
    added++;
  }
  return added;
}

/**
 * Products the ARMINO4 team hid (status 'retired', migration 83: no datasheet; hidden_no_price, migration 84). They leave the
 * built-in lists after sign-in; a datasheet upload or a price brings them back. Returns how many were removed.
 */
export function removeRetired(keys: string[]): number {
  useSampleCatalog(false);
  const hidden = new Set(keys);
  let removed = 0;
  for (const list of [PANELS, INVERTERS, BATTERIES] as { id: string }[][]) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (hidden.has(list[i]!.id)) {
        list.splice(i, 1);
        removed++;
      }
    }
  }
  return removed;
}

/**
 * On the supplier's price list but without datasheet values in the app yet, so the safety checks
 * cannot run on them. Shown greyed out in the pickers until their datasheets are added.
 */
export const NEEDS_DATASHEET: Record<'panel' | 'inverter' | 'battery', string[]> = {
  panel: [],
  inverter: [],
  battery: [],
};

export const SURFACE_TYPES: SurfaceType[] = ['roof', 'wall', 'carport'];
export const DIRECTIONS: Direction[] = ['unknown', 'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'flat'];

/** Reference residence (doc 04) with the Rev B site: west wall dropped, carport added. Real Nov 2026 bill: 1,566 kWh. */
export function referenceProject(): ProjectState {
  return {
    clientName: 'Reference residence (doc 04, Rev B)',
    supplyPhase: 'single',
    monthlyKwh: 1566,
    assumptions: { ...DEFAULT_ASSUMPTIONS },
    surfaces: [
      { id: 'roof1', name: 'Roof 1', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 16, panelsPerRow: 7 },
      { id: 'roof2', name: 'Roof 2', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
      { id: 'carport', name: 'Carport', type: 'carport', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
    ],
    panelId: '',
    batteryId: '',
    selectedOption: 'Good',
    overrides: {},
    bomEdits: {},
    bomExtra: {},
  };
}

const KEY = 'armino4-solar:project:v1';
const CLOUD_KEY = 'armino4-solar:cloud-draft:v1';

export function loadProject(): ProjectState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return withDefaults({ ...referenceProject(), ...(JSON.parse(raw) as ProjectState) });
  } catch {
    /* storage unavailable */
  }
  return referenceProject();
}

export function saveProject(p: ProjectState): void {
  if (p.sample) return;
  try {
    if (p.cloud) localStorage.setItem(CLOUD_KEY, JSON.stringify(p));
    else localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
}

/**
 * With usage from the appliance list (2026-12-02), the list sets the monthly kWh, night share and brownout
 * loads. Run after every change so the screens, the save and the quote all see the same figures.
 */
export function withLoadList(p: ProjectState): ProjectState {
  const x = applyLoadList({ monthlyKwh: p.monthlyKwh, assumptions: p.assumptions });
  return x.monthlyKwh === p.monthlyKwh && x.assumptions === p.assumptions ? p : { ...p, monthlyKwh: x.monthlyKwh, assumptions: x.assumptions };
}

/** Projects stored before a new assumption existed get its default (e.g. cloudyFactor, 30 Nov 2026). */
function withDefaults(p: ProjectState): ProjectState {
  // A draft kept on this device may have the removed Near-zero option selected: use Best, the closest one.
  const selectedOption = OPTION_LABELS.includes(p.selectedOption) ? p.selectedOption : 'Best';
  return { ...p, selectedOption, assumptions: { ...DEFAULT_ASSUMPTIONS, ...p.assumptions } };
}

/** Unsaved edits to a cloud client survive a page reload on this device. */
export function loadCloudDraft(clientId: string): ProjectState | null {
  try {
    const raw = localStorage.getItem(CLOUD_KEY);
    const p = raw ? (JSON.parse(raw) as ProjectState) : null;
    return p?.cloud?.clientId === clientId ? withDefaults(p) : null;
  } catch {
    return null;
  }
}

export function clearCloudDraft(): void {
  try {
    localStorage.removeItem(CLOUD_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** UUIDs so a surface keeps its id when it is saved to the database. */
export function newSurfaceId(): string {
  return crypto.randomUUID();
}
