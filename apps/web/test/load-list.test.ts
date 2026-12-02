import { describe, expect, it } from 'vitest';
import { starterLoadList } from '@armino4/solar-engine';
import { compute } from '../src/compute';
import { inputsKey } from '../src/cloud/api';
import { referenceProject, withLoadList } from '../src/state';

describe('appliance list on Setup (2026-12-02)', () => {
  it('bill mode leaves the project as it is', () => {
    const p = referenceProject();
    expect(withLoadList(p)).toBe(p);
  });

  it('appliance mode sets monthly kWh, night share and brownout loads, and sizing follows', () => {
    const ref = referenceProject();
    const p = withLoadList({ ...ref, assumptions: { ...ref.assumptions, usageSource: 'appliances', loadList: starterLoadList() } });
    expect(p.monthlyKwh).toBe(349.3);
    expect(p.assumptions.nightShare).toBe(0.715);
    expect(p.assumptions.backupLoads!.filter((l) => l.on)).toHaveLength(6);
    const c = compute(p);
    expect(c.consumption.monthlyKwh).toBe(349.3);
    expect(c.rec.find((r) => r.label === 'Best')!.panels).toBeLessThan(compute(ref).rec.find((r) => r.label === 'Best')!.panels);
    // Editing the list changes what is saved, so the client shows as unsaved.
    const more = withLoadList({ ...p, assumptions: { ...p.assumptions, loadList: p.assumptions.loadList!.map((l) => (l.name.startsWith('Aircon') ? { ...l, qty: 2 } : l)) } });
    expect(more.monthlyKwh).toBeGreaterThan(p.monthlyKwh);
    expect(inputsKey(more)).not.toBe(inputsKey(p));
  });
});
