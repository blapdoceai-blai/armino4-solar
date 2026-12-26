/**
 * The ready-made sample client (Billy, 27 Dec 2026): most installers who signed up left before they saw a
 * finished design. The sample opens with one tap and shows the bill, sizing, safety checks, diagrams,
 * purchasing list and quote of a typical house, with nothing to type.
 *
 * It lives only in the browser: no client row, no quote used, nothing in the sales figures.
 *
 * Prices here are round EXAMPLE figures worked out from size (₱ per watt, kW or kWh) or typed as round numbers.
 * They are not from any supplier's list: shared supplier prices never go into the website code (2 Dec 2026),
 * and they open per client only (migration 77). The equipment is a fixed set of datasheet-checked models, so
 * the sample stays complete when a product or an old price is hidden from the real catalog.
 */
import {
  datasheets,
  datasheets202612,
  DEFAULT_ASSUMPTIONS,
  defaultOrientationFactor,
  deye,
  dyness,
  dynessPowerbrick,
  type BatterySpec,
  type InverterSpec,
  type PanelSpec,
  type PriceEntry,
} from '@armino4/solar-engine';
import type { Bill } from './cloud/bills';
import type { ProjectState } from './state';

export const SAMPLE_NAME = 'Sample client: Santos residence';
/** Shown in the Supplier column and the footer instead of a supplier's name. */
export const EXAMPLE_PRICE = 'Example price';

const pick = <T extends { id: string }>(xs: readonly T[], ids: string[]): T[] => xs.filter((x) => ids.includes(x.id));

export const SAMPLE_PANELS: PanelSpec[] = pick([...datasheets.DATASHEET_PANELS, ...datasheets202612.DATASHEET_PANELS_2026_12], ['astronergy-n7-630', 'ja-630', 'trina-vertex-n-610-635']);
export const SAMPLE_INVERTERS: InverterSpec[] = pick(deye.DEYE_INVERTERS, ['deye-sun-6k-sg05lp1', 'deye-sun-8k-sg05lp1', 'deye-sun-10k-sg05lp1']);
export const SAMPLE_BATTERIES: BatterySpec[] = pick([...dyness.DYNESS_BATTERIES, ...dynessPowerbrick.DYNESS_POWERBRICKS], ['dyness-dl5.0f', 'dyness-powerbrick-plus']);

const PER_WATT = 10;
const PER_AC_KW = 8000;
const PER_KWH = 8000;
const round = (x: number, to: number) => Math.round(x / to) * to;

