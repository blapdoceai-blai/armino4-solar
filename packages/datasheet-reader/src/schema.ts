import { z } from 'zod';
import type { BatteryReading, DatasheetItemType, DatasheetReading, InverterReading, PanelReading } from '../../solar-engine/src/datasheet-reading.ts';

/**
 * What Claude reads off one datasheet. Field names are snake_case for the model; toReading() turns
 * them into the engine's DatasheetReading. Null = not printed on the sheet (never a guess).
 */
const n = (d: string) => z.number().nullable().describe(d);

const Evidence = z
  .array(
    z.object({
      field: z.string().describe('The field name from values, e.g. "voc_v"'),
      page: z.number().int().nullable().describe('PDF page number (1-based) where the value is printed; null for a photo'),
      printed: z.string().describe('The text exactly as printed, with its label and unit, e.g. "Open Circuit Voltage (Voc) 48.90 V"'),
    }),
  )
  .describe('One entry for every non-null value, so a reviewer can find it on the sheet');

const Common = {
  is_datasheet_for_this_type: z.boolean().describe('True only if this is a datasheet (or label) for the kind of product asked about'),
  sheet_product: z
    .enum(['panel', 'inverter', 'battery', 'other'])
    .describe('What the sheet is actually for: panel, inverter, battery, or other (not a datasheet, or another kind of product)'),
  model_on_sheet: z.string().nullable().describe('The model name or code printed on the sheet that matches the product asked about'),
  column_used: z
    .string()
    .nullable()
    .describe('When the sheet covers several models or power classes, the column or row used (e.g. "630 W column", "SUN-10K"). Null if only one'),
  model_matches: z.boolean().describe('True if the sheet lists the exact model asked about; false if you had to use the closest one or none'),
  models_on_sheet: z
    .array(z.string())
    .describe('Every model the sheet has its own column or row for, as its full code without line breaks (expand shorthand: "SUN-7/7.6/8K-SG06LP1" -> "SUN-7K-SG06LP1", "SUN-7.6K-SG06LP1", "SUN-8K-SG06LP1"). One entry for a one-model sheet'),
  asked_is_series: z
    .boolean()
    .describe('True only if the model asked about is a series or family name that covers several of models_on_sheet (e.g. "SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3"), not one model'),
};

/**
 * Notes for the reviewer, often a supplier's salesperson: one plain sentence each, and when a note offers
 * another value for a field, that field and value so the review screen can show a "Use this" button.
 * Plain fields (no nullable) so the API's union limit is not touched.
 */
function notesFor<F extends string>(fields: readonly [F, ...F[]]) {
  return z
    .array(
      z.object({
        text: z
          .string()
          .describe('One short plain sentence (under 30 words) a solar shop salesperson understands: no jargon like C-rate, Isc, NOCT; say what to look at'),
        field: z.enum([...fields, 'none'] as [F | 'none', ...(F | 'none')[]]).describe('The value this note is about, or none'),
        suggested_value: z.number().describe('Another value for that field the reviewer may want instead (same unit as the field); 0 if the note offers none'),
      }),
    )
    .describe('Anything ambiguous, cut off, or that a reviewer should check. Empty if none.');
}

const PANEL_FIELDS = [
  'watts', 'voc_v', 'vmp_v', 'isc_a', 'imp_a', 'temp_coeff_voc_pct', 'temp_coeff_pmax_pct', 'max_series_fuse_a', 'length_mm', 'width_mm',
  'max_system_voltage_v', 'product_warranty_years',
] as const;
const BATTERY_FIELDS = ['nominal_v', 'ah', 'kwh', 'max_charge_a', 'max_discharge_a', 'cycle_life', 'dod_pct', 'warranty_years'] as const;

export interface ReaderNote {
  text: string;
  field: string;
  suggested_value: number;
}

export const PanelExtractionSchema = z.object({
  ...Common,
  notes: notesFor(PANEL_FIELDS),
  values: z.object({
    watts: n('Rated maximum power Pmax at STC for the exact model, W'),
    voc_v: n('Open-circuit voltage Voc at STC, V'),
    vmp_v: n('Maximum power voltage Vmp at STC, V'),
    isc_a: n('Short-circuit current Isc at STC, A'),
    imp_a: n('Maximum power current Imp at STC, A'),
    temp_coeff_voc_pct: n('Temperature coefficient of Voc, %/°C (negative, e.g. -0.25)'),
    temp_coeff_pmax_pct: n('Temperature coefficient of Pmax, %/°C (negative, e.g. -0.29)'),
    max_series_fuse_a: n('Maximum series fuse rating, A'),
    length_mm: n('Module length (the long side), mm'),
    width_mm: n('Module width (the short side), mm'),
    max_system_voltage_v: n('Maximum system voltage, V'),
    product_warranty_years: n('Product (workmanship) warranty, years'),
  }),
  evidence: Evidence,
});

