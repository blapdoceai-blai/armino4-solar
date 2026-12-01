import { describe, expect, it } from 'vitest';
import { deye202612, dynessPowerbrick, offers, runSafetyChecks } from '../src/index.js';
import { A, PANEL, SURFACES } from './fixtures.js';

const { DYNESS_POWERBRICKS, DYNESS_POWERBRICK_MAX } = dynessPowerbrick;

describe('Dyness PowerBrick datasheets (2026-12-01)', () => {
  it('reads 16.08 kWh, 314 Ah, 200 A for Max, SC and Plus, with IAN Solar prices', () => {
    for (const b of DYNESS_POWERBRICKS) {
      expect([b.kwh, b.ah, b.nominalV, b.maxChargeA, b.maxDischargeA]).toEqual([16.08, 314, 51.2, 200, 200]);
    }
    expect(DYNESS_POWERBRICKS.map((b) => b.ip)).toEqual(['IP20', 'IP20', 'IP65']);
    const price = (id: string) => offers.OFFERS.find((o) => o.itemId === id)?.unitPricePhp;
    expect(DYNESS_POWERBRICKS.map((b) => price(b.id))).toEqual([111000, 111000, 115000]);
  });
  it('is a warning, not a fail, on a Deye: Dyness lists Deye, Deye has not confirmed the model', () => {
    const res = runSafetyChecks({
      supplyPhase: 'single',
      panel: PANEL,
      inverter: deye202612.DEYE_SG06_12K,
      battery: DYNESS_POWERBRICK_MAX,
      strings: [],
      surfaces: SURFACES,
      totalPanels: 0,
      assumptions: A,
    });
    expect(res.find((r) => r.code === 'BATTERY_COMPAT')?.status).toBe('warn');
  });
});
