import { describe, expect, it } from 'vitest';
import { catalog, datasheets, datasheets202612, offers, phWarrantyOf, pickPrices, recommendPanelForJob, stringFuseA } from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

const { JA_630, JA_720, IAN_660 } = datasheets202612;

describe('datasheets of 2026-12-01', () => {
  it('JA 625 in the catalog matches the JAM66D45 LB sheet Billy sent', () => {
    expect(datasheets.JA_625).toMatchObject({ vocV: 48.7, vmpV: 40.45, iscA: 16.15, impA: 15.45 });
  });
  it('reads the new panels as printed', () => {
    expect(JA_630).toMatchObject({ watts: 630, vocV: 48.9, vmpV: 40.7, iscA: 16.18, impA: 15.48, widthMm: 1134 });
    expect(JA_720).toMatchObject({ watts: 720, vocV: 49.0, vmpV: 41.19, iscA: 18.59, impA: 17.48, widthMm: 1303 });
    expect(IAN_660).toMatchObject({ watts: 660, vocV: 54.2, iscA: 15.18, tier1: false });
    expect(stringFuseA(JA_720)).toBe(30);
  });
  it('prices JA 625/630/720 and the Dyness DL5.0F from IAN Solar', () => {
    const p = pickPrices([...catalog.PRICES, ...offers.OFFERS]);
    const of = (id: string) => p.find((x) => x.itemId === id);
    expect(of('ja-630')?.unitPricePhp).toBe(6050);
    expect(of('ja-720')?.unitPricePhp).toBe(6650);
    expect(of('dyness-dl5.0f')?.unitPricePhp).toBe(43000);
    expect(of(IAN_660.id)).toBeUndefined(); // the IAN Solar list sells a 132-cell 670 W, not this one
  });
  it('never picks a large-format panel automatically, but says it is cheaper', () => {
    const { panel: _p, ...job } = REV_B_INPUT;
    const prices = [...catalog.PRICES, ...offers.OFFERS];
    const r = recommendPanelForJob({ ...job, prices }, [catalog.TCL_615, ...datasheets.DATASHEET_PANELS, JA_630, JA_720], phWarrantyOf)!;
    expect(r.panel.widthMm).toBeLessThanOrEqual(1140);
    expect(r.ranked.find((x) => x.panel.id === 'ja-720')!.largeFormat).toBe(true);
    expect(r.reason).toContain('JA Solar JAM66D46-720/LB 720 W (2384 × 1303 mm)');
  });
});
