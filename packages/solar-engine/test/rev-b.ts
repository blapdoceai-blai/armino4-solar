import { catalog, DEFAULT_ASSUMPTIONS, type ProjectInput } from '../src/index.js';

/** Rev B site with database-style ids (the same ids the SQL test fixture uses). */
export const REV_B_INPUT: ProjectInput = {
  monthlyKwh: 1566,
  supplyPhase: 'single',
  assumptions: { ...DEFAULT_ASSUMPTIONS },
  surfaces: [
    { id: '5f000000-0000-0000-0000-000000000001', name: 'Roof 1', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 16, panelsPerRow: 7 },
    { id: '5f000000-0000-0000-0000-000000000002', name: 'Roof 2', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
    { id: '5f000000-0000-0000-0000-000000000003', name: 'Carport', type: 'carport', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
  ],
  panel: catalog.TCL_615,
  battery: catalog.TIANNENG_16,
  inverters: [catalog.GOODWE_ES_UNIQ_12K, catalog.GOODWE_GW12K_ET],
  prices: catalog.PRICES,
  avoidBrands: catalog.AVOID_BRANDS,
};
