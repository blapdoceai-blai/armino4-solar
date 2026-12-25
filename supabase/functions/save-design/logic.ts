// Pure logic for save-design: validate the request, turn database rows into engine inputs,
// run the engine and shape the bundle for public.save_design_bundle. No I/O here (tested in logic_test.ts).

// Generated bundle of packages/solar-engine (npm run bundle:edge -w @armino4/solar-engine).
import * as engineJs from '../_shared/solar-engine.js';

// The bundle is plain JS; these are the parts used here (types live in packages/solar-engine/src).
interface EngineApi {
  DEFAULT_ASSUMPTIONS: Record<string, unknown>;
  catalog: { AVOID_BRANDS: string[]; PRICES: { itemId: string; description: string }[] };
  computeProject(input: unknown): { engineVersion: string };
  cleanBackupLoads(raw: unknown): unknown[] | undefined;
  cleanLoadList(raw: unknown): unknown[] | undefined;
  applyLoadList<T extends { monthlyKwh: number; assumptions: unknown }>(x: T): T;
  regionalOffers<T>(offers: T[], jobRegion: string | null | undefined): T[];
  pickPrices<T extends { itemId: string; unitPricePhp: number; supplier: string; priceDate: string }>(offers: T[]): T[];
  toDesignBundle(
    result: unknown,
    ctx: { clientId: string; siteId: string; panel: unknown; batteryId: string; knownItemIds: (id: string) => boolean },
  ): DesignBundle;
}
export const engine = engineJs as unknown as EngineApi;

