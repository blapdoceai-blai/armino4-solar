import { describe, expect, it } from 'vitest';
import { compute } from '../src/compute';
import { referenceProject } from '../src/state';

describe('web compute (reference project, Rev B)', () => {
  it('sizes Good / Better / Best with BOMs and savings', () => {
    const c = compute(referenceProject());
    expect(c.options.map((o) => o.option.label)).toEqual(['Good', 'Better', 'Best', 'Near-zero']);
    const better = c.options[1]!;
    expect(better.option.production.panels).toBe(24);
    expect(better.bom.totalPhp).toBeGreaterThan(0);
    expect(better.savings.monthlySavingPhp).toBeGreaterThan(0);
  });

  it('a red check blocks until an engineer override is recorded', () => {
    const p = { ...referenceProject(), batteryId: 'tianneng-16kwh' };
    const good = compute(p).options[0]!;
    const red = good.checks.filter((x) => x.blocking);
    expect(red.length).toBeGreaterThan(0);
    const overrides = Object.fromEntries(red.map((r) => [`Good:${r.code}`, { by: 'PEE', reason: 'confirmed in writing', at: '2026-11-29' }]));
    expect(compute({ ...p, overrides }).options[0]!.blocked).toBe(false);
  });

  it('BOM edits and added lines change the total', () => {
    const p = referenceProject();
    const c = compute(p);
    const base = c.options[0]!.bom.totalPhp;
    const goodPanel = c.options[0]!.option.panel;
    const panelLine = c.options[0]!.bom.lines.find((l) => l.itemId === goodPanel.id)!;
    const edited = compute({
      ...p,
      bomEdits: { [`Good:${goodPanel.id}`]: { unitPricePhp: panelLine.unitPricePhp! + 500 } },
      bomExtra: { Good: [{ itemId: 'extra-1', description: 'Conduit', section: 'other', qty: 2, unitPricePhp: 500, supplier: null, source: 'manual' }] },
    }).options[0]!;
    expect(edited.bom.totalPhp).toBeCloseTo(base + panelLine.qty * 500 + 1000, 2);
  });
});