/** Round example prices for everything else on the list: item id, short name, ₱ each. */
const PARTS: [string, string, number][] = [
  ['goomax-rail-2400', 'Aluminium rail 2.4 m', 600],
  ['goomax-splice', 'Rail connector', 50],
  ['goomax-lfoot-tek75', 'L-feet set', 70],
  ['goomax-mid-30', 'Mid clamp 30 mm', 40],
  ['goomax-end-30', 'End clamp 30 mm', 40],
  ['goomax-ground-lug', 'Grounding lug', 50],
  ['goomax-earth-clip', 'Grounding clip', 10],
  ['leader-dc6-red-100m', 'PV cable 6 mm² red, 100 m', 7000],
  ['leader-dc6-black-100m', 'PV cable 6 mm² black, 100 m', 7000],
  ['mc4-6mm-pair', 'MC4 connector, pair', 50],
  ['roof-conduit', 'Conduit 25 mm, 3 m', 200],
  ['conduit-fittings-25', 'Conduit fittings 25 mm', 1000],
  ['flex-conduit-25', 'Flexible conduit 25 mm', 100],
  ['roof-junction-box', 'Roof junction box', 500],
  ['cable-ties', 'Cable tie', 2],
  ['pv-cable-clips', 'PV cable clip', 10],
  ['pv-combiner-box', 'PV disconnect box', 2500],
  ['din-rail', 'DIN rail', 150],
  ...[20, 25, 30, 32].map((a): [string, string, number] => [`pv-string-fuse-${a}`, `PV fuse ${a} A`, 350]),
  ['dc-isolator', 'DC isolator', 1500],
  ['dc-spd-600v', 'DC surge protector', 1200],
  ['dc-spd-800v', 'DC surge protector', 1500],
  ['cable-gland-m20', 'Cable gland', 40],
  ['earth-terminal-bar', 'Earth terminal bar', 300],
  ['ferrules-6', 'Ferrules', 200],
  ['pv-labels', 'PV labels', 500],
  ['inverter-wall-backing', 'Wall backing', 1500],
  ['anchor-bolts-m10', 'Anchor bolt', 50],
  ['ct-extension-cable', 'CT cable', 40],
  ...[25, 35, 50, 70, 95, 120].map((mm): [string, string, number] => [`battery-cable-${mm}`, `Battery cable ${mm} mm²`, mm * 10]),
  ...[25, 35, 50, 70, 95, 120].map((mm): [string, string, number] => [`battery-lug-${mm}`, `Copper lug ${mm} mm²`, 100]),
  ...[125, 160, 180, 200, 225, 250, 300, 350, 400].map((a): [string, string, number] => [`battery-mccb-${a}`, `DC breaker ${a} A`, 4000]),
  ['battery-fuse', 'Battery fuse with holder', 3000],
  ['battery-busbar', 'Busbar', 2000],
  ['battery-rack', 'Battery rack', 3000],
  ['heat-shrink-battery', 'Heat-shrink set', 300],
  ['battery-comms-cable', 'Battery comms cable', 500],
  ...[16, 20, 25, 32, 40, 50, 63, 80, 100].map((a): [string, string, number] => [`ac-mcb-${a}`, `AC breaker ${a} A`, 250]),
  ...[3.5, 5.5, 8, 14, 22, 30, 38].map((mm): [string, string, number] => [`thhn-${mm}`, `THHN ${mm} mm²`, round(mm * 14, 10)]),
  ['thhn-8-green', 'THHN 8 mm² green', 110],
  ['solar-ac-panel', 'Solar AC panel', 3500],
  ['bypass-switch', 'Bypass switch', 2500],
  ...[63, 100, 125].map((a): [string, string, number] => [`ats-2p-${a}`, `ATS ${a} A`, 4000]),
  ['ac-spd', 'AC surge protector', 1000],
  ['backup-panel', 'Backup loads panel', 2500],
  ['rccb', 'RCCB', 2000],
  ['ac-conduit-32', 'Conduit 32 mm, 3 m', 300],
  ['compression-lugs-ac', 'Compression lugs', 300],
  ['panel-labels', 'Panel labels', 300],
  ['ground-rod', 'Grounding rod', 1000],
  ['rod-clamp', 'Rod clamp', 150],
  ['bare-cu-22', 'Bare copper 22 mm²', 300],
  ['main-earth-bar', 'Main earth bar', 1000],
  ['ground-pit', 'Ground inspection pit', 1000],
  ['ground-enhancement', 'Ground enhancement', 800],
  ['roof-sealant', 'Roof sealant', 300],
  ['consumables', 'Consumables', 1500],
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Example prices dated today, so the old-price warning stays off the sample. */
export function sampleOffers(today: Date = new Date()): PriceEntry[] {
  const entry = (itemId: string, description: string, unitPricePhp: number): PriceEntry => ({ itemId, description, unitPricePhp, supplier: EXAMPLE_PRICE, priceDate: iso(today) });
  return [
    ...SAMPLE_PANELS.map((x) => entry(x.id, x.model, round(x.watts * PER_WATT, 100))),
    ...SAMPLE_INVERTERS.map((x) => entry(x.id, x.model, round(x.acKw * PER_AC_KW, 1000))),
    ...SAMPLE_BATTERIES.map((x) => entry(x.id, x.model, round(x.kwh * PER_KWH, 1000))),
    ...PARTS.map(([id, name, php]) => entry(id, name, php)),
  ];
}

/** Three example bills, for the last three full months, at the app's default rate. */
export function sampleBills(today: Date = new Date()): Bill[] {
  const rate = DEFAULT_ASSUMPTIONS.ratePhpPerKwh;
  return [648, 671, 631].map((kwh, i) => ({
    id: `sample-bill-${i + 1}`,
    period: iso(new Date(today.getFullYear(), today.getMonth() - 1 - i, 1)),
    kwh,
    amountPhp: Math.round(kwh * rate * 100) / 100,
    rate,
    parsedBy: 'manual',
    fromChart: false,
    confirmed: true,
  }));
}

/** A new copy each time it is opened, so whatever was tried last time is gone. */
export function sampleProject(today: Date = new Date()): ProjectState {
  const bills = sampleBills(today);
  return {
    sample: true,
    clientName: SAMPLE_NAME,
    supplyPhase: 'single',
    monthlyKwh: bills.reduce((s, b) => s + b.kwh!, 0) / bills.length,
    assumptions: { ...DEFAULT_ASSUMPTIONS, rateDate: bills[0]!.period.slice(0, 7) },
    surfaces: [
      { id: 'sample-roof-1', name: 'Main roof', type: 'roof', direction: 'S', orientationFactor: defaultOrientationFactor('roof', 'S'), maxPanels: 12, panelsPerRow: 6 },
      { id: 'sample-roof-2', name: 'Garage roof', type: 'roof', direction: 'E', orientationFactor: defaultOrientationFactor('roof', 'E'), maxPanels: 6, panelsPerRow: 6 },
    ],
    panelId: '',
    batteryId: '',
    selectedOption: 'Better',
    overrides: {},
    bomEdits: {},
    bomExtra: {},
    drawing: { siteAddress: 'Sample address, Quezon City', pvStringM: 25, batteryM: 2, acM: 10 },
  };
}
