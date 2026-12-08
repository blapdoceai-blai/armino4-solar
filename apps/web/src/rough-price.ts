/**
 * Rough price range shown free before a client's purchasing list is opened (migration 77, Billy 8 Dec 2026).
 * Not from supplier prices and not a quote: kWp × ₱/kWp + battery kWh × ₱/kWh at the low and high rates
 * the ARMINO4 team sets (billing_config.rough_*), rounded out to ₱10,000.
 */
import type { RoughRates } from './cloud/price-list';

export interface RoughRange {
  low: number;
  high: number;
}

export function roughRange(kWp: number, batteryKwh: number, r: RoughRates): RoughRange | null {
  if (!(kWp > 0)) return null;
  const kwh = Math.max(0, batteryKwh || 0);
  const low = Math.floor((kWp * r.perKwpLow + kwh * r.perBatteryKwhLow) / 10_000) * 10_000;
  const high = Math.ceil((kWp * r.perKwpHigh + kwh * r.perBatteryKwhHigh) / 10_000) * 10_000;
  return { low, high: Math.max(low, high) };
}