/**
 * Inverters have too many values for nullable fields: the API allows at most 16 parameters with union types
 * (live 400 on 2026-12-04, "20 parameters with type arrays or anyOf"). So inverter values are plain numbers,
 * 0 when not printed, and every value not printed is also named in not_printed. toReading() turns both into null.
 */
const req = (d: string) => z.number().describe(`${d}. 0 if not printed (and list it in not_printed)`);

const INVERTER_FIELDS = [
  'ac_kw', 'battery_voltage_min_v', 'battery_voltage_max_v', 'max_battery_current_a', 'mppt_count', 'inputs_per_mppt',
  'mppt_min_v', 'mppt_max_v', 'max_dc_v', 'max_input_current_per_mppt_a', 'max_isc_per_mppt_a', 'max_pv_kw',
  'max_ac_output_a', 'max_ac_input_a', 'ac_pass_through_a',
] as const;
export type InverterNumberField = (typeof INVERTER_FIELDS)[number];

const Mppt = z.object({
  inputs: z.number().describe('String inputs on this MPPT'),
  max_input_current_a: z.number().describe('Max input (operating) current of this MPPT, A'),
  max_isc_a: z.number().describe('Max short-circuit current of this MPPT, A'),
});

export const InverterExtractionSchema = z.object({
  ...Common,
  notes: notesFor(INVERTER_FIELDS),
  values: z.object({
    phase: z.enum(['single', 'three']).describe('AC grid connection: single-phase or three-phase'),
    ac_kw: req('Rated AC output power, kW (convert W to kW)'),
    battery_type: z
      .enum(['LV', 'HV', 'none'])
      .describe('LV = 48 V low-voltage battery (range up to about 60–70 V); HV = high-voltage battery; none = grid-tie inverter with no battery port'),
    battery_voltage_min_v: req('Battery voltage range minimum, V'),
    battery_voltage_max_v: req('Battery voltage range maximum, V'),
    max_battery_current_a: req('Max battery charge/discharge current, A (the lower of the two if they differ)'),
    mppt_count: req('Number of MPP trackers'),
    inputs_per_mppt: req('String inputs per MPPT when every tracker has the same number; 0 if they differ'),
    mppt_min_v: req('MPPT voltage range minimum, V (not the start-up voltage). If a full-load MPPT range is printed, use it'),
    mppt_max_v: req('MPPT voltage range maximum, V'),
    max_dc_v: req('Maximum DC (PV) input voltage, V'),
    max_input_current_per_mppt_a: req('Max PV input current per MPPT, A, when every tracker is the same; 0 if they differ'),
    max_isc_per_mppt_a: req('Max PV short-circuit current per MPPT, A, when every tracker is the same; 0 if they differ'),
    mppts: z
      .array(Mppt)
      .describe('One entry per MPPT, MPPT 1 first, only when trackers differ (e.g. "36+18+18 A" or strings "2+1+1"). Empty when all trackers are the same'),
    max_pv_kw: req(
      'Largest PV array the inverter accepts, kW (DC side): use "Max. PV access power" or "Max. PV array power" when printed, otherwise "Max. PV input power" (e.g. 20000 W = 20)',
    ),
    max_ac_output_a: req('Max AC output current, A. When printed as a pair like "40/38.3" (input/output), the second number'),
    max_ac_input_a: req('Max AC input current from the grid, A. When printed as a pair like "40/38.3" (input/output), the first number'),
    ac_pass_through_a: req('Max grid pass-through / bypass current to loads, A'),
  }),
  not_printed: z.array(z.enum(INVERTER_FIELDS)).describe('Every value above that is not printed on the sheet for this model (its value is 0). Empty if all are printed'),
  evidence: Evidence,
});

