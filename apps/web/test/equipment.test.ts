import { describe, expect, it } from 'vitest';
import { equipment } from '../src/equipment';
import { compute } from '../src/compute';
import { referenceProject } from '../src/state';

describe('equipment recommendation', () => {
  it('a new project follows the recommendation', () => {
    const e = equipment(referenceProject());
    expect(e.panelAuto && e.batteryAuto).toBe(true);
    expect(e.panel.id).toBe('tcl-615');
    expect(e.battery.id).toBe('tianneng-16kwh'); // priced, lowest ₱/kWh; Dyness has no price yet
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
    expect(wiringText(best.strings, [wall])).toEqual(['Surface 1: 4 groups of 7 panels in series → MPPT 1 (PV1, PV2), MPPT 2 (PV3, PV4)']);
  });
});
