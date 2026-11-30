/**
 * Two supplier price lists Billy sent on 2026-11-30 (photos), transcribed as printed.
 * Kept as reference data: the BOM still prices from primetech-2026-11-28 until Billy picks how
 * suppliers are chosen. `flag` marks entries that look wrong and must be confirmed before use.
 * Models without datasheet values (SOFAR, Trina, JA, JinKo, Astronergy) cannot be designed with yet.
 */

export interface SupplierListItem {
  id: string;
  brand: string;
  category: string;
  model: string;
  /** pc, m, roll 100 m, pallet, … */
  unit: string;
  pricePhp: number;
  wholesalePhp?: number;
  minOrder?: number;
  note?: string;
  /** Looks wrong as printed: confirm with the supplier before using. */
  flag?: string;
}

export interface SupplierList {
  supplier: string;
  source: string;
  /** Date printed on the list, or the date received when none is printed. */
  priceDate: string;
  vat: 'excluded' | 'not stated';
  priceBasis: string;
  items: SupplierListItem[];
}

type Row = [id: string, brand: string, category: string, model: string, unit: string, price: number, extra?: Partial<SupplierListItem>];
const rows = (r: Row[]): SupplierListItem[] => r.map(([id, brand, category, model, unit, pricePhp, extra]) => ({ id, brand, category, model, unit, pricePhp, ...extra }));

const INTRO = 'Introductory price; 5-yr replacement warranty (10 yrs with SOFAR battery)';
const w = (wholesalePhp: number, minOrder: number, note?: string): Partial<SupplierListItem> => ({ wholesalePhp, minOrder, ...(note ? { note } : {}) });

