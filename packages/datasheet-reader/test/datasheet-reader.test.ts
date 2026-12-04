import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { inverterFromReading, panelFromReading, type InverterReading, type PanelReading } from '../../solar-engine/src/index.ts';
import { z } from 'zod';
import {
  SCHEMAS,
  IdentifySchema,
  PriceListSchema,
  DATASHEET_MODEL,
  DatasheetRefusedError,
  extractDatasheet,
  toReading,
  toReadingField,
  type InverterExtraction,
  type PanelExtraction,
} from '../src/index.ts';

const common = { is_datasheet_for_this_type: true, sheet_product: 'panel' as const, model_on_sheet: 'JAM66D45-630/LB', column_used: '630 W column', model_matches: true, models_on_sheet: ['JAM66D45-630/LB'], asked_is_series: false, notes: [] };

const panel: PanelExtraction = {
  ...common,
  values: {
    watts: 630, voc_v: 48.9, vmp_v: 40.7, isc_a: 16.18, imp_a: 15.48, temp_coeff_voc_pct: -0.25, temp_coeff_pmax_pct: -0.29,
    max_series_fuse_a: 35, length_mm: 2382, width_mm: 1134, max_system_voltage_v: 1500, product_warranty_years: 12,
  },
  evidence: [{ field: 'voc_v', page: 2, printed: 'Open Circuit Voltage(Voc) [V] 48.90' }],
};

const inverter: InverterExtraction = {
  ...common,
  model_on_sheet: 'SUN-10K-SG06LP1-EU-CM3',
  column_used: 'SUN-10K',
  values: {
    phase: 'single', ac_kw: 10, battery_type: 'LV', battery_voltage_min_v: 40, battery_voltage_max_v: 60, max_battery_current_a: 220,
    mppt_count: 3, inputs_per_mppt: 0, mppt_min_v: 150, mppt_max_v: 425, max_dc_v: 500, max_input_current_per_mppt_a: 0, max_isc_per_mppt_a: 0,
    mppts: [
      { inputs: 2, max_input_current_a: 36, max_isc_a: 54 },
      { inputs: 1, max_input_current_a: 18, max_isc_a: 27 },
      { inputs: 1, max_input_current_a: 18, max_isc_a: 27 },
    ],
    max_pv_kw: 20, max_ac_output_a: 47.9, max_ac_input_a: 50, ac_pass_through_a: 65,
  },
  not_printed: ['inputs_per_mppt', 'max_input_current_per_mppt_a', 'max_isc_per_mppt_a'],
  evidence: [],
};

describe('toReading', () => {
  it('maps a panel extraction onto the engine reading', () => {
    const r = toReading('panel', panel) as PanelReading;
    expect(r).toMatchObject({ watts: 630, vocV: 48.9, vmpV: 40.7, tempCoeffVocPct: -0.25, lengthMm: 2382, widthMm: 1134 });
    const s = panelFromReading(r, { id: 'p', brand: 'JA Solar', model: 'JAM66D45-630/LB', tier1: true });
    expect(s.spec?.vocV).toBe(48.9);
  });
  it('keeps per-tracker MPPT limits', () => {
    const r = toReading('inverter', inverter) as InverterReading;
    expect(r.mppts).toEqual([
      { inputs: 2, maxInputCurrentA: 36, maxIscA: 54 },
      { inputs: 1, maxInputCurrentA: 18, maxIscA: 27 },
      { inputs: 1, maxInputCurrentA: 18, maxIscA: 27 },
    ]);
    const s = inverterFromReading(r, { id: 'i', brand: 'Deye', model: 'x' });
    expect(s.spec?.mppts?.[0]?.maxInputCurrentA).toBe(36);
    expect(s.spec?.maxInputCurrentPerMpptA).toBe(18);
  });
  it('turns 0 and not-printed inverter values into null', () => {
    const r = toReading('inverter', { ...inverter, values: { ...inverter.values, ac_pass_through_a: 0, max_ac_input_a: 50 }, not_printed: ['max_ac_input_a'] }) as InverterReading;
    expect(r.acPassThroughA).toBeNull();
    expect(r.maxAcInputA).toBeNull();
    expect(r.inputsPerMppt).toBeNull();
    expect(r.acKw).toBe(10);
    expect(toReading('inverter', { ...inverter, values: { ...inverter.values, mppts: [] } }) as InverterReading).toMatchObject({ mppts: null });
  });
  it('keeps every schema within the API limit of 16 parameters with union types', () => {
    const unions = (node: unknown): number => {
      if (!node || typeof node !== 'object') return 0;
      const o = node as Record<string, unknown>;
      const self = Array.isArray(o.type) || Array.isArray(o.anyOf) || Array.isArray(o.oneOf) ? 1 : 0;
      return self + Object.values(o).reduce<number>((n, v) => n + (Array.isArray(v) ? v.reduce<number>((m, x) => m + unions(x), 0) : unions(v)), 0);
    };
    for (const [type, schema] of Object.entries(SCHEMAS)) {
      const count = unions(z.toJSONSchema(schema));
      expect(count, type).toBeLessThanOrEqual(16);
    }
    expect(unions(z.toJSONSchema(SCHEMAS.inverter))).toBeLessThanOrEqual(4);
    expect(unions(z.toJSONSchema(IdentifySchema)), 'identify').toBe(0);
    expect(unions(z.toJSONSchema(PriceListSchema)), 'price list').toBe(0);
  });
  it('maps evidence field names', () => {
    expect(toReadingField('voc_v')).toBe('vocV');
    expect(toReadingField('max_isc_per_mppt_a')).toBe('maxIscPerMpptA');
    expect(toReadingField('max_pv_kw')).toBe('maxPvKw');
  });
});

function fakeClient(response: Partial<{ stop_reason: string; parsed_output: unknown }>) {
  const parse = vi.fn().mockResolvedValue({ stop_reason: 'end_turn', parsed_output: panel, ...response });
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
}

describe('extractDatasheet', () => {
  const product = { type: 'panel' as const, brand: 'JA Solar', model: 'JAM66D45-630/LB' };
  it('sends the PDF, names the exact model, asks for structured output with refusal fallbacks', async () => {
    const { client, parse } = fakeClient({});
    const out = await extractDatasheet(client, product, [{ base64: 'AAA', mediaType: 'application/pdf' }]);
    expect((out.parsed as PanelExtraction).values.watts).toBe(630);
    expect(out.model).toBe(DATASHEET_MODEL);
    const req = parse.mock.calls[0]![0];
    expect(req.model).toBe(DATASHEET_MODEL);
    expect(req.fallbacks).toBe('default');
    expect(req.betas).toContain('server-side-fallback-2026-07-01');
    expect(req.output_config.format).toBeDefined();
    expect(req.messages[0].content.map((b: { type: string }) => b.type)).toEqual(['document', 'text']);
    expect(req.messages[0].content[1].text).toContain('JAM66D45-630/LB');
  });
  it('throws on refusal, on unparseable output and with no file', async () => {
    await expect(extractDatasheet(fakeClient({ stop_reason: 'refusal' }).client, product, [{ base64: 'A', mediaType: 'image/png' }])).rejects.toBeInstanceOf(DatasheetRefusedError);
    await expect(extractDatasheet(fakeClient({ parsed_output: null }).client, product, [{ base64: 'A', mediaType: 'image/png' }])).rejects.toThrow(/structured/);
    await expect(extractDatasheet(fakeClient({}).client, product, [])).rejects.toThrow(/No datasheet/);
  });
});
