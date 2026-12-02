/**
 * Prices from the two supplier lists of 2026-11-30 (supplier-lists-2026-11-30.ts) for the items the
 * BOM builds, so pickPrices can choose the cheapest per item (Billy, 2026-11-30).
 * VAT: the Solar Pricelist excludes it, so its prices here are × 1.12. 1SOLARMAN doesn't say;
 * its prices are used as printed (assumed VAT-inclusive, to confirm). Flagged entries (unstated
 * GoodWe models, MC4 per piece or pair) are left out until confirmed.
 */
import type { PriceEntry } from '../bom.js';
import { ONE_SOLAR_OFFERS } from './onesolar-2026-11-03.js';
import { OFFERS_2026_12 } from './offers-2026-12-01.js';

export const VAT = 0.12;
export const SOLAR_PRICELIST = 'Solar Pricelist (supplier name to confirm)';
export const ONESOLARMAN = '1SOLARMAN';
const SP_DATE = '2026-11-30';
const SM_DATE = '2026-09-26';

const withVat = (x: number) => Math.round(x * (1 + VAT) * 100) / 100;
const sp = (itemId: string, what: string, exVat: number): PriceEntry => ({
  itemId,
  description: `${what} (₱${exVat.toLocaleString('en-PH')} + 12% VAT)`,
  unitPricePhp: withVat(exVat),
  supplier: SOLAR_PRICELIST,
  priceDate: SP_DATE,
});
const sm = (itemId: string, description: string, price: number, minQty?: number): PriceEntry => ({ itemId, description, unitPricePhp: price, supplier: ONESOLARMAN, priceDate: SM_DATE, ...(minQty ? { minQty } : {}) });

const BASE_OFFERS: PriceEntry[] = [
  // SOEASY mounting set (one supplier for the whole set: PRICE_GROUPS)
  sp('goomax-rail-2400', 'SOEASY aluminium rail 2.4 m', 480),
  sp('goomax-lfoot-tek75', 'SOEASY L-feet set', 55),
  sp('goomax-mid-30', 'SOEASY mid clamp', 30),
  sp('goomax-end-30', 'SOEASY end clamp', 33),
  sp('goomax-splice', 'SOEASY rail connector', 43),
  sp('goomax-ground-lug', 'SOEASY grounding lug', 38),
  sp('goomax-earth-clip', 'SOEASY grounding clip', 8),
  // Panels with datasheet values since 2026-11-30 (datasheets-2026-11-30.ts)
  sp('trina-vertex-n-610-635', 'Trina Vertex N TSM-NEG19RC.20 610–635 W (wattage not stated)', 5800),
  sp('ja-625', 'JA Solar 625 W', 6000),
  // SOFAR (datasheets 2026-11-30: sofar-2026-11-30.ts)
  sp('sofar-hyd-6k-ls1-pro', 'SOFAR HYD-6K-LS1-PRO hybrid inverter', 40000),
  sp('sofar-hyd-8k-ls1-pro', 'SOFAR HYD-8K-LS1-PRO hybrid inverter', 52000),
  sp('sofar-hyd-10k-ls1', 'SOFAR HYD-10K-LS1 hybrid inverter', 60000),
  sp('sofar-hyd-12k-ls1', 'SOFAR HYD-12K-LS1 hybrid inverter', 72000),
  sp('sofar-sf-16kwh-l1-plus', 'SOFAR 16 kWh 314 Ah 51.2 V LiFePO4 battery', 92000),
  // 1SOLARMAN
  sm('jinko-tiger-neo-565', 'JinKo Tiger Neo 565 W N-type mono-facial (Cebu branch)', 5400),
  sm('astronergy-n7-625', 'Astronergy N7 625 W N-type bifacial (by the pallet of 36)', 5400, 36),
  sm('astronergy-n7-630', 'Astronergy N7 630 W N-type bifacial (by the pallet of 36)', 5900, 36),
  sm('dah-640', 'DAH 640 W N-type bifacial (by the pallet of 37)', 5900, 37),
  sm('leader-dc6-red-100m', 'DC cable LEADER 6 mm² red DC1500V, 100 m', 7200),
  sm('leader-dc6-black-100m', 'DC cable LEADER 6 mm² black DC1500V, 100 m', 7200),
  sm('leader-dc4-red-100m', 'DC cable LEADER 4 mm² red DC1500V, 100 m', 5500),
  sm('leader-dc4-black-100m', 'DC cable LEADER 4 mm² black DC1500V, 100 m', 5500),
  sm('dc4-twin-100m', 'DC cable LEADER 4 mm² twin-core, 100 m', 9500),
  sm('dc6-twin-100m', 'DC cable LEADER 6 mm² twin-core, 100 m', 13200),
  sm('dc-isolator', 'Suntree DC isolator SISO-40MC-DC1KV2P32A', 2500),
  sm('dc-spd-600v', 'Suntree DC SPD 2P SUP2H1-PV-DC1KV2P2040KA 600V', 1000),
  sm('dc-spd-800v', 'Suntree DC SPD 2P SUP2H1-PV-DC1KV2P2040KA 800V', 1300),
  sm('battery-mccb', 'Suntree 250A DC MCCB 2P 1000V SM8-250HPV/2-DC1KV2P', 3900),
  sm('ac-mcb-63', 'Suntree 63A AC MCB 2P SCB8-63-AC400V2P', 540),
];

/**
 * Breaker and MCCB sizes for datasheet-based protection sizing (2026-11-30), from the same 1SOLARMAN
 * list. Seeded by migration 20 (gen-protection-seed.ts), not migration 9.
 */
export const PROTECTION_SIZE_OFFERS: PriceEntry[] = [
  ...([16, 20, 25] as const).map((a) => sm(`ac-mcb-${a}`, `Suntree ${a}A AC MCB 2P SCB8-63-AC400V2P`, 360)),
  ...([32, 40, 50] as const).map((a) => sm(`ac-mcb-${a}`, `Suntree ${a}A AC MCB 2P SCB8-63-AC400V2P`, 540)),
  ...([80, 100, 125] as const).map((a) => sm(`ac-mcb-${a}`, `Suntree ${a}A AC MCB 2P SCB8-125-AC400V2P`, 810)),
  ...(
    [
      [125, 3500, '250HPV/2'],
      [160, 3600, '250HPV/2'],
      [180, 3600, '250HPV/2'],
      [200, 3800, '250HPV/2'],
      [225, 3800, '250HPV/2'],
      [250, 3900, '250HPV/2'],
      [300, 4200, '320HPV/2'],
      [350, 9500, '320HPV/2'],
    ] as const
  ).map(([a, price, f]) => sm(`battery-mccb-${a}`, `Suntree ${a}A DC MCCB 2P 1000V SM8-${f}-DC1KV2P`, price)),
];

/** One Solar QC (2026-11-03) and per-size battery cable: seeded by migration 22 (gen-onesolar-seed.ts). */
/** IAN Solar (2026-10-26) and Sungrid (2026-09-23), from Billy's uploads of 2026-12-01: also migration 22. */
export { ONE_SOLAR_OFFERS, OFFERS_2026_12 };

export const OFFERS: PriceEntry[] = [...BASE_OFFERS, ...PROTECTION_SIZE_OFFERS, ...ONE_SOLAR_OFFERS, ...OFFERS_2026_12];
