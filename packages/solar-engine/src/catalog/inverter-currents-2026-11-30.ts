/**
 * AC and battery currents from the inverter datasheets, for sizing breakers, wire, fuses and the
 * battery MCCB at 125% (Billy 2026-11-30: size from the datasheet, not doc 02's fixed values).
 * Kept here by catalog id so the server needs no spec migration: inverters not listed fall back to
 * rated kW ÷ 230 V (AC) and kW ÷ 48 V (battery).
 * - Deye SG01LP1 datasheet 2024-04-16: max AC input/output, 100 A grid-to-load pass-through, battery current.
 * - Deye SG05LP1-EU-AM2-P datasheet 2026-09-11: same rows.
 * - GoodWe ES Uniq datasheet V2.1: max AC current to grid; from grid (75 A on 8-12 kW, includes backup
 *   loads with grid); max continuous charge/discharge current.
 */
export interface InverterCurrents {
  maxAcOutputA: number;
  maxAcInputA: number;
  acPassThroughA?: number;
  maxBatteryCurrentA: number;
}

export const INVERTER_CURRENTS: Record<string, InverterCurrents> = {
  'deye-sun-12k-sg01lp1': { maxAcOutputA: 57.4, maxAcInputA: 60, acPassThroughA: 100, maxBatteryCurrentA: 220 },
  'deye-sun-14k-sg01lp1': { maxAcOutputA: 67, maxAcInputA: 70, acPassThroughA: 100, maxBatteryCurrentA: 250 },
  'deye-sun-16k-sg01lp1': { maxAcOutputA: 76.5, maxAcInputA: 80, acPassThroughA: 100, maxBatteryCurrentA: 290 },
  'deye-sun-6k-sg05lp1': { maxAcOutputA: 28.7, maxAcInputA: 30, acPassThroughA: 40, maxBatteryCurrentA: 135 },
  'deye-sun-8k-sg05lp1': { maxAcOutputA: 38.3, maxAcInputA: 40, acPassThroughA: 50, maxBatteryCurrentA: 190 },
  'deye-sun-10k-sg05lp1': { maxAcOutputA: 47.9, maxAcInputA: 50, acPassThroughA: 50, maxBatteryCurrentA: 210 },
  'goodwe-hybrid-6k': { maxAcOutputA: 30, maxAcInputA: 40, maxBatteryCurrentA: 140 },
  'goodwe-hybrid-8k': { maxAcOutputA: 40, maxAcInputA: 75, maxBatteryCurrentA: 160 },
  'goodwe-hybrid-10k': { maxAcOutputA: 50, maxAcInputA: 75, maxBatteryCurrentA: 200 },
  'goodwe-gw12k-es-c10': { maxAcOutputA: 60, maxAcInputA: 75, maxBatteryCurrentA: 240 },
};
