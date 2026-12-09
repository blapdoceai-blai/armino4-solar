// deno test supabase/functions/read-datasheet/logic_test.ts
import { PRICE_LIST_REASON, intakeDecision, modelKey, shortReason, priceLines, priceListDate, readOutcome, seriesModels } from './logic.ts';
import type { PanelExtraction } from '../../../packages/datasheet-reader/src/schema.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const ja: PanelExtraction = {
  is_datasheet_for_this_type: true,
  sheet_product: 'panel',
  model_on_sheet: 'JAM66D45-630/LB',
  column_used: '630 W column',
  model_matches: true,
  models_on_sheet: ['JAM66D45-630/LB'],
  asked_is_series: false,
  notes: [{ text: 'Bifacial gain rows ignored', field: 'none', suggested_value: 0 }],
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
  assert(o.autoOk, 'checked automatically');
});

Deno.test('values that do not add up are not checked automatically', () => {
  assert(!readOutcome('panel', product, { ...ja, values: { ...ja.values, vmp_v: 49.5 } }).autoOk, 'Vmp above Voc');
  assert(!readOutcome('panel', product, { ...ja, values: { ...ja.values, imp_a: 14 } }).autoOk, 'Vmp x Imp far from the watts');
  assert(!readOutcome('panel', product, { ...ja, model_matches: false }).autoOk, 'not the exact model');
  assert(!readOutcome('panel', product, { ...ja, is_datasheet_for_this_type: false }).autoOk, 'wrong file');
  assert(!readOutcome('panel', product, { ...ja, values: { ...ja.values, voc_v: null } }).autoOk, 'missing value');
});

