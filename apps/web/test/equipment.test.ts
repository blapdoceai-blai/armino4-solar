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