/** "Solar Pricelist" with no company name on it (name to confirm with Billy). Prices VAT excluded. */
export const SOLAR_PRICELIST: SupplierList = {
  supplier: 'Solar Pricelist (supplier name to confirm)',
  source: 'Photo from Billy, 2026-11-30 (no date or company printed)',
  priceDate: '2026-11-30',
  vat: 'excluded',
  priceBasis: 'Price VAT ex.; wholesale price VAT ex. at the minimum order',
  items: rows([
    ['sp-soeasy-rail-2400', 'SOEASY', 'Mounting', 'Aluminium rail 2.4 m', 'pc', 480, w(460, 200)],
    ['sp-soeasy-lfoot', 'SOEASY', 'Mounting', 'L-feet set', 'set', 55, w(45, 168)],
    ['sp-soeasy-end-clamp', 'SOEASY', 'Mounting', 'End clamp', 'pc', 33, w(28, 340)],
    ['sp-soeasy-mid-clamp', 'SOEASY', 'Mounting', 'Mid clamp', 'pc', 30, w(25, 340)],
    ['sp-soeasy-rail-connector', 'SOEASY', 'Mounting', 'Rail connector', 'pc', 43, w(38, 224)],
    ['sp-soeasy-roof-hook', 'SOEASY', 'Mounting', 'Roof hook', 'pc', 250, w(240, 30)],
    ['sp-soeasy-ground-clip', 'SOEASY', 'Mounting', 'Grounding clip', 'pc', 8, w(5, 500)],
    ['sp-soeasy-ground-lug', 'SOEASY', 'Mounting', 'Grounding lug', 'pc', 38, w(30, 500)],
    ['sp-soeasy-hanger-bolt', 'SOEASY', 'Mounting', 'Hanger bolt set', 'set', 125, w(115, 80)],
    ['sp-sofar-hyd-6k-ls1-pro', 'SOFAR', 'Hybrid inverter', 'HYD-6K-LS1-PRO', 'pc', 40000, w(38000, 3, INTRO)],
    ['sp-sofar-hyd-8k-ls1-pro', 'SOFAR', 'Hybrid inverter', 'HYD-8K-LS1-PRO', 'pc', 52000, w(50000, 3, INTRO)],
    ['sp-sofar-hyd-10k-ls1', 'SOFAR', 'Hybrid inverter', 'HYD-10K-LS1', 'pc', 60000, w(58000, 3, INTRO)],
    ['sp-sofar-hyd-12k-ls1', 'SOFAR', 'Hybrid inverter', 'HYD-12K-LS1', 'pc', 72000, w(70000, 3, INTRO)],
    ['sp-sofar-battery-16kwh', 'SOFAR', 'Battery', '16 kWh battery, 314 Ah, 51.2 V LiFePO4', 'pc', 92000, w(90000, 5, '10-yr replacement warranty with SOFAR inverter')],
    ['sp-trina-vertex-n-610-635', 'Trina Solar', 'Solar panel', 'TSM-NEG19RC.20 (Vertex N) 610-635 W N-type i-TOPCon bifacial dual-glass', 'pc', 5800, w(5750, 36, 'Special price; wattage within 610-635 W not stated')],
    ['sp-ja-625', 'JA Solar', 'Solar panel', 'JA 625 W', 'pc', 6000, w(5950, 36)],
    ['sp-pntech-4mm-100m', 'PNTECH', 'Solar cable', '4 mm² solar cable', 'roll 100 m', 4300, w(4200, 10)],
    ['sp-pntech-6mm-100m', 'PNTECH', 'Solar cable', '6 mm² solar cable', 'roll 100 m', 6300, w(6200, 10)],
    ['sp-goodwe-6kw', 'GoodWe', 'Inverter', '6 kW', 'pc', 42000, { flag: 'Model not stated: confirm it is the hybrid (ES Uniq) and not on-grid only' }],
    ['sp-goodwe-10kw', 'GoodWe', 'Inverter', '10 kW', 'pc', 65000, { flag: 'Model not stated: confirm it is the hybrid (ES Uniq) and not on-grid only' }],
    ['sp-goodwe-12kw', 'GoodWe', 'Inverter', '12 kW', 'pc', 76000, { flag: 'Model not stated: confirm it is the GW12K-ES-C10 hybrid' }],
    ['sp-goodwe-30kw-ongrid', 'GoodWe', 'Inverter', '30 kW on-grid, 220 V, three-phase, 4 MPPTs', 'pc', 92000, w(90000, 2)],
    ['sp-goodwe-50kw-ongrid', 'GoodWe', 'Inverter', '50 kW on-grid, 220 V, three-phase, 6 MPPTs', 'pc', 125000, { ...w(120000, 2), flag: 'Printed "125,00": read as ₱125,000' }],
    ['sp-goodwe-ez-link-3000', 'GoodWe', 'Accessory', 'EZ Link 3000', 'pc', 4000],
    ['sp-goodwe-ezlogger-3000c', 'GoodWe', 'Accessory', 'EzLogger3000C', 'pc', 18000],
    ['sp-goodwe-gm330', 'GoodWe', 'Accessory', 'GM330 smart meter', 'pc', 5000],
    ['sp-confly-mc4', 'CONFLY', 'Connector', 'MC4 photovoltaic connector 1500 V', 'pc', 45, { ...w(40, 600), flag: 'Per piece or per pair not stated' }],
  ]),
};

const DR = 'Dealer & installer price (DR&INSLRS); VAT not stated';
const m = (note: string): Partial<SupplierListItem> => ({ note });

