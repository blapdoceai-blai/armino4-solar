/**
 * Shape a computed project into the payload the database function `save_design_bundle`
 * stores (designs, arrays, strings, checks, BOM). Catalog rows are referenced by engine id
 * (`catalog_items.engine_key`) and suppliers by name; the database resolves them.
 */
import type { ProjectResult } from './project.js';
import { stringVocCold } from './strings.js';
import type { PanelSpec } from './types.js';

export interface DesignRowPayload {
  option_label: 'Good' | 'Better' | 'Best' | 'Near-zero';
  assumptions: unknown;
  inverter_key: string;
  battery_key: string | null;
  battery_count: number;
  results: Record<string, unknown>;
  arrays: { surface_id: string; panel_key: string; count: number }[];
  strings: { surface_id: string; mppt: number; input: number; series_count: number; parallel_count: number; voc: number; isc: number }[];
  checks: { check_code: string; status: 'pass' | 'warn' | 'fail'; value: string | null; limit: string | null; message: string }[];
  bom_lines: {
    item_key: string | null;
    description: string;
    section: string;
    qty: number;
    unit_price: number | null;
    supplier_name: string | null;
    price_date: string | null;
    source: 'engine' | 'manual';
    sort_order: number;
  }[];
}

export interface DesignBundlePayload {
  client_id: string;
  site_id: string;
  engine_version: string;
  designs: DesignRowPayload[];
}

const str = (x: unknown) => (x === undefined || x === null ? null : String(x));
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

export function toDesignBundle(
  r: ProjectResult,
  ctx: { clientId: string; siteId: string; panel: PanelSpec; batteryId: string; knownItemIds: (id: string) => boolean },
): DesignBundlePayload {
  return {
    client_id: ctx.clientId,
    site_id: ctx.siteId,
    engine_version: r.engineVersion,
    designs: r.options.map(({ option: o, bom, savings }) => ({
      option_label: o.label,
      assumptions: o.assumptions,
      inverter_key: o.inverter.id,
      battery_key: o.batteryCount > 0 ? (o.battery?.id ?? ctx.batteryId) : null,
      battery_count: o.batteryCount,
      results: {
        consumption: r.consumption,
        production: o.production,
        offset: o.offset,
        surplusKwh: o.surplusKwh,
        batteryKwh: o.batteryKwh,
        batteryFillsOnAverageDay: o.batteryFillsOnAverageDay,
        night: o.night,
        socAt6pm: o.socAt6pm,
        brownout: o.brownout ?? null,
        nearZero: o.nearZero ?? null,
        limitedBySite: o.limitedBySite,
        unstrung: o.unstrung,
        savings,
        bomTotalPhp: bom.totalPhp,
        bomSectionTotals: bom.sectionTotals,
      },
      arrays: o.arrays.filter((a) => a.panels > 0).map((a) => ({ surface_id: a.surfaceId, panel_key: (o.panel ?? ctx.panel).id, count: a.panels })),
      strings: o.strings.map((s) => ({
        surface_id: s.surfaceId,
        mppt: s.mppt,
        input: s.input,
        series_count: s.series,
        parallel_count: 1,
        voc: r1(stringVocCold(s.series, o.panel ?? ctx.panel, o.assumptions)),
        isc: r2((o.panel ?? ctx.panel).iscA),
      })),
      checks: o.checks.map((c) => ({ check_code: c.code, status: c.status, value: str(c.value), limit: str(c.limit), message: c.message })),
      bom_lines: bom.lines.map((l, i) => ({
        // The item whose price the line uses (e.g. 'battery-mccb-225' for the 'battery-mccb' line), so price
        // alerts and the cheaper-supplier check look up the supplier's own row for it.
        item_key: l.pricedItemId && ctx.knownItemIds(l.pricedItemId) ? l.pricedItemId : ctx.knownItemIds(l.itemId) ? l.itemId : null,
        description: l.description,
        section: l.section,
        qty: l.qty,
        unit_price: l.unitPricePhp,
        supplier_name: l.supplier,
        price_date: l.priceDate ?? null,
        source: l.source,
        sort_order: i,
      })),
    })),
  };
}
