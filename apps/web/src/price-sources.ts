import type { PriceEntry } from '@armino4/solar-engine';
import { OFFERS } from './state';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
};

/** Each supplier the prices come from with its newest price-list date, newest first. */
export function priceSources(offers: PriceEntry[] = OFFERS): { supplier: string; date: string }[] {
  const latest = new Map<string, string>();
  for (const o of offers) {
    const name = o.supplier.replace(/\s*\(.*\)\s*$/, '');
    if ((latest.get(name) ?? '') < o.priceDate) latest.set(name, o.priceDate);
  }
  return [...latest].map(([supplier, date]) => ({ supplier, date })).sort((x, y) => y.date.localeCompare(x.date) || x.supplier.localeCompare(y.supplier));
}

/** Footer line: which price lists the app uses and how old each is (replaces the Prime-Tech-only line, 2026-11-30). */
export function priceSourcesText(offers: PriceEntry[] = OFFERS): string {
  const s = priceSources(offers).map((x) => `${x.supplier} (${day(x.date)})`);
  const list = s.length <= 1 ? s.join('') : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}`;
  return `Prices: the cheapest per item from ${list}.`;
}
