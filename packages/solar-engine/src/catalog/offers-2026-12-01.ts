/**
 * Price lists Billy uploaded on 2026-12-01. VAT is not stated on either: prices used as printed.
 * - IAN Solar, list "update as of October 26, 2026", Manila branch prices.
 * - Sungrid Energy Corp, CT price list of 2026-09-23, "List Price" column (not the key-account one).
 * Only items the app designs with or the BOM prices. Recorded but not used (no datasheet in the app,
 * or a different item): Solis hybrids S6-EH1P6K/8K-L-PLUS ₱43,000/59,000, S6-EH1P10K-L-PLUS ₱68,000,
 * S6-EH1P12K/16K/18K03-NV-YD-L ₱82,000/113,000/130,000; Solis grid-tie S6-GR1P10K03-NV-ND ₱47,000;
 * IAN 670 W (132-cell) ₱6,350; JA 725 W ₱6,650; Dyness DL5.0C ₱43,000; Pylontech FB-L-5.12 ₱42,000, FB-L-16 ₱113,000; Solis IntelliHouse
 * 16 kWh ₱134,000; Growatt (Sungrid) SPH/SPM/SPE hybrids and Hope 16.0LM; grounding rod & clamp ₱500
 * (size not stated); Sungrid THHN (150 m boxes only) and battery cable (10 m + 10 m only).
 */
import type { PriceEntry } from '../bom.js';

export const IAN_SOLAR = 'IAN Solar';
export const SUNGRID = 'Sungrid Energy Corp';
const ian = (itemId: string, description: string, price: number): PriceEntry => ({ itemId, description, unitPricePhp: price, supplier: IAN_SOLAR, priceDate: '2026-10-26' });
const sg = (itemId: string, description: string, price: number): PriceEntry => ({ itemId, description, unitPricePhp: price, supplier: SUNGRID, priceDate: '2026-09-23' });

export const OFFERS_2026_12: PriceEntry[] = [
  // Panels and battery with datasheets in the app
  ian('ja-625', 'JA Solar JAM66D45-625/LB 625 W (Manila branches)', 6050),
  ian('ja-630', 'JA Solar JAM66D45-630/LB 630 W (Manila branches)', 6050),
  ian('ja-720', 'JA Solar JAM66D46-720/LB 720 W (Manila branches)', 6650),
  ian('dyness-dl5.0f', 'Dyness DL5.0F 51.2 V 100 Ah IP20', 43000),
  // PowerBrick datasheets arrived later on 2026-12-01 (dyness-powerbrick-2026-12-01.ts).
  ian('dyness-powerbrick-max', 'Dyness PowerBrick SC/Max 51.2 V 314 Ah 16.076 kWh', 111000),
  ian('dyness-powerbrick-sc', 'Dyness PowerBrick SC/Max 51.2 V 314 Ah 16.076 kWh', 111000),
  ian('dyness-powerbrick-plus', 'Dyness PowerBrick Plus 51.2 V 314 Ah 16.076 kWh IP65', 115000),
  // Protection
  ian('pv-string-fuse-20', 'Suntree fuse 1P 1000 V 20 A', 300),
  ian('pv-string-fuse-25', 'Suntree fuse 1P 1000 V 25 A', 300),
  ian('dc-isolator', 'Suntree isolator 32 A 4P 1000 V', 1300),
  ian('battery-mccb-160', 'Suntree DC breaker 2P 160 A 500 V', 2200),
  ian('battery-mccb-200', 'Suntree DC breaker 2P 200 A 1000 V', 3000),
  ian('battery-mccb-250', 'Suntree DC breaker 2P 250 A 500 V', 2400),
  ...([32, 63] as const).map((a) => ian(`ac-mcb-${a}`, `Suntree AC breaker 2P ${a} A 400 V`, 250)),
  ...([16, 20, 25, 32, 40] as const).map((a) => sg(`ac-mcb-${a}`, `CHINT AC MCB YCB7-63N 2P ${a} A`, 180)),
  ...([50, 63] as const).map((a) => sg(`ac-mcb-${a}`, `CHINT AC MCB YCB7-63N 2P ${a} A`, 200)),
  // Wire (per metre)
  ian('battery-cable-25', 'JOCA battery wire 25 mm² red/black, per metre', 211),
  ian('battery-cable-50', 'JOCA battery wire 50 mm² red/black, per metre', 547),
  ian('thhn-5.5', 'Euro Wires THHN 5.5 mm², per metre', 72),
  ian('thhn-8', 'Euro Wires THHN 8.0 mm², per metre', 112),
  ian('thhn-14', 'Hypertech THHN 14 mm², per metre', 205),
  ian('thhn-22', 'Hypertech THHN 22 mm², per metre', 320),
  // DC
  ian('mc4-6mm-pair', 'MC4 connector, male and female (pair)', 40),
];
