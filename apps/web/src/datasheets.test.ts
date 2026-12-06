import { describe, expect, it } from 'vitest';
import { deye202612, dynessPowerbrick, inverterFromReading, batteryFromReading, type InverterReading, type BatteryReading } from '@armino4/solar-engine';
import { productName, readingFromSpecs, seriesSummary, seriesToRead, wrongFile, type SeriesModel } from './cloud/datasheets';
import { BATTERIES, INVERTERS, addCatalogSpecs } from './state';
import { duplicateText } from './cloud/suppliers';

describe('datasheet review form', () => {
  it('rebuilds a reading from saved inverter specs, per-tracker MPPTs included', () => {
    const r = readingFromSpecs('inverter', deye202612.DEYE_SG06_10K as unknown as Record<string, unknown>) as InverterReading;
    expect(r).toMatchObject({ phase: 'single', batteryType: 'LV', mpptMinV: 150, mpptMaxV: 425, maxDcV: 500, maxPvKw: 20, batteryVoltageMaxV: 60 });
    const back = inverterFromReading(r, { id: 'x', brand: 'Deye', model: 'm', knownBrand: true });
    expect(back.spec?.mppts).toEqual(deye202612.DEYE_SG06_10K.mppts);
  });
  it('rebuilds a battery reading with IP and brand list', () => {
    const r = readingFromSpecs('battery', dynessPowerbrick.DYNESS_POWERBRICK_PLUS as unknown as Record<string, unknown>) as BatteryReading;
    expect(batteryFromReading(r, { id: 'x', brand: 'Dyness', model: 'm' }).spec).toMatchObject({ kwh: 16.08, ip: 'IP65', cycleLife: 8000 });
  });
});

describe('supplier products from the catalog table', () => {
  it('built-in products take the checked values from the table (no "specs unverified" tag)', () => {
    const builtIn = INVERTERS.find((x) => x.id === 'deye-sun-6k-sg06lp1')!;
    expect(builtIn.specsUnverified).toBe(true);
    const { specsUnverified: _drop, compatibleBatteryIds: _c, ...rest } = builtIn as unknown as Record<string, unknown>;
    const checked = { ...rest, model: 'Deye SUN-6K-SG06LP1-EU 6 kW', maxPvKwp: 7.8 };
    const rows = [{ type: 'inverter', engine_key: 'deye-sun-6k-sg06lp1', specs: checked }];
    expect(addCatalogSpecs(rows)).toBe(1);
    expect(addCatalogSpecs(rows)).toBe(0);
    const now = INVERTERS.find((x) => x.id === 'deye-sun-6k-sg06lp1')!;
    expect(now.model).toBe('Deye SUN-6K-SG06LP1-EU 6 kW');
    expect(now.specsUnverified).toBeUndefined();
    expect(now.maxPvKwp).toBe(7.8);
    expect(now.compatibleBatteryIds).toEqual(builtIn.compatibleBatteryIds);
    expect(now.tier1OrKnownBrand).toBe(builtIn.tier1OrKnownBrand);
  });
  it('keeps the flag when the table still has it unchecked', () => {
    const cur = INVERTERS.find((x) => x.id === 'deye-sun-8k-sg02lp1')!;
    addCatalogSpecs([{ type: 'inverter', engine_key: cur.id, specs: { ...cur, specsUnverified: true } }]);
    expect(INVERTERS.find((x) => x.id === cur.id)!.specsUnverified).toBe(true);
  });
  it('adds a new read product once, skips incomplete specs', () => {
    const before = BATTERIES.length;
    const spec = { ...dynessPowerbrick.DYNESS_POWERBRICK_PLUS, id: 'acme-ac-16-abc123', model: 'Acme AC-16 (specs unverified)', specsUnverified: true };
    const rows = [
      { type: 'battery', engine_key: 'acme-ac-16-abc123', specs: spec },
      { type: 'battery', engine_key: 'dyness-powerbrick-plus', specs: dynessPowerbrick.DYNESS_POWERBRICK_PLUS },
      { type: 'inverter', engine_key: 'half-read', specs: { id: 'half-read', acKw: 5 } },
      { type: 'mounting', engine_key: 'rail', specs: {} },
    ];
    expect(addCatalogSpecs(rows)).toBe(1);
    expect(addCatalogSpecs(rows)).toBe(0);
    expect(BATTERIES.length).toBe(before + 1);
    expect(INVERTERS.some((x) => x.id === 'half-read')).toBe(false);
  });
});

describe('productName', () => {
  it('shows the brand once and drops the old unverified tag', () => {
    expect(productName('Deye', 'Deye SUN-8K-SG02LP1-EU-AM2 8 kW (specs unverified)')).toBe('Deye SUN-8K-SG02LP1-EU-AM2 8 kW');
    expect(productName('JA Solar', 'JAM66D45-630/LB')).toBe('JA Solar JAM66D45-630/LB');
  });
});

describe('series datasheet split', () => {
  const series: SeriesModel[] = [
    { id: 'a', model: 'SUN-7K-SG06LP1-EU-CM3', action: 'created' },
    { id: 'b', model: 'SUN-7.6K-SG06LP1-EU-CM3', action: 'created' },
    { id: 'c', model: 'SUN-8K-SG06LP1-EU-CM3', action: 'created' },
    { id: 'd', model: 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW', action: 'kept' },
    { id: 'e', model: 'Deye SUN-12K-SG06LP1-EU-CM3 12 kW', action: 'read' },
  ];
  it('reads the new and unchecked models, not the checked ones', () => {
    expect(seriesToRead(series).map((m) => m.id)).toEqual(['a', 'b', 'c', 'e']);
  });
  it('says what happened to each model', () => {
    expect(seriesSummary(series)).toBe(
      'This datasheet covers 5 models, so each is now its own product: 3 added, 1 already in the list, read again, 1 already in the list (checked values kept).',
    );
  });
});

describe('duplicate alert', () => {
  it('names the existing product with its state', () => {
    const base = { id: 'x', type: 'inverter' as const, name: 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW', match: 'model' as const };
    expect(duplicateText({ ...base, status: 'approved', specsReview: 'checked' })).toBe('Deye SUN-10K-SG06LP1-EU-CM3 10 kW (specs checked)');
    expect(duplicateText({ ...base, status: 'pending', specsReview: 'none' })).toBe('Deye SUN-10K-SG06LP1-EU-CM3 10 kW (waiting for the ARMINO4 team)');
    expect(duplicateText({ ...base, status: 'approved', specsReview: 'unverified' })).toBe('Deye SUN-10K-SG06LP1-EU-CM3 10 kW');
  });
});

describe('wrong datasheet', () => {
  it('finds the wrong-file problem, new and old wording', () => {
    expect(wrongFile([{ field: 'file', level: 'error', message: 'This file is a battery datasheet, not an inverter datasheet.' }])?.field).toBe('file');
    expect(wrongFile([{ field: 'model', level: 'error', message: "This file doesn't look like a inverter datasheet. Upload the right file." }])).not.toBeNull();
    expect(wrongFile([{ field: 'model', level: 'check', message: 'Values read from: 630 W column.' }])).toBeNull();
  });
});