export type Json = Record<string, unknown>;
export interface DesignBundle {
  client_id: string;
  site_id: string;
  engine_version: string;
  designs: Json[];
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECTIONS = ['panels', 'inverter', 'battery', 'mounting', 'dc', 'protection', 'ac', 'earthing', 'other'];
const LABELS = ['Good', 'Better', 'Best', 'Near-zero'];

export const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

export interface SaveRequest {
  clientId: string;
  siteId: string;
  monthlyKwh: number;
  panelId: string;
  batteryId: string;
  /** Fixed inverter (catalog engine key); null = auto per option. */
  inverterId: string | null;
  /** Which of panel / battery follow the app's recommendation (kept so a reopened client still follows it). */
  auto: { panel: boolean; battery: boolean };
  assumptions: Json;
  bomEdits: Record<string, { qty?: number; unitPricePhp?: number | null }>;
  bomExtra: Record<string, Json[]>;
  /**
   * Good / Better / Best equipment tiers (2026-12-02): each option's own panel, battery and inverter
   * rule, as the app picked them. Left out: every option uses panelId / batteryId.
   */
  optionEquipment: Record<string, OptionEquipmentRequest>;
}

export interface OptionEquipmentRequest {
  panelId: string;
  batteryId: string;
  inverterRule: 'top' | 'second' | 'cheapest';
  /** This option's own fixed inverter (engine key). */
  inverterId?: string;
  /** Which items are the installer's own picks for this option (kept so a reopened client keeps them). */
  picked?: { panel?: boolean; battery?: boolean; inverter?: boolean };
}

const RULES = ['top', 'second', 'cheapest'];
function cleanOptionEquipment(raw: unknown): SaveRequest['optionEquipment'] {
  const out: SaveRequest['optionEquipment'] = {};
  if (!isObj(raw)) return out;
  for (const label of LABELS) {
    const e = raw[label];
    if (!isObj(e) || typeof e.panel_id !== 'string' || typeof e.battery_id !== 'string') continue;
    const picked = isObj(e.picked) ? e.picked : {};
    out[label] = {
      panelId: e.panel_id.slice(0, 100),
      batteryId: e.battery_id.slice(0, 100),
      inverterRule: RULES.includes(String(e.inverter_rule)) ? (e.inverter_rule as OptionEquipmentRequest['inverterRule']) : 'top',
      ...(typeof e.inverter_id === 'string' && e.inverter_id ? { inverterId: e.inverter_id.slice(0, 100) } : {}),
      picked: { panel: picked.panel === true, battery: picked.battery === true, inverter: picked.inverter === true },
    };
  }
  return out;
}

/** Returns the cleaned request, or an error message for a 400. */
export function parseRequest(body: unknown): SaveRequest | string {
  if (!isObj(body)) return 'Body must be a JSON object';
  const clientId = typeof body.client_id === 'string' && UUID.test(body.client_id) ? body.client_id : null;
  const siteId = typeof body.site_id === 'string' && UUID.test(body.site_id) ? body.site_id : null;
  if (!clientId || !siteId) return 'client_id and site_id are required';
  const monthlyKwh = num(body.monthly_kwh);
  if (monthlyKwh === null || monthlyKwh <= 0 || monthlyKwh > 1e6) return 'monthly_kwh must be a positive number';
  if (typeof body.panel_id !== 'string' || typeof body.battery_id !== 'string') return 'panel_id and battery_id are required';
  // With usage from the appliance list, the list (not the browser's figure) sets the monthly kWh, the
  // night share and the brownout loads, the same way the web app does (engine applyLoadList).
  const usage = engine.applyLoadList({ monthlyKwh, assumptions: cleanAssumptions(body.assumptions) });
  return {
    clientId,
    siteId,
    monthlyKwh: usage.monthlyKwh,
    panelId: body.panel_id,
    batteryId: body.battery_id,
    inverterId: typeof body.inverter_id === 'string' && body.inverter_id ? body.inverter_id : null,
    auto: { panel: body.panel_auto === true, battery: body.battery_auto === true },
    assumptions: usage.assumptions,
    bomEdits: cleanEdits(body.bom_edits),
    bomExtra: cleanExtra(body.bom_extra),
    optionEquipment: cleanOptionEquipment(body.option_equipment),
  };
}

/** Only known assumption keys, numbers within sane bounds; anything else falls back to the default. */
export function cleanAssumptions(raw: unknown): Json {
  const d = engine.DEFAULT_ASSUMPTIONS;
  const out: Json = { ...d };
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(d)) {
    if (typeof v === 'number') {
      const n = num(raw[k]);
      if (n !== null && n >= 0 && n < 1e6) out[k] = n;
    } else if (typeof v === 'string' && typeof raw[k] === 'string') out[k] = String(raw[k]).slice(0, 40);
  }
  if (out.exportMode !== 'net-metering') out.exportMode = 'zero';
  // The client's electric utility (2026-12-07): Meralco when missing (older designs, doc 04).
  if (typeof raw.utilityId === 'string' && /^[a-z0-9-]{1,40}$/.test(raw.utilityId)) out.utilityId = raw.utilityId;
  if (typeof raw.utilityName === 'string' && raw.utilityName.trim()) out.utilityName = raw.utilityName.trim().slice(0, 80);
  // ATS instead of the manual changeover (2026-12-25); anything else is the manual one.
  if (raw.transferSwitch === 'ats') out.transferSwitch = 'ats';
  // Brownout loads (2026-12-01): a list, not a number; anything else keeps the default list.
  const loads = engine.cleanBackupLoads(raw.backupLoads);
  if (loads) out.backupLoads = loads;
  if ((out.backupEfficiency as number) > 1) out.backupEfficiency = d.backupEfficiency;
  // Load list builder (2026-12-02): usage from the client's appliances instead of bills.
  if (out.usageSource !== 'appliances') out.usageSource = 'bill';
  const list = engine.cleanLoadList(raw.loadList);
  if (list) out.loadList = list;
  if ((out.loadAllowance as number) > 1) out.loadAllowance = 1;
  return out;
}

function cleanEdits(raw: unknown): SaveRequest['bomEdits'] {
  const out: SaveRequest['bomEdits'] = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw).slice(0, 500)) {
    if (!isObj(v) || !LABELS.includes(k.split(':')[0]!)) continue;
    const e: { qty?: number; unitPricePhp?: number | null } = {};
    const q = num(v.qty);
    if (q !== null && q >= 0) e.qty = q;
    if (v.unitPricePhp === null) e.unitPricePhp = null;
    const p = num(v.unitPricePhp);
    if (p !== null && p >= 0) e.unitPricePhp = p;
    out[k] = e;
  }
  return out;
}