Deno.test('the wrong file gives no spec', () => {
  const o = readOutcome('panel', product, { ...ja, is_datasheet_for_this_type: false, sheet_product: 'battery' });
  assert(o.spec === null, 'no spec');
  const p = o.problems.find((x) => x.level === 'error' && x.field === 'file');
  assert(p?.message.startsWith('This file is a battery datasheet, not a panel datasheet.'), `says what the file is: ${p?.message}`);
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

const deyeSeries = {
  ...ja,
  model_on_sheet: 'SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3',
  model_matches: false,
  asked_is_series: true,
  models_on_sheet: ['SUN-7K-SG06LP1-EU-CM3', 'SUN-7.6K-SG06LP1-EU-CM3', 'SUN-8K-SG06 LP1-EU-CM3', 'SUN-10K-SG06LP1-EU-CM3', 'SUN-12K-SG06LP1-EU-CM3', 'SUN-12K-SG06LP1-EU-CM3'],
};
const deye = { brand: 'Deye', model: 'SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3' };

Deno.test('a series sheet gives one model per column, without repeats', () => {
  const m = seriesModels(deye, deyeSeries);
  assert(m && m.length === 5 && m[2] === 'SUN-8K-SG06 LP1-EU-CM3', `five models, got ${JSON.stringify(m)}`);
});

Deno.test('an exact model on a series sheet is an ordinary read', () => {
  assert(seriesModels({ brand: 'Deye', model: 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW' }, deyeSeries) === null, 'no split for a listed model');
  assert(seriesModels(deye, { ...deyeSeries, asked_is_series: false }) === null, 'no split unless the asked model is a series');
  assert(seriesModels(deye, { ...deyeSeries, models_on_sheet: ['SUN-7K-SG06LP1-EU-CM3'] }) === null, 'one column is not a series');
});

Deno.test('model keys ignore brand, spacing, the unverified tag and a trailing size', () => {
  const k = modelKey('Deye', 'SUN-12K-SG06LP1-EU-CM3');
  assert(k === 'sun12ksg06lp1eucm3', k);
  assert(modelKey('Deye', 'Deye SUN-12K-SG06LP1-EU-CM3 12 kW (specs unverified)') === k, 'catalog name matches the sheet code');
  assert(modelKey('Deye', 'SUN-12K-SG06 LP1-EU-CM3') === k, 'line-break space ignored');
});

Deno.test('a note with another value gives a Use this suggestion', () => {
  const o = readOutcome('panel', product, {
    ...ja,
    notes: [
      { text: 'The sheet also prints 49.1 V for a newer batch.', field: 'voc_v', suggested_value: 49.1 },
      { text: 'Check the colder rating.', field: 'temp_coeff_voc_pct', suggested_value: -0.27 },
      { text: 'Nothing to change.', field: 'watts', suggested_value: 0 },
    ],
  });
  const notes = o.problems.filter((p) => p.field === 'notes');
  assert(notes[0]?.suggest?.field === 'vocV' && notes[0].suggest.value === 49.1, 'Voc suggestion in engine field names');
  assert(notes[1]?.suggest?.value === -0.27, 'negative suggestions kept');
  assert(notes[2] && !notes[2].suggest, 'no suggestion when the value is 0');
});

const deyeId = {
  sheet_product: 'inverter' as const,
  brand: ' Deye ',
  models: ['SUN-7K-SG06LP1-EU-CM3', 'SUN-7.6K-SG06LP1-EU-CM3', 'SUN-7K-SG06 LP1-EU-CM3'].map((code) => ({ code, product: 'inverter' as const })),
  sure: true,
  notes: [],
  is_price_list: false,
  price_list_supplier: '',
};

Deno.test('a clear sheet adds each model once', () => {
  const d = intakeDecision(deyeId);
  assert(!d.hold && d.type === 'inverter' && d.brand === 'Deye' && d.models.length === 2, JSON.stringify(d));
});

Deno.test('a sheet with an inverter and its battery gives each model its own kind', () => {
  const d = intakeDecision({
    ...deyeId,
    sheet_product: 'inverter',
    models: [
      { code: 'SUN-6K-SG04LP1-EU', product: 'inverter' },
      { code: 'SE-G5.1 Pro-B', product: 'battery' },
      { code: 'BMS cable kit', product: 'other' },
    ],
  });
  assert(!d.hold && d.models.length === 2 && d.types[0] === 'inverter' && d.types[1] === 'battery' && d.type === 'inverter', JSON.stringify(d));
});

Deno.test('an unclear or wrong sheet is held, never guessed', () => {
  assert(intakeDecision({ ...deyeId, sheet_product: 'other' }).hold, 'not a datasheet');
  assert(intakeDecision({ ...deyeId, brand: '' }).hold, 'no brand');
  assert(intakeDecision({ ...deyeId, models: [] }).hold, 'no models');
  const d = intakeDecision({ ...deyeId, sure: false, notes: ['Page 2 is cut off.'] });
  assert(d.hold && d.reason.includes('Page 2 is cut off.'), 'not sure, with the reason');
});

Deno.test('a price list is held with its supplier, to be read as a price list', () => {
  const d = intakeDecision({ ...deyeId, sheet_product: 'other', is_price_list: true, price_list_supplier: ' Angel Solar  New Energy Corp. ' });
  assert(d.hold && d.priceList?.supplier === 'Angel Solar New Energy Corp.' && d.reason.startsWith(PRICE_LIST_REASON) && /price list/i.test(d.reason), JSON.stringify(d));
});

Deno.test('a long reason is cut after a whole sentence, never mid-word', () => {
  const long = 'This is not a datasheet. ' + 'Panels and batteries are listed only by brand and wattage. '.repeat(12);
  const r = shortReason(long);
  assert(r.length <= 500 && r.endsWith('.') && !r.endsWith('onl'), r);
  assert(shortReason('x'.repeat(600)).length <= 500, 'no sentence: still capped');
});

const list = {
  supplier_name: 'X Solar Trading',
  price_date: '2026-11-28',
  vat: 'exclusive' as const,
  lines: [
    { text: 'Deye SUN-10K hybrid', category: 'inverter' as const, brand: 'Deye', model: 'SUN-10K-SG06LP1-EU-CM3', price: 58500, unit: 'pc', vat: 'not_stated' as const, min_qty: 0 },
    { text: 'PV wire 4 mm2', category: 'cable' as const, brand: 'Leader', model: '4 mm2  PV wire', price: 4200.5, unit: 'roll', vat: 'inclusive' as const, min_qty: 10 },
    { text: 'Call for price', category: 'other' as const, brand: '', model: 'Mystery', price: 0, unit: '', vat: 'not_stated' as const, min_qty: 0 },
  ],
  notes: [],
};

Deno.test('price list lines keep priced lines with the right VAT', () => {
  const l = priceLines(list);
  assert(l.length === 2, 'the unpriced line is dropped');
  assert(l[0]!.vatIncluded === false && l[0]!.minQty === null, 'the list says without VAT');
  assert(l[1]!.vatIncluded === true && l[1]!.minQty === 10 && l[1]!.model === '4 mm2 PV wire', 'the line says with VAT; spaces cleaned');
  assert(priceLines({ ...list, vat: 'not_stated' })[0]!.vatIncluded === null, 'not stated stays unknown');
  assert(priceListDate(list, '2026-12-04') === '2026-11-28' && priceListDate({ ...list, price_date: '2027-01-01' }, '2026-12-04') === null, 'only past dates');
});
