import { describe, expect, it } from 'vitest';
import { runnerUps } from '@armino4/solar-engine';
import { equipment } from '../src/equipment';
import { referenceProject } from '../src/state';

describe('2nd and 3rd recommendation (Billy 2026-12-01)', () => {
  it('runnerUps prefers other brands, then fills from the rest', () => {
    const r = runnerUps(['A1', 'A2', 'B1', 'C1'], 'A1', (x) => x[0]!);
    expect(r).toEqual(['B1', 'C1']);
    expect(runnerUps(['A1', 'A2', 'B1'], 'A1', (x) => x[0]!)).toEqual(['B1', 'A2']);
  });

  it('lists up to two panels and batteries after the one in use, never the one in use', () => {
    const s = referenceProject();
    const eq = equipment(s);
    expect(eq.panelRunnerUps.length).toBeGreaterThan(0);
    expect(eq.panelRunnerUps.length).toBeLessThanOrEqual(2);
    expect(eq.panelRunnerUps.map((x) => x.panel)).not.toContain(eq.panel);
    expect(eq.batteryRunnerUps.length).toBeLessThanOrEqual(2);
    expect(eq.batteryRunnerUps).not.toContain(eq.battery);
    for (const x of eq.panelRunnerUps) expect(x.unitPricePhp).not.toBeNull();
  });
});