/** 1SOLARMAN, Quezon City. "Date Updated: Q4 09-26-2026". */
export const ONESOLARMAN: SupplierList = {
  supplier: '1SOLARMAN',
  source: 'Price list photos from Billy, 2026-11-30 (Date Updated: Q4 09-26-2026)',
  priceDate: '2026-09-26',
  vat: 'not stated',
  priceBasis: DR,
  items: rows([
    // Panels
    ['1sm-jinko-tiger-neo-565', 'JinKo', 'Solar panel', 'Tiger Neo 565 W N-type mono-facial (Cebu branch)', 'pc', 5400],
    ['1sm-jinko-tiger-neo-565-pallet', 'JinKo', 'Solar panel', 'Tiger Neo 565 W N-type mono-facial (Cebu branch)', 'pc, pallet of 31', 5200],
    ['1sm-astronergy-n7-625', 'Astronergy', 'Solar panel', 'N7 625 W N-type bifacial', 'pc, pallet of 36', 5400],
    ['1sm-dah-640', 'DAH', 'Solar panel', '640 W N-type bifacial', 'pc, pallet of 37', 5900],
    ['1sm-astronergy-n7-630', 'Astronergy', 'Solar panel', 'N7 630 W N-type bifacial', 'pc, pallet of 36', 5900, m('Costs more than the 625 W version (₱5,400)')],
    // LEADER PV and battery cable (red and black are the same price)
    ['1sm-leader-6mm-m', 'LEADER', 'PV cable', '6 mm² black/red DC1500V single core', 'm', 75],
    ['1sm-leader-6mm-100m', 'LEADER', 'PV cable', '6 mm² black/red DC1500V single core', 'roll 100 m', 7200],
    ['1sm-leader-6mm-150m', 'LEADER', 'PV cable', '6 mm² black/red DC1500V single core', 'roll 150 m', 10800],
    ['1sm-leader-6mm-300m', 'LEADER', 'PV cable', '6 mm² black/red DC1500V single core', 'roll 300 m', 19500],
    ['1sm-leader-4mm-m', 'LEADER', 'PV cable', '4 mm² black/red DC1500V single core', 'm', 55],
    ['1sm-leader-4mm-100m', 'LEADER', 'PV cable', '4 mm² black/red DC1500V single core', 'roll 100 m', 5500],
    ['1sm-leader-4mm-150m', 'LEADER', 'PV cable', '4 mm² black/red DC1500V single core', 'roll 150 m', 7500],
    ['1sm-leader-4mm-300m', 'LEADER', 'PV cable', '4 mm² black/red DC1500V single core', 'roll 300 m', 13500],
    ['1sm-leader-ground-4mm-m', 'LEADER', 'Grounding wire', '4 mm² PV grounding wire', 'm', 45],
    ['1sm-leader-ground-4mm-100m', 'LEADER', 'Grounding wire', '4 mm² PV grounding wire', 'roll 100 m', 3500],
    ['1sm-leader-ground-6mm-m', 'LEADER', 'Grounding wire', '6 mm² PV grounding wire', 'm', 90],
    ['1sm-leader-ground-6mm-100m', 'LEADER', 'Grounding wire', '6 mm² PV grounding wire', 'roll 100 m', 8500],
    ['1sm-leader-ground-8mm-m', 'LEADER', 'Grounding wire', '8 mm² PV grounding wire', 'm', 95],
    ['1sm-leader-ground-8mm-100m', 'LEADER', 'Grounding wire', '8 mm² PV grounding wire', 'roll 100 m', 8000, { flag: 'Roll of 8 mm² (₱8,000) is cheaper than 6 mm² (₱8,500)' }],
    ['1sm-leader-twin-4mm-m', 'LEADER', 'PV cable', '4 mm² black DC1500V twin core', 'm', 100],
    ['1sm-leader-twin-4mm-100m', 'LEADER', 'PV cable', '4 mm² black DC1500V twin core', 'roll 100 m', 9500],
    ['1sm-leader-twin-6mm-m', 'LEADER', 'PV cable', '6 mm² black DC1500V twin core', 'm', 135],
    ['1sm-leader-twin-6mm-100m', 'LEADER', 'PV cable', '6 mm² black DC1500V twin core', 'roll 100 m', 13200],
    ['1sm-leader-batt-10mm-m', 'LEADER', 'Battery cable', '10 mm² black/red battery cable', 'm', 180],
    ['1sm-leader-batt-10mm-100m', 'LEADER', 'Battery cable', '10 mm² black/red battery cable', 'roll 100 m', 16000],
    ['1sm-leader-batt-16mm-m', 'LEADER', 'Battery cable', '16 mm² black/red battery cable', 'm', 320],
    ['1sm-leader-batt-16mm-100m', 'LEADER', 'Battery cable', '16 mm² black/red battery cable', 'roll 100 m', 30000],
    ['1sm-leader-batt-25mm-m', 'LEADER', 'Battery cable', '25 mm² black/red battery cable', 'm', 450],
    ['1sm-leader-batt-25mm-100m', 'LEADER', 'Battery cable', '25 mm² black/red battery cable', 'roll 100 m', 38000],
    ['1sm-leader-batt-35mm-m', 'LEADER', 'Battery cable', '35 mm² black/red battery cable', 'm', 580],
    ['1sm-leader-batt-35mm-100m', 'LEADER', 'Battery cable', '35 mm² black/red battery cable', 'roll 100 m', 55000],
    ['1sm-leader-batt-50mm-m', 'LEADER', 'Battery cable', '50 mm² black/red battery cable', 'm', 600],
    ['1sm-leader-batt-50mm-100m', 'LEADER', 'Battery cable', '50 mm² black/red battery cable', 'roll 100 m', 56000],
    ['1sm-battery-lug-35', 'LEADER', 'Battery cable', 'Battery lug 35 mm² SC35-8-E', 'pc', 20],
    // Tools
    ['1sm-leader-mc4-spanner', 'LEADER', 'Tool', 'Open-end spanner & unlocking tool for MC4, PV-BN101A', 'pc', 120],
    ['1sm-leader-wire-stripper', 'LEADER', 'Tool', 'Wire stripper plier 2.5/4/6 mm²', 'pc', 630],
    ['1sm-leader-cutting-tool', 'LEADER', 'Tool', 'Cutting tool', 'pc', 200],
    ['1sm-leader-crimping-plier', 'LEADER', 'Tool', 'Crimping plier for MC4 pins, 2.5/4/6 mm²', 'pc', 460],
    // LEADER MC4
    ['1sm-leader-mc4', 'LEADER', 'Connector', 'SY-MBC1546 MC4 connector 1500 V', 'pc', 50, { flag: 'Per piece or per pair not stated' }],
    ['1sm-leader-y-2in1', 'LEADER', 'Connector', 'SY-BY21-AB 2-in-1 Y-branch', 'pc', 250],
    ['1sm-leader-y-3in1', 'LEADER', 'Connector', 'SY-BY31-AB 3-in-1 Y-branch', 'pc', 380],
    ['1sm-leader-y-4in1', 'LEADER', 'Connector', 'SY-BY41-AB 4-in-1 Y-branch', 'pc', 540],
    ['1sm-leader-t-2in1', 'LEADER', 'Connector', 'SY-BA21-AB 2-in-1 T-branch', 'pc', 250],
    ['1sm-leader-t-3in1', 'LEADER', 'Connector', 'SY-BA31-AB 3-in-1 T-branch', 'pc', 360],
    ['1sm-leader-t-4in1', 'LEADER', 'Connector', 'SY-BA41-AB 4-in-1 T-branch', 'pc', 520],
    ['1sm-leader-t-5in1', 'LEADER', 'Connector', 'SY-BA51-AB 5-in-1 T-branch', 'pc', 620],
    ['1sm-leader-t-6in1', 'LEADER', 'Connector', 'SY-BA61-AB 6-in-1 T-branch', 'pc', 850],
    // Suntree AC SPD / MCB / MCCB 2-pole
    ['1sm-suntree-ac-spd-2p', 'Suntree', 'AC protection', 'AC SPD 2P SUP1-40-AC400V2P2040K', 'pc', 630],
    ['1sm-suntree-ac-spd-4p', 'Suntree', 'AC protection', 'AC SPD 4P SUP1-40-AC400V4P2040KA', 'pc', 900],
    ...([16, 20, 25] as const).map((a): Row => [`1sm-suntree-ac-mcb-2p-${a}a`, 'Suntree', 'AC protection', `${a}A AC MCB 2P SCB8-63-AC400V2P`, 'pc', 360]),
    ...([32, 40, 50, 63] as const).map((a): Row => [`1sm-suntree-ac-mcb-2p-${a}a`, 'Suntree', 'AC protection', `${a}A AC MCB 2P SCB8-63-AC400V2P`, 'pc', 540]),
    ...([80, 100, 125] as const).map((a): Row => [`1sm-suntree-ac-mcb-2p-${a}a`, 'Suntree', 'AC protection', `${a}A AC MCB 2P SCB8-125-AC400V2P`, 'pc', 810]),
    ...(
      [
        [32, 880, '125M'],
        [40, 880, '125M'],
        [50, 1040, '125M'],
        [63, 1200, '125M'],
        [80, 1220, '125M'],
        [100, 1320, '125M'],
        [125, 1520, '125M'],
        [160, 1800, '250M'],
        [180, 1800, '250M'],
        [200, 1820, '250M'],
        [225, 2000, '250M'],
        [250, 2100, '250M'],
      ] as const
    ).map(([a, p, f]): Row => [`1sm-suntree-ac-mccb-2p-${a}a`, 'Suntree', 'AC protection', `${a}A AC MCCB SM8-${f}-AC230V2P`, 'pc', p]),
    // Suntree AC MCCB 3-pole
    ...(
      [
        [32, 1300, '125M'],
        [40, 1300, '125M'],
        [50, 1300, '125M'],
        [63, 1300, '125M'],
        [80, 1500, '125M'],
        [100, 1500, '125M'],
        [125, 1500, '125M'],
        [150, 1900, '250M'],
        [180, 2300, '250M'],
        [200, 2300, '250M'],
        [250, 3190, '250M'],
        [300, 6965, '400M'],
      ] as const
    ).map(([a, p, f]): Row => [`1sm-suntree-ac-mccb-3p-${a}a`, 'Suntree', 'AC protection', `${a}A AC MCCB SM8-${f}-AC400V3P`, 'pc', p]),
    // Suntree DC SPD / MCB / MCCB
    ['1sm-suntree-dc-spd-2p-600v', 'Suntree', 'DC protection', 'DC SPD 2P SUP2H1-PV-DC1KV2P2040KA 600V', 'pc', 1000],
    ['1sm-suntree-dc-spd-2p-800v', 'Suntree', 'DC protection', 'DC SPD 2P SUP2H1-PV-DC1KV2P2040KA 800V', 'pc', 1300],
    ['1sm-suntree-dc-spd-3p', 'Suntree', 'DC protection', 'DC SPD 3P SUP2H1-PV-DC1KV3P2040KA', 'pc', 1500],
    ['1sm-suntree-dc-mcb-2p-16a', 'Suntree', 'DC protection', '16A DC MCB 2P SL7N-63-DC600V2P', 'pc', 750],
    ['1sm-suntree-dc-mcb-2p-20a', 'Suntree', 'DC protection', '20A DC MCB 2P SL7N-63-DC600V2P', 'pc', 750],
    ['1sm-suntree-dc-mcb-2p-25a', 'Suntree', 'DC protection', '25A DC MCB 2P SL7N-63-DC600V2P', 'pc', 630, { flag: 'Cheaper than the 16A and 20A (₱750): confirm' }],
    ['1sm-suntree-dc-mcb-2p-25a-800v', 'Suntree', 'DC protection', '25A DC MCB 2P SL7N-63-DC800V2P', 'pc', 800],
    ['1sm-suntree-dc-mcb-2p-50a', 'Suntree', 'DC protection', '50A DC MCB 2P SL7N-63-DC600V2P', 'pc', 900],
    ['1sm-suntree-dc-mcb-2p-80a', 'Suntree', 'DC protection', '80A DC MCB 2P SL7N-63-DC1000V2P', 'pc', 1600],
    ['1sm-suntree-dc-mcb-2p-100a', 'Suntree', 'DC protection', '100A DC MCB 2P SL7N-63-DC600V2P', 'pc', 1600],
    ['1sm-suntree-dc-mcb-4p-20a', 'Suntree', 'DC protection', '20A DC MCB 4P SL7N-63-DC1KV4P', 'pc', 1200],
    ['1sm-suntree-dc-mcb-4p-25a', 'Suntree', 'DC protection', '25A DC MCB 4P SL7N-63-DC1KV4P', 'pc', 1200],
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
    ).map(([a, p, f]): Row => [`1sm-suntree-dc-mccb-2p-${a}a`, 'Suntree', 'DC protection', `${a}A DC MCCB 2P 1000V SM8-${f}-DC1KV2P`, 'pc', p]),
    ['1sm-suntree-dc-isolator-32a', 'Suntree', 'DC protection', 'DC isolator switch SISO-40MC-DC1KV2P32A', 'pc', 2500],
    // Suntree ATS
    ['1sm-suntree-ats-2p-63a', 'Suntree', 'ATS', '63A ATS 2P SQ8W-63-AC230V2P63A', 'pc', 3200],
    ['1sm-suntree-ats-2p-100a', 'Suntree', 'ATS', '100A ATS 2P SQ8W-100-AC230V2P', 'pc', 4500],
    ['1sm-suntree-ats-2p-125a', 'Suntree', 'ATS', '125A ATS 2P SQ8M-125-AC230V2P', 'pc', 4500],
    ['1sm-suntree-ats-2p-160a', 'Suntree', 'ATS', '160A ATS 2P SQ8M-250-AC230V2P', 'pc', 5600],
    ['1sm-suntree-ats-2p-200a', 'Suntree', 'ATS', '200A ATS 2P SQ8M-250-AC230V2P', 'pc', 5800],
    ['1sm-suntree-ats-2p-250a', 'Suntree', 'ATS', '250A ATS 2P SQ8M-250-AC230V2P', 'pc', 6000],
    ['1sm-suntree-ats-3p-100a', 'Suntree', 'ATS', '100A ATS 3P SQ8W-125-AC400V3P', 'pc', 5100],
    ['1sm-suntree-ats-3p-125a', 'Suntree', 'ATS', '125A ATS 3P SQ8W-125-AC400V3P', 'pc', 5200],
    ['1sm-suntree-ats-3p-160a', 'Suntree', 'ATS', '160A ATS 3P SQ8W-250-AC400V3P', 'pc', 6000],
    ['1sm-suntree-ats-3p-250a', 'Suntree', 'ATS', '250A ATS 3P SQ8W-250-AC400V3P', 'pc', 6200],
    ['1sm-suntree-ats-3p-300a', 'Suntree', 'ATS', '300A ATS 3P SQ8W-400-AC400V3P', 'pc', 18600],
    // Cable duct, distribution boxes, conduit, enclosures
    ['1sm-cable-duct-2x2-slotted', '1SOLARMAN', 'Cable duct', 'Cable duct 2 in × 2 in × 2 m, slotted', 'pc', 280],
    ['1sm-cable-duct-2x2-plain', '1SOLARMAN', 'Cable duct', 'Cable duct 2 in × 2 in × 2 m, non-slotted', 'pc', 280],
    ['1sm-cable-duct-1.5x1.5', '1SOLARMAN', 'Cable duct', 'Cable duct 1.5 in × 1.5 in × 2 m', 'pc', 150],
    ['1sm-dist-box-5', '1SOLARMAN', 'Distribution box', 'Distribution box HT 5-way', 'pc', 380],
    ['1sm-dist-box-8', '1SOLARMAN', 'Distribution box', 'Distribution box HT 8-way', 'pc', 450],
    ['1sm-dist-box-12', '1SOLARMAN', 'Distribution box', 'Distribution box HT 12-way', 'pc', 550],
    ['1sm-dist-box-18', '1SOLARMAN', 'Distribution box', 'Distribution box HT 18-way', 'pc', 750],
    ['1sm-dist-box-24', '1SOLARMAN', 'Distribution box', 'Distribution box HT 24-way', 'pc', 880],
    ['1sm-hdpe-3-4-m', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit 3/4" 25 mm²', 'm', 7500, { flag: 'Printed ₱7,500 per metre but ₱6,800 per 100 m roll: likely ₱75/m' }],
    ['1sm-hdpe-3-4-100m', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit 3/4" 25 mm²', 'roll 100 m', 6800],
    ['1sm-hdpe-1-m', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit 1" 32 mm²', 'm', 95],
    ['1sm-hdpe-1-100m', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit 1" 32 mm²', 'roll 100 m', 8800],
    ['1sm-hdpe-1-1-4-m', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit 1-1/4" 38 mm²', 'm', 110],
    ['1sm-hdpe-1-1-4-100m', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit 1-1/4" 38 mm²', 'roll 100 m', 9300],
    ['1sm-hdpe-1-1-2-m', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit 1-1/2" 40 mm²', 'm', 130],
    ['1sm-hdpe-1-1-2-100m', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit 1-1/2" 40 mm²', 'roll 100 m', 11800],
    ['1sm-hdpe-adaptor-3-4', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit adaptor 3/4"', 'pc', 50],
    ['1sm-hdpe-adaptor-1', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit adaptor 1"', 'pc', 65],
    ['1sm-hdpe-adaptor-1-1-4', '1SOLARMAN', 'Conduit', 'HDPE spiral conduit adaptor 1-1/4"', 'pc', 70],
    ['1sm-cabinet-300x250x150', '1SOLARMAN', 'Enclosure', 'Electrical metal cabinet 300 × 250 × 150', 'pc', 1300],
    ['1sm-cabinet-400x300x200', '1SOLARMAN', 'Enclosure', 'Electrical metal cabinet 400 × 300 × 200', 'pc', 1500],
    ['1sm-cabinet-500x400x200', '1SOLARMAN', 'Enclosure', 'Electrical metal cabinet 500 × 400 × 200', 'pc', 2350],
    ['1sm-cabinet-700x500x250', '1SOLARMAN', 'Enclosure', 'Electrical metal cabinet 700 × 500 × 250', 'pc', 4500],
    ['1sm-cabinet-800x600x200', '1SOLARMAN', 'Enclosure', 'Electrical metal cabinet 800 × 600 × 200', 'pc', 5300],
    // ANDSOLAR protection
    ['1sm-andsolar-amcl-b2', 'ANDSOLAR', 'Rapid shutdown', 'AMCL-B2 rapid shutdown device (in 1.5 m, out 1.4 m)', 'pc', 3184.2],
    ['1sm-andsolar-adcu-b', 'ANDSOLAR', 'Rapid shutdown', 'ADCU-B data central unit with LAN port', 'pc', 11614.4],
    ['1sm-andsolar-emergency-switch', 'ANDSOLAR', 'Rapid shutdown', 'Emergency switch', 'pc', 762.5],
    // Portable power stations
    ['1sm-ps-4800', '1SOLARMAN', 'Portable power station', 'PS-4800 (NM) 2662 Wh / 3500 W', 'pc', 53100],
    ['1sm-ps-5800max', '1SOLARMAN', 'Portable power station', 'PS-5800MAX 5325 Wh / 3500 W', 'pc', 98100],
    ['1sm-pv-4840', '1SOLARMAN', 'Portable power station', 'PV-4840 48 V solar controller for PS-5800PRO-PH', 'pc', 8910],
    ['1sm-es-3000', '1SOLARMAN', 'Portable power station', 'ES-3000 welding power station 3848 Wh / 4000 W / 48 V / 20 A', 'pc', 134100],
    ['1sm-ps-1223', '1SOLARMAN', 'Portable power station', 'PS-1223 23552 Wh / 4000 W', 'pc', 449100],
    // Sealant, SMA, Tigo
    ['1sm-baiyun-sealant-white', 'Baiyun', 'Sealant', 'Module adhesive white 310 ml', 'pc', 230],
    ['1sm-baiyun-sealant-clear', 'Baiyun', 'Sealant', 'Module adhesive translucent 310 ml', 'pc', 230],
    ['1sm-tigo-tap', 'Tigo', 'Optimizer', 'Tigo TAP', 'pc', 7500],
    ['1sm-tigo-ts4-a-s', 'Tigo', 'Optimizer', 'TS4-A-S 1500VUL/1000TUV 1.2 m cable, 1:1 panel', 'pc', 2343.75],
    ['1sm-sma-stp110-core', 'SMA', 'Inverter', 'STP110KW CORE', 'pc', 403125],
    ['1sm-sma-edmm-10', 'SMA', 'Accessory', 'Data Manager EDMM-10 without WLAN', 'pc', 75000],
  ]),
};

export const SUPPLIER_LISTS: SupplierList[] = [SOLAR_PRICELIST, ONESOLARMAN];

/**
 * The same item (or the same job) on several lists, for comparing. `primetech` is an id in
 * primetech-2026-11-28 PRICES. `sameItem` false means a different brand doing the same job.
 */
export const PRICE_COMPARISON: { item: string; primetech?: string; solarPricelist?: string; oneSolarman?: string; sameItem: boolean; note?: string }[] = [
  { item: 'DAH 640 W panel', primetech: 'dah-640', oneSolarman: '1sm-dah-640', sameItem: true, note: '1SOLARMAN price is per piece by the pallet of 37' },
  { item: 'GoodWe 6 kW', primetech: 'goodwe-hybrid-6k', solarPricelist: 'sp-goodwe-6kw', sameItem: true, note: 'Confirm the Solar Pricelist one is the hybrid' },
  { item: 'GoodWe 10 kW', primetech: 'goodwe-hybrid-10k', solarPricelist: 'sp-goodwe-10kw', sameItem: true, note: 'Confirm the Solar Pricelist one is the hybrid' },
  { item: 'GoodWe 12 kW (ES Uniq)', primetech: 'goodwe-gw12k-es-c10', solarPricelist: 'sp-goodwe-12kw', sameItem: true, note: 'Confirm the Solar Pricelist one is the GW12K-ES-C10' },
  { item: '4 mm² PV cable, 100 m', primetech: 'leader-dc4-red-100m', solarPricelist: 'sp-pntech-4mm-100m', oneSolarman: '1sm-leader-4mm-100m', sameItem: false, note: 'PrimeTech and 1SOLARMAN are LEADER; Solar Pricelist is PNTECH' },
  { item: '6 mm² PV cable, 100 m', primetech: 'leader-dc6-red-100m', solarPricelist: 'sp-pntech-6mm-100m', oneSolarman: '1sm-leader-6mm-100m', sameItem: false, note: 'PrimeTech and 1SOLARMAN are LEADER; Solar Pricelist is PNTECH' },
  { item: '4 mm² twin-core PV cable, 100 m', primetech: 'dc4-twin-100m', oneSolarman: '1sm-leader-twin-4mm-100m', sameItem: true },
  { item: '6 mm² twin-core PV cable, 100 m', primetech: 'dc6-twin-100m', oneSolarman: '1sm-leader-twin-6mm-100m', sameItem: true },
  { item: 'MC4 connector', primetech: 'mc4-6mm-pair', solarPricelist: 'sp-confly-mc4', oneSolarman: '1sm-leader-mc4', sameItem: false, note: 'PrimeTech is per pair; the other two do not say' },
  { item: 'Rail 2.4 m', primetech: 'goomax-rail-2400', solarPricelist: 'sp-soeasy-rail-2400', sameItem: false, note: 'GOOMAX vs SOEASY' },
  { item: 'L-foot', primetech: 'goomax-lfoot-tek75', solarPricelist: 'sp-soeasy-lfoot', sameItem: false, note: 'GOOMAX (with Tek screw) vs SOEASY set' },
  { item: 'Mid clamp', primetech: 'goomax-mid-30', solarPricelist: 'sp-soeasy-mid-clamp', sameItem: false },
  { item: 'End clamp', primetech: 'goomax-end-30', solarPricelist: 'sp-soeasy-end-clamp', sameItem: false },
  { item: 'Rail connector', primetech: 'goomax-splice', solarPricelist: 'sp-soeasy-rail-connector', sameItem: false },
  { item: 'Grounding lug', primetech: 'goomax-ground-lug', solarPricelist: 'sp-soeasy-ground-lug', sameItem: false },
  { item: 'Grounding / earthing clip', primetech: 'goomax-earth-clip', solarPricelist: 'sp-soeasy-ground-clip', sameItem: false },
  { item: 'Hanger bolt', primetech: 'hanger-m10-200', solarPricelist: 'sp-soeasy-hanger-bolt', sameItem: false, note: 'PrimeTech M10 200 mm bolt vs SOEASY set' },
];
