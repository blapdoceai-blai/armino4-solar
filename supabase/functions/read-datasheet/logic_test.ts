// deno test supabase/functions/read-datasheet/logic_test.ts
import { readOutcome } from './logic.ts';
import type { PanelExtraction } from '../../../packages/datasheet-reader/src/schema.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const ja: PanelExtraction = {
  is_datasheet_for_this_type: true,
  model_on_sheet: 'JAM66D45-630/LB',
  column_used: '630 W column',
  model_matches: true,
  notes: ['Bifacial gain rows ignored'],
  values: {
    watts: 630, voc_v: 48.9, vmp_v: 40.7, isc_a: 16.18, imp_a: 15.48, temp_coeff_voc_pct: -0.25, temp_coeff_pmax_pct: -0.29,
    max_series_fuse_a: 35, length_mm: 2382, width_mm: 1134, max_system_voltage_v: 1500, product_warranty_years: 12,
  },
  evidence: [],
};
const product = { brand: 'JA Solar', model: 'JAM66D45-630/LB' };

Deno.test('a clean panel read gives an unverified spec and look-twice notes only', () => {
  const o = readOutcome('panel', product, ja);
  assert(o.spec && o.spec.vocV === 48.9 && o.spec.specsUnverified === true, 'spec from the reading');
  assert(o.problems.every((p) => p.level === 'check'), 'only check-level notes');
  assert(o.problems.some((p) => p.message.includes('630 W column')), 'says which column was used');
  assert(o.problems.some((p) => p.message.includes('Bifacial')), 'passes the notes on');
});

Deno.test('the wrong file gives no spec', () => {
  const o = readOutcome('panel', product, { ...ja, is_datasheet_for_this_type: false });
  assert(o.spec === null, 'no spec');
  assert(o.problems.some((p) => p.level === 'error' && p.field === 'model'), 'error on the file');
});

Deno.test('a sheet without the exact model is flagged', () => {
  const o = readOutcome('panel', product, { ...ja, model_matches: false, model_on_sheet: 'JAM66D45-625/LB' });
  assert(o.problems.some((p) => p.message.includes('closest: JAM66D45-625/LB')), 'closest model named');
});

Deno.test('a missing Voc keeps the reading but gives no spec', () => {
  const o = readOutcome('panel', product, { ...ja, values: { ...ja.values, voc_v: null } });
  assert(o.spec === null, 'no spec');
  assert(o.problems.some((p) => p.field === 'vocV' && p.level === 'missing'), 'Voc missing');
  assert((o.reading as { vmpV: number }).vmpV === 40.7, 'reading kept');
});
