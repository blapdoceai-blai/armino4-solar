import { describe, expect, it } from 'vitest';
import { equipment, unpricedMainItems } from '../src/equipment';
import { compute } from '../src/compute';
import { referenceProject } from '../src/state';

describe('equipment recommendation', () => {
  it('a new project follows the recommendation', () => {
    const e = equipment(referenceProject());
    expect(e.panelAuto && e.batteryAuto).toBe(true);
    // 24 panels: JA 630 at IAN Solar ₱6,050 is the lowest ₱/W that fits (2026-12-01). JinKo 565 W gives
    // less power, the Astronergy 630 W price needs a pallet, and the JA 720 W is large format.
    expect(e.panel.id).toBe('ja-630');
    expect(e.panelReason).toContain('PH warranty support not confirmed');
    expect(e.panelReason).toContain('Astronergy CHSM66RN(DG)/F-BH 630 W (36+ pcs)');
    expect(e.panelReason).toContain('JinKo JKM565N-72HL4-(V) 565 W');
    expect(e.panelReason).toContain('larger format, so not picked automatically');
    expect(e.panelReason).toContain('JA Solar JAM66D46-720/LB 720 W (2384 × 1303 mm)');
    // SOFAR 16 kWh names SOFAR inverters (yellow) and has a price; Dyness (yellow) has none; Tianneng is red.
    expect(e.battery.id).toBe('dyness-powerbrick-plus'); // best: 8000 cycles at 95% DoD, 10 years, IP65 (Billy 2026-12-01)
    expect(e.batteryAlternatives).toEqual([]);
  });
  it('an unpriced battery needs a price before the quote', () => {
    const c = compute({ ...referenceProject(), batteryId: 'dyness-stack-lv' });
    const v = c.options[1]!;
    expect(unpricedMainItems(v.bom.lines, [c.eq.battery.id])).toEqual([c.eq.battery.model]);
    const typed = compute({ ...referenceProject(), batteryId: 'dyness-stack-lv', bomEdits: { [`Better:${c.eq.battery.id}`]: { unitPricePhp: 60000 } } });
    expect(unpricedMainItems(typed.options[1]!.bom.lines, [c.eq.battery.id])).toEqual([]);
  });
  it('choosing Tianneng gives a red check with compatible alternatives', () => {
    const c = compute({ ...referenceProject(), batteryId: 'tianneng-16kwh' });
    expect(c.options[0]!.checks.find((x) => x.code === 'BATTERY_COMPAT')?.status).toBe('fail');
    expect(c.eq.batteryAlternatives.length).toBeGreaterThan(0);
    expect(c.eq.batteryAlternatives.every((a) => ['Dyness', 'SOFAR'].includes(a.battery.brand) && a.fit === 'warn')).toBe(true);
    expect(c.eq.batteryAlternatives[0]!.battery.id).toBe('dyness-powerbrick-plus'); // best first, not cheapest
  });
  it('a SOFAR battery gets a SOFAR inverter, a Dyness one a GoodWe inverter', () => {
    expect(compute({ ...referenceProject(), batteryId: 'sofar-sf-16kwh-l1-plus' }).options[1]!.option.inverter.brand).toBe('SOFAR');
    expect(['GoodWe', 'Deye']).toContain(compute({ ...referenceProject(), batteryId: 'dyness-dl5.0f' }).options[1]!.option.inverter.brand);
  });
  it('an override is used and the safety checks run on it', () => {
    const p = { ...referenceProject(), batteryId: 'dyness-powerbox-g3' };
    const c = compute(p);
    expect(c.eq.batteryAuto).toBe(false);
    expect(c.eq.battery.id).toBe('dyness-powerbox-g3');
    for (const o of c.options) expect(o.checks.find((x) => x.code === 'BATTERY_COMPAT')?.status).toBe('warn');
  });
  it('a fixed inverter that does not suit the supply fails PHASE', () => {
    const c = compute({ ...referenceProject(), inverterId: 'goodwe-gw12k-et' });
    for (const o of c.options) expect(o.checks.find((x) => x.code === 'PHASE')?.status).toBe('fail');
  });
});

describe('bill first, then surfaces', () => {
  it('no surfaces: preliminary design on the bill recommendation', () => {
    const c = compute({ ...referenceProject(), surfaces: [] });
    expect(c.preliminary).toBe(true);
    expect(c.options.map((o) => o.option.production.panels)).toEqual(c.rec.map((r) => r.panels));
  });
  it('a small wall limits the design to what fits', () => {
    const wall = { id: 'w', name: 'Surface 1', type: 'wall' as const, direction: 'NW' as const, orientationFactor: 0.3, maxPanels: 4, panelsPerRow: 4 };
    const c = compute({ ...referenceProject(), surfaces: [wall] });
    expect(c.preliminary).toBe(false);
    expect(c.rec[1]!.panels).toBe(24);
    expect(c.options[1]!.option.production.panels).toBe(4);
  });
});

describe('wiring text', () => {
  it('describes a wall spread over both MPPTs', async () => {
    const { wiringText } = await import('../src/format');
    const wall = { id: 'w', name: 'Surface 1', type: 'wall' as const, direction: 'NW' as const, orientationFactor: 0.3, maxPanels: 28, panelsPerRow: 7 };
    const c = compute({ ...referenceProject(), surfaces: [wall] });
    const best = c.options[2]!.option;
    expect(wiringText(best.strings, [wall])).toEqual(['Surface 1: 4 groups of 7 panels in series → MPPT 1 (PV1, PV2), MPPT 2 (PV3), MPPT 3 (PV5)']);
  });
});