export const BatteryExtractionSchema = z.object({
  ...Common,
  notes: notesFor(BATTERY_FIELDS),
  values: z.object({
    nominal_v: n('Nominal voltage of one battery (module or pack as sold), V'),
    ah: n('Nominal capacity, Ah'),
    kwh: n('Nominal energy of one battery as sold, kWh (convert Wh to kWh)'),
    max_charge_a: n('Recommended (standard) continuous charge current, A: not the peak or max C-rate row. Use the max only if no recommended value is printed'),
    max_discharge_a: n('Recommended (standard) continuous discharge current, A: not the peak or max C-rate row. Use the max only if no recommended value is printed'),
    ip: z.string().nullable().describe('Ingress protection, e.g. "IP65"'),
    cycle_life: n('Cycle life as printed (e.g. 6000)'),
    dod_pct: n('Depth of discharge the cycle life or usable energy is rated at, % (e.g. 95)'),
    warranty_years: n('Product warranty, years'),
    inverter_brands_listed: z.array(z.string()).nullable().describe('Inverter brands the sheet lists as compatible; null if none listed'),
  }),
  evidence: Evidence,
});

export type PanelExtraction = z.infer<typeof PanelExtractionSchema>;
export type InverterExtraction = z.infer<typeof InverterExtractionSchema>;
export type BatteryExtraction = z.infer<typeof BatteryExtractionSchema>;
export type DatasheetExtraction = PanelExtraction | InverterExtraction | BatteryExtraction;

export const SCHEMAS = { panel: PanelExtractionSchema, inverter: InverterExtractionSchema, battery: BatteryExtractionSchema } as const;

/** snake_case model output -> engine reading (camelCase). */
export function toReading(type: DatasheetItemType, x: DatasheetExtraction): DatasheetReading {
  if (type === 'panel') {
    const v = (x as PanelExtraction).values;
    const r: PanelReading = {
      watts: v.watts, vocV: v.voc_v, vmpV: v.vmp_v, iscA: v.isc_a, impA: v.imp_a,
      tempCoeffVocPct: v.temp_coeff_voc_pct, tempCoeffPmaxPct: v.temp_coeff_pmax_pct, maxSeriesFuseA: v.max_series_fuse_a,
      lengthMm: v.length_mm, widthMm: v.width_mm, maxSystemVoltageV: v.max_system_voltage_v, productWarrantyYears: v.product_warranty_years,
    };
    return r;
  }
  if (type === 'inverter') {
    const ex = x as InverterExtraction;
    const v = ex.values;
    const missing = new Set<string>(ex.not_printed ?? []);
    // 0 or listed as not printed = not on the sheet (no inverter value is really 0).
    const num = (f: InverterNumberField): number | null => {
      const val = v[f];
      return missing.has(f) || typeof val !== 'number' || !(val > 0) ? null : val;
    };
    const mppts = (v.mppts ?? []).filter((m) => m.max_input_current_a > 0 || m.max_isc_a > 0 || m.inputs > 0);
    const r: InverterReading = {
      phase: v.phase ?? null, acKw: num('ac_kw'), batteryType: v.battery_type ?? null,
      batteryVoltageMinV: num('battery_voltage_min_v'), batteryVoltageMaxV: num('battery_voltage_max_v'),
      maxBatteryCurrentA: num('max_battery_current_a'), mpptCount: num('mppt_count'), inputsPerMppt: num('inputs_per_mppt'),
      mpptMinV: num('mppt_min_v'), mpptMaxV: num('mppt_max_v'), maxDcV: num('max_dc_v'),
      maxInputCurrentPerMpptA: num('max_input_current_per_mppt_a'), maxIscPerMpptA: num('max_isc_per_mppt_a'),
      mppts: mppts.length
        ? mppts.map((m) => ({ inputs: m.inputs > 0 ? m.inputs : null, maxInputCurrentA: m.max_input_current_a > 0 ? m.max_input_current_a : null, maxIscA: m.max_isc_a > 0 ? m.max_isc_a : null }))
        : null,
      maxPvKw: num('max_pv_kw'), maxAcOutputA: num('max_ac_output_a'), maxAcInputA: num('max_ac_input_a'), acPassThroughA: num('ac_pass_through_a'),
    };
    return r;
  }
  const v = (x as BatteryExtraction).values;
  const r: BatteryReading = {
    nominalV: v.nominal_v, ah: v.ah, kwh: v.kwh, maxChargeA: v.max_charge_a, maxDischargeA: v.max_discharge_a, ip: v.ip,
    cycleLife: v.cycle_life, dodPct: v.dod_pct, warrantyYears: v.warranty_years, inverterBrandsListed: v.inverter_brands_listed,
  };
  return r;
}

