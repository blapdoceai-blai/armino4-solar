import { describe, expect, it } from 'vitest';
import { equipmentCards, tier1ListName, TIER1_LIST } from '../src/proposal-badges.js';

const base = {
  panel: { brand: 'JA Solar', model: 'JA Solar JAM66D45-630/LB 630 W', watts: 630 },
  panels: 24,
  kWp: 15.12,
  inverter: { brand: 'Deye', model: 'Deye SUN-12K-SG06LP1-EU-AM3 12 kW', acKw: 12 },
  battery: { brand: 'Dyness', model: 'Dyness PowerBrick Plus 16.08 kWh (314 Ah) 51.2 V IP65', warrantyYears: 10 },
  batteryCount: 1,
  batteryKwh: 16.08,
  checks: [{ code: 'BATTERY_COMPAT', status: 'pass' }],
};
const keys = (c: { badges: { key: string }[] }) => c.badges.map((b) => b.key);

describe('proposal equipment badges (doc 08 §7)', () => {
  it('Tier 1 only for brands on the dated Q4 2026 list, never from the catalog flag alone', () => {
    expect(TIER1_LIST.edition).toBe('Q4 2026');
    expect(tier1ListName('JA Solar')).toBe('JA Solar');
    expect(tier1ListName('JinKo')).toBe('Jinko Solar');
    expect(tier1ListName('Astronergy')).toBe('Chint / Astronergy');
    for (const b of ['TCL', 'DAH Solar', 'IAN Solar', 'Seraphim', 'Unknown Co']) expect(tier1ListName(b)).toBeNull();
    const [panels] = equipmentCards(base);
    expect(keys(panels!)).toEqual(['tier1']);
    expect(panels!.badges[0]!.detail).toMatch(/Q4 2026.*18 November 2026.*4 December 2026/);
    const tcl = equipmentCards({ ...base, panel: { brand: 'TCL', model: 'TCL 615 W', watts: 615 } })[0]!;
    expect(keys(tcl)).toEqual([]);
  });

  it('Verified compatible only when the compatibility check passed (written list), not warn or override', () => {
    const bat = (checks: typeof base.checks) => equipmentCards({ ...base, checks }).find((c) => c.item === 'battery')!;
    expect(keys(bat(base.checks))).toEqual(['compatible']);
    expect(bat(base.checks).badges[0]!.detail).toContain('Deye SUN-12K-SG06LP1-EU-AM3');
    expect(keys(bat([{ code: 'BATTERY_COMPAT', status: 'warn' }]))).toEqual([]);
    expect(keys(bat([{ code: 'BATTERY_COMPAT', status: 'fail', override: { by: 'Engr' } } as never]))).toEqual([]);
    expect(keys(bat([]))).toEqual([]);
  });

  it('PH warranty confirmed only when the brand is confirmed yes', () => {
    const cards = equipmentCards(base, (b) => (b === 'JA Solar' || b === 'Dyness' ? 'yes' : 'unknown'));
    expect(cards.map(keys)).toEqual([['tier1', 'ph-warranty'], [], ['compatible', 'ph-warranty']]);
    // Today every brand is unknown: no PH badge anywhere.
    expect(equipmentCards(base).flatMap(keys)).not.toContain('ph-warranty');
  });

  it('warranty: datasheet years, else the installer wording, else per manufacturer', () => {
    const cards = equipmentCards({
      ...base,
      panel: { ...base.panel, productWarrantyYears: 12, performanceWarrantyYears: 30 },
      warranties: [
        { label: 'Solar panels', value: "Per manufacturer's warranty" },
        { label: 'Inverter', value: '5 years, Deye PH service centre' },
        { label: 'Battery', value: "Per manufacturer's warranty" },
      ],
    });
    expect(cards.map((c) => c.warranty)).toEqual(['12 years product / 30 years performance', '5 years, Deye PH service centre', '10 years product']);
    expect(equipmentCards({ ...base, battery: { ...base.battery, warrantyYears: undefined } })[2]!.warranty).toBe("Per manufacturer's warranty");
  });

  it('no battery card without a battery; sizes and quantities', () => {
    const cards = equipmentCards({ ...base, battery: null, batteryCount: 0, batteryKwh: 0 });
    expect(cards.map((c) => c.item)).toEqual(['panels', 'inverter']);
    expect(cards[0]).toMatchObject({ qty: 24, size: '630 W each, 15.12 kWp in total' });
    expect(cards[1]).toMatchObject({ qty: 1, size: '12 kW' });
  });
});
