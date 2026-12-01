/**
 * One Solar, Main Quezon City (0947-250-5000): price list dated 2026-11-03, scanned by Billy on his
 * canvass on 2026-12-01. VAT is not stated: prices are used as printed (to confirm, like 1SOLARMAN).
 * Only items the BOM already prices are here, mapped to the engine's item ids. Not used yet:
 * - Deye 1P hybrids (6 kW ₱45,000, 8 kW ₱60,000, 10 kW ₱75,000, 12 kW ₱85,000, 16 kW ₱125,000,
 *   18 kW ₱135,000): the store sells the newer SG06LP1 / SG02LP1 / SG01LP1-AM3 models, which need
 *   their own datasheet entries before they can carry a price.
 * - Trina 620/625/630 W (₱6,000/6,100/6,200), AIKO ABC 640–680 W, Deye WiFi/limiter ₱1,500,
 *   "DC-FUSE" ₱400 (rating not printed), DC MCCB 1000 V 320 A (no 320 A step in DC_MCCB_A).
 * Also from 1SOLARMAN (2026-09-26): battery cable 35 / 50 mm² per metre, now that the battery cable
 * line is priced per size.
 */
import type { PriceEntry } from '../bom.js';

export const ONE_SOLAR = 'One Solar (Main Quezon City)';
const OS_DATE = '2026-11-03';
const os = (itemId: string, description: string, price: number): PriceEntry => ({ itemId, description, unitPricePhp: price, supplier: ONE_SOLAR, priceDate: OS_DATE });
const sm = (itemId: string, description: string, price: number): PriceEntry => ({ itemId, description, unitPricePhp: price, supplier: '1SOLARMAN', priceDate: '2026-09-26' });

export const ONE_SOLAR_OFFERS: PriceEntry[] = [
  // Battery cable: sold as 1 m pieces with a lug pair; the BOM line counts metres, so one piece per metre.
  ...(
    [
      [16, 800],
      [25, 1000],
      [35, 1200],
      [50, 1500],
      [70, 2300],
    ] as const
  ).map(([mm2, price]) => os(`battery-cable-${mm2}`, `Battery cable ${mm2} mm², 1 m with lug pair`, price)),
  sm('battery-cable-35', 'LEADER battery cable 35 mm² black/red, per metre (lugs extra)', 580),
  sm('battery-cable-50', 'LEADER battery cable 50 mm² black/red, per metre (lugs extra)', 600),
  // Battery DC MCCBs rated 96 V (enough for a 51.2 V battery)
  os('battery-mccb-125', 'Suntree DC-2P-BR-96V-125A MCCB', 1800),
  os('battery-mccb-160', 'Suntree DC-2P-MCCB-96V-160A', 2500),
  os('battery-mccb-225', 'Suntree DC-2P-MCCB-96V-225A', 3500),
  os('dc-spd-800v', 'Suntree DC-2P-SPD-800V', 1000),
  os('battery-busbar', 'Battery combiner box 400 A', 9500),
  // AC
  ...([20, 32, 63] as const).map((a) => os(`ac-mcb-${a}`, `Suntree AC-2P breaker ${a} A`, 400)),
  os('thhn-5.5', 'THHN 5.5 mm², per metre', 80),
  os('thhn-8', 'THHN 8.0 mm², per metre', 100),
  os('thhn-8-green', 'THHN 8.0 mm², per metre (green to confirm)', 100),
  // Earthing
  os('ground-rod', 'Grounding rod 16 mm × 3 m', 1200),
];