/** Snake-case field name from the model -> engine field name (for evidence lookups in the review screen). */
export const toReadingField = (f: string) => f.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/**
 * Step one when only the file is given (no type, brand or model typed in): what the sheet is and which models it
 * covers. Each model then becomes its own product and is read on its own. Plain fields, no unions.
 */
export const IdentifySchema = z.object({
  sheet_product: z
    .enum(['panel', 'inverter', 'battery', 'other'])
    .describe('What the sheet is mainly for: a solar panel, a solar inverter (grid-tie or hybrid), a battery for a solar inverter, or other (not a datasheet, or another kind of product). A sheet with several kinds: the main one; each model says its own kind'),
  is_price_list: z
    .boolean()
    .describe('True if the file is a supplier or distributor price list or price quotation (product lines with peso prices, often many brands) rather than a technical datasheet'),
  price_list_supplier: z.string().describe('For a price list: the supplier or distributor company name as printed. Empty otherwise or if not printed'),
  brand: z.string().describe('The manufacturer brand as printed (e.g. "Deye", "JA Solar"). Empty if not printed'),
  models: z
    .array(
      z.object({
        code: z.string().describe('The full model code without line breaks'),
        product: z
          .enum(['panel', 'inverter', 'battery', 'other'])
          .describe('What this model is: on a sheet with inverters and batteries together, each model gets its own kind'),
      }),
    )
    .describe(
      'Every model the sheet has its own column or row for; expand shorthand ("SUN-7/7.6/8K-SG06LP1" -> "SUN-7K-SG06LP1", "SUN-7.6K-SG06LP1", "SUN-8K-SG06LP1"; "JAM66D45 610-630/LB" in 5 W steps -> each wattage as its own code). Empty if none is printed',
    ),
  sure: z.boolean().describe('True only if the product kind, the brand and every model code are clearly printed on the sheet'),
  notes: z.array(z.string()).describe('Plain sentences on anything unclear (cut off, unreadable, several products). Empty if none'),
});
export type DatasheetIdentity = z.infer<typeof IdentifySchema>;

// ---------------------------------------------------------------- supplier price lists (one read per upload)
const VAT = z.enum(['inclusive', 'exclusive', 'not_stated']);

/** A supplier's price list: every priced line, as printed. No nullable fields (0 / '' = not printed). */
export const PriceListSchema = z.object({
  supplier_name: z.string().describe('The supplier company name as printed on the list. Empty if not printed'),
  price_date: z.string().describe('The date the prices are for, as YYYY-MM-DD. Empty if no date is printed'),
  vat: VAT.describe('Whether the prices on the list include 12% VAT, as stated on the list (e.g. "VAT inclusive", "VAT ex", "plus VAT"). not_stated if the list does not say'),
  lines: z
    .array(
      z.object({
        text: z.string().describe('The line as printed, shortened to the product name and model (no price)'),
        category: z
          .enum(['panel', 'inverter', 'battery', 'mounting', 'cable', 'protection', 'other'])
          .describe('panel, inverter or battery for solar systems; mounting (rails, clamps, hooks); cable (PV wire, battery cable, MC4 and other connectors); protection (breakers, fuses, SPD, ATS, enclosures); other'),
        brand: z.string().describe('The brand as printed, or the brand of the section heading the line is under. Empty if none'),
        model: z.string().describe('The full model code as printed, without line breaks. For a cable or part without a code, its size or type (e.g. "4 mm² PV wire"). Empty if none'),
        price: z.number().describe('The unit price in pesos, as printed (e.g. 12,500.00 -> 12500). 0 if no price is printed on this line'),
        unit: z.string().describe('What the price is per, as printed (pc, pair, meter, roll, set). Empty if not printed'),
        vat: VAT.describe('This line\'s own VAT note if it differs from the list; otherwise the same as the list'),
        min_qty: z.number().describe('A minimum order printed for this price (e.g. "min. 10 pcs" -> 10). 0 if none'),
      }),
    )
    .describe('Every line that has a price, in the order printed. When a range is priced the same ("JA 610-630 W"), one line per model'),
  notes: z.array(z.string()).describe('Plain sentences on anything unclear (cut off, prices that look wrong, a price per pair or per box). Empty if none'),
});
export type PriceListExtraction = z.infer<typeof PriceListSchema>;