function cleanExtra(raw: unknown): SaveRequest['bomExtra'] {
  const out: SaveRequest['bomExtra'] = {};
  if (!isObj(raw)) return out;
  for (const label of LABELS) {
    const lines = Array.isArray(raw[label]) ? (raw[label] as unknown[]).slice(0, 100) : [];
    out[label] = lines.filter(isObj).flatMap((l) => {
      const qty = num(l.qty);
      const description = typeof l.description === 'string' ? l.description.trim().slice(0, 200) : '';
      if (!description || qty === null || qty < 0) return [];
      const price = num(l.unitPricePhp);
      return [{
        itemId: `extra-${crypto.randomUUID()}`,
        description,
        section: SECTIONS.includes(String(l.section)) ? l.section : 'other',
        qty,
        unitPricePhp: price !== null && price >= 0 ? price : null,
        supplier: typeof l.supplier === 'string' ? l.supplier.slice(0, 100) : null,
        source: 'manual',
        priceDate: typeof l.priceDate === 'string' ? l.priceDate.slice(0, 10) : undefined,
      }];
    });
  }
  return out;
}

export interface DbRows {
  client: { supply_phase: string };
  /** Region code of the job site (client's region, else the company's); null = every supplier counts. */
  jobRegion?: string | null;
  surfaces: { id: string; name: string; type: string; direction: string; orientation_factor: number | string; max_panels: number | null; panels_per_row: number }[];
  items: { id: string; company_id: string | null; type: string; brand: string; model?: string; engine_key: string | null; specs: unknown; avoid: boolean }[];
  prices: {
    catalog_item_id: string;
    price_php: number | string;
    price_date: string;
    valid_until: string | null;
    supplier_name: string;
    company_id: string | null;
    /** What this supplier sells for the item (e.g. another brand of rail); null = the item's own name. */
    description?: string | null;
    /** The price holds only from this quantity (pallet); migration 11. */
    min_qty?: number | null;
    /** Where the supplier delivers (migration 62). */
    supplier_island?: string | null;
    supplier_regions?: string[] | null;
    supplier_nationwide?: boolean | null;
  }[];
  compatibility: { inverter_id: string; battery_id: string }[];
}

