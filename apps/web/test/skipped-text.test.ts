import { describe, expect, it } from 'vitest';
import { compute } from '../src/compute';
import { skippedLines } from '../src/skipped-text';
import { referenceProject } from '../src/state';

describe('surfaces left out of the design', () => {
  it('says why a 4-panel SW wall is not used on the Deye 12K (MPPT minimum 150 V)', () => {
    const p = referenceProject();
    const base = p.surfaces[0]!;
    const surfaces = [
      { ...base, id: 's1', name: 'Surface 1', type: 'roof' as const, direction: 'NW' as const, orientationFactor: 1, maxPanels: 24, panelsPerRow: 4 },
      { ...base, id: 's2', name: 'Surface 2', type: 'wall' as const, direction: 'SW' as const, orientationFactor: 0.5, maxPanels: 4, panelsPerRow: 2 },
    ];
    const c = compute({ ...p, surfaces, panelId: '', batteryId: 'dyness-powerbrick-max20', inverterId: 'deye-sun-12k-sg01lp1' });
    const best = c.options.find((v) => v.option.label === 'Best')!.option;
    expect(best.skippedSurfaces.map((x) => x.surfaceId)).toEqual(['s2']);
    const lines = skippedLines(c.options.map((v) => v.option), surfaces);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Surface 2 (wall SW, up to 4 panels) is not used in Best');
    expect(lines[0]).toContain("below the inverter's 150 V MPPT minimum");
    expect(lines[0]).toContain('at least 5 in series');
  });

  it('says nothing when every surface is used', () => {
    const c = compute(referenceProject());
    expect(skippedLines(c.options.map((v) => v.option), referenceProject().surfaces)).toEqual([]);
  });
});

describe('footer price sources', () => {
  it('names every supplier with its own price-list date', async () => {
    const { priceSourcesText } = await import('../src/price-sources');
    expect(priceSourcesText()).toBe(
      'Prices: the cheapest per item from Solar Pricelist (30 Nov 2026), Prime Tech Philippines (28 Nov 2026), One Solar (3 Nov 2026), IAN Solar (26 Oct 2026), 1SOLARMAN (26 Sep 2026) and Sungrid Energy Corp (23 Sep 2026).',
    );
  });
});
