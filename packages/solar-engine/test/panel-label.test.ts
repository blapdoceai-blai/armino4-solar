import { describe, expect, it } from 'vitest';
import { panelCode, panelLabel } from '../src/production.js';
import * as catalog from '../src/index.js';

describe('full panel model code (Billy 2026-12-01)', () => {
  it('reads the code out of the catalog name', () => {
    expect(panelLabel({ brand: 'JA Solar', model: 'JA Solar JAM66D45-630/LB N-type bifacial', watts: 630 })).toBe('JA Solar JAM66D45-630/LB 630 W');
    expect(panelCode({ brand: 'Astronergy', model: 'Astronergy ASTRO N7 CHSM66RN(DG)/F-BH 630 W bifacial' })).toBe('CHSM66RN(DG)/F-BH');
    expect(panelCode({ brand: 'Trina Solar', model: 'Trina Vertex N TSM-NEG19RC.20 610–635 W bifacial (designed as 610 W)' })).toBe('TSM-NEG19RC.20');
    expect(panelCode({ brand: 'JinKo', model: 'JinKo Tiger Neo JKM590N-72HL4-(V) 590 W N-type mono-facial' })).toBe('JKM590N-72HL4-(V)');
    expect(panelLabel({ brand: 'X', model: 'X 500 W panel', watts: 500 })).toBe('X 500 W');
  });

  it('puts the full code on the BOM panel line', () => {
    const tcl = catalog.catalog.TCL_615;
    expect(panelLabel(tcl)).toBe('TCL TCL-MI615-DT210RP-66NS 615 W');
  });
});