/** Runs the engine on database rows. Returns the bundle to store, or an error message for a 400/422. */
export function designBundle(req: SaveRequest, rows: DbRows): DesignBundle | string {
  if (!rows.surfaces.length) return 'Add at least one surface to the site first';

  // Company rows win over shared rows with the same engine id.
  const byKey = new Map<string, DbRows['items'][number]>();
  for (const it of [...rows.items].sort((a, b) => (a.company_id ? 1 : 0) - (b.company_id ? 1 : 0))) {
    if (it.engine_key) byKey.set(it.engine_key, it);
  }
  const keyOfId = new Map<string, string>();
  for (const it of rows.items) if (it.engine_key) keyOfId.set(it.id, it.engine_key);
  const hasSpecs = (it: { specs: unknown } | undefined) => !!it && isObj(it.specs) && Object.keys(it.specs).length > 0;
  const specOf = (key: string, type: string) => {
    const it = byKey.get(key);
    return it && it.type === type && hasSpecs(it) ? (it.specs as Json) : null;
  };
  const panel = specOf(req.panelId, 'panel');
  const battery = specOf(req.batteryId, 'battery');
  if (!panel) return 'Unknown panel';
  if (!battery) return 'Unknown battery';
  if (req.inverterId && !specOf(req.inverterId, 'inverter')) return 'Unknown inverter';
  const perOption: Record<string, Json> = {};
  for (const [label, e] of Object.entries(req.optionEquipment)) {
    const p = specOf(e.panelId, 'panel');
    const b = specOf(e.batteryId, 'battery');
    if (!p) return `Unknown panel for ${label}`;
    if (!b) return `Unknown battery for ${label}`;
    if (e.inverterId && !specOf(e.inverterId, 'inverter')) return `Unknown inverter for ${label}`;
    perOption[label] = { panel: p, battery: b, inverterRule: e.inverterRule, ...(e.inverterId ? { inverterId: e.inverterId } : {}) };
  }
  const inverters = [...byKey.values()].filter((it) => it.type === 'inverter' && hasSpecs(it)).map((it) => it.specs);
  const avoidBrands = [...new Set([...engine.catalog.AVOID_BRANDS, ...rows.items.filter((it) => it.avoid).map((it) => it.brand)])];

  // Each supplier's latest price per item (the latest_prices view), then the cheapest per item
  // (mounting as one supplier's set): engine pickPrices, Billy 2026-11-30. A company's own price for
  // an item replaces the shared lists for that item.
  const companyKeys = new Set(rows.prices.filter((p) => p.company_id).map((p) => keyOfId.get(p.catalog_item_id)));
  const offers = rows.prices.flatMap((p) => {
    const key = keyOfId.get(p.catalog_item_id);
    if (!key || (companyKeys.has(key) && !p.company_id)) return [];
    const description = p.description ?? engine.catalog.PRICES.find((x) => x.itemId === key)?.description ?? byKey.get(key)?.model ?? key;
    return [{ itemId: key, description, unitPricePhp: Number(p.price_php), supplier: p.supplier_name, priceDate: p.price_date, validUntil: p.valid_until ?? undefined, ...(p.min_qty ? { minQty: Number(p.min_qty) } : {}), ...areaOf(p) }];
  });
  // Supplier regions (Billy 2026-12-04): only suppliers serving the job's region; another region's
  // price only when no local supplier has the item (the BOM line then says "add shipping").
  // All offers go to the engine: each option picks for its own panel count (pallet prices only from a full pallet).
  const prices = engine.regionalOffers(offers, rows.jobRegion);

  const input = {
    monthlyKwh: req.monthlyKwh,
    supplyPhase: rows.client.supply_phase,
    assumptions: req.assumptions,
    surfaces: rows.surfaces.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      direction: s.direction,
      orientationFactor: Number(s.orientation_factor),
      maxPanels: s.max_panels ?? 0,
      panelsPerRow: s.panels_per_row,
    })),
    panel,
    battery,
    inverters,
    ...(req.inverterId ? { inverterId: req.inverterId } : {}),
    prices,
    avoidBrands,
    compatibility: rows.compatibility.flatMap((c) => {
      const inverterId = keyOfId.get(c.inverter_id);
      const batteryId = keyOfId.get(c.battery_id);
      return inverterId && batteryId ? [{ inverterId, batteryId }] : [];
    }),
    bomEdits: req.bomEdits,
    bomExtra: req.bomExtra,
    ...(Object.keys(perOption).length ? { perOption } : {}),
  };

  let result;
  try {
    result = engine.computeProject(input);
  } catch (e) {
    return `Sizing failed: ${e instanceof Error ? e.message : String(e)}`;
  }
  const bundle = engine.toDesignBundle(result, {
    clientId: req.clientId,
    siteId: req.siteId,
    panel,
    batteryId: req.batteryId,
    knownItemIds: (id) => byKey.has(id),
  });
  // Keep the screen inputs with each design so the project reopens exactly as saved.
  const inputs = { monthly_kwh: req.monthlyKwh, panel_id: req.panelId, battery_id: req.batteryId, inverter_id: req.inverterId, panel_auto: req.auto.panel, battery_auto: req.auto.battery, bom_edits: req.bomEdits, bom_extra: req.bomExtra, option_equipment: optionEquipmentJson(req.optionEquipment) };
  for (const d of bundle.designs) d.results = { ...(d.results as Json), inputs };
  return bundle;
}

/** The supplier's delivery area from a latest_prices row; nothing before migration 62. */
export function areaOf(p: DbRows['prices'][number]): { area?: { island: string | null; regions: string[]; nationwide: boolean } } {
  if (p.supplier_island === undefined && p.supplier_regions === undefined && p.supplier_nationwide === undefined) return {};
  return { area: { island: p.supplier_island ?? null, regions: p.supplier_regions ?? [], nationwide: p.supplier_nationwide === true } };
}

/** The tier inputs as stored with each design (snake_case, like the request). */
function optionEquipmentJson(x: SaveRequest['optionEquipment']): Json {
  return Object.fromEntries(
    Object.entries(x).map(([label, e]) => [
      label,
      { panel_id: e.panelId, battery_id: e.batteryId, inverter_rule: e.inverterRule, inverter_id: e.inverterId ?? null, picked: e.picked ?? {} },
    ]),
  );
}
