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
  model_on_sheet: z.string().nullable().describe('The model name or code printed on the sheet that matches the product asked about'),
  column_used: z
    .string()
    .nullable()
    .describe('When the sheet covers several models or power classes, the column or row used (e.g. "630 W column", "SUN-10K"). Null if only one'),
  model_matches: z.boolean().describe('True if the sheet lists the exact model asked about; false if you had to use the closest one or none'),
  notes: z.array(z.string()).describe('Anything ambiguous, cut off, or that a reviewer should check. Empty if none.'),
};

export const PanelExtractionSchema = z.object({
  ...Common,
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

const Mppt = z.object({
  inputs: n('String inputs on this MPPT'),
  max_input_current_a: n('Max input (operating) current of this MPPT, A'),
  max_isc_a: n('Max short-circuit current of this MPPT, A'),
});

export const InverterExtractionSchema = z.object({
  ...Common,
  values: z.object({
    phase: z.enum(['single', 'three']).nullable().describe('AC grid connection: single-phase or three-phase'),
    ac_kw: n('Rated AC output power, kW (convert W to kW)'),
    battery_type: z
      .enum(['LV', 'HV', 'none'])
      .nullable()
      .describe('LV = 48 V low-voltage battery (range up to about 60–70 V); HV = high-voltage battery; none = grid-tie inverter with no battery port'),
    battery_voltage_min_v: n('Battery voltage range minimum, V'),
    battery_voltage_max_v: n('Battery voltage range maximum, V'),
    max_battery_current_a: n('Max battery charge/discharge current, A (the lower of the two if they differ)'),
    mppt_count: n('Number of MPP trackers'),
    inputs_per_mppt: n('String inputs per MPPT when every tracker has the same number; null if they differ'),
    mppt_min_v: n('MPPT voltage range minimum, V (not the start-up voltage). If a full-load MPPT range is printed, use it'),
    mppt_max_v: n('MPPT voltage range maximum, V'),
    max_dc_v: n('Maximum DC (PV) input voltage, V'),
    max_input_current_per_mppt_a: n('Max PV input current per MPPT, A, when every tracker is the same; null if they differ'),
    max_isc_per_mppt_a: n('Max PV short-circuit current per MPPT, A, when every tracker is the same; null if they differ'),
    mppts: z
      .array(Mppt)
      .nullable()
      .describe('One entry per MPPT, MPPT 1 first, only when trackers differ (e.g. "36+18+18 A" or strings "2+1+1"). Null when all trackers are the same'),
    max_pv_kw: n('Max PV array input power, kW (DC side, e.g. "Max. PV input power 20000 W" = 20)'),
    max_ac_output_a: n('Max AC output current, A'),
    max_ac_input_a: n('Max AC input current from the grid, A'),
    ac_pass_through_a: n('Max grid pass-through / bypass current to loads, A'),
  }),
  evidence: Evidence,
});

export const BatteryExtractionSchema = z.object({
  ...Common,
  values: z.object({
    nominal_v: n('Nominal voltage of one battery (module or pack as sold), V'),
    ah: n('Nominal capacity, Ah'),
    kwh: n('Nominal energy of one battery as sold, kWh (convert Wh to kWh)'),
    max_charge_a: n('Max continuous charge current, A'),
    max_discharge_a: n('Max continuous discharge current, A'),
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
    const v = (x as InverterExtraction).values;
    const r: InverterReading = {
      phase: v.phase, acKw: v.ac_kw, batteryType: v.battery_type, batteryVoltageMinV: v.battery_voltage_min_v, batteryVoltageMaxV: v.battery_voltage_max_v,
      maxBatteryCurrentA: v.max_battery_current_a, mpptCount: v.mppt_count, inputsPerMppt: v.inputs_per_mppt, mpptMinV: v.mppt_min_v, mpptMaxV: v.mppt_max_v,
      maxDcV: v.max_dc_v, maxInputCurrentPerMpptA: v.max_input_current_per_mppt_a, maxIscPerMpptA: v.max_isc_per_mppt_a,
      mppts: v.mppts?.length ? v.mppts.map((m) => ({ inputs: m.inputs, maxInputCurrentA: m.max_input_current_a, maxIscA: m.max_isc_a })) : null,
      maxPvKw: v.max_pv_kw, maxAcOutputA: v.max_ac_output_a, maxAcInputA: v.max_ac_input_a, acPassThroughA: v.ac_pass_through_a,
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
