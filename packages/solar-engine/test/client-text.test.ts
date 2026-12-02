import { describe, expect, it } from 'vitest';
import { clientText } from '../src/index.js';

describe('clientText (what the client sees on the quote, proposal and portal)', () => {
  it('drops supplier cost notes', () => {
    expect(clientText('MC4 connector pair (₱480 + 12% VAT)')).toBe('MC4 connector pair');
    expect(clientText('PV cable 6 mm² red, per metre (Php 85/m)')).toBe('PV cable 6 mm² red, per metre');
  });
  it('drops internal flags but keeps the model code', () => {
    expect(clientText('Deye SUN-8K-SG02LP1-EU-AM2 8 kW (specs unverified)')).toBe('Deye SUN-8K-SG02LP1-EU-AM2 8 kW');
    expect(clientText('GoodWe ES Uniq 6 kW (GW6000-ES-C10, model to confirm)')).toBe('GoodWe ES Uniq 6 kW (GW6000-ES-C10)');
    expect(clientText('THHN 8.0 mm², per metre (green to confirm)')).toBe('THHN 8.0 mm², per metre');
  });
  it('spells out metres on older saved lines', () => {
    expect(clientText('THHN 8.0 mm² green (equipment ground) — m')).toBe('THHN 8.0 mm² green (equipment ground), in metres');
  });
  it('leaves ordinary text alone', () => {
    expect(clientText('DC MCCB 2-pole 250 A at inverter (240 A × 1.25 = 300 A)')).toBe('DC MCCB 2-pole 250 A at inverter (240 A × 1.25 = 300 A)');
  });
});
