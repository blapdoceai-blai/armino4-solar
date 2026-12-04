/**
 * Old supplier prices (Billy 2026-12-04: "what if the price the system uses is an old one?").
 *
 * A design's purchasing list takes each item's cheapest current price, and that can be a price list
 * that is months old. This finds every priced line whose price date is older than the company's
 * limit (Company tab, default 60 days) or past its valid-until date, so the installer sees it before
 * quoting. Internal only: never on the client's quote PDF or proposal page, and never for crew.
 */
import type { BomLine, PriceEntry } from '@armino4/solar-engine';

/** App default when the company has not set its own limit. */
export const DEFAULT_OLD_PRICE_DAYS = 60;
export const MIN_OLD_PRICE_DAYS = 7;
export const MAX_OLD_PRICE_DAYS = 365;

export const clampOldPriceDays = (x: unknown): number => {
  const n = typeof x === 'number' ? x : Number(x);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_OLD_PRICE_DAYS;
  return Math.min(MAX_OLD_PRICE_DAYS, Math.max(MIN_OLD_PRICE_DAYS, Math.round(n)));
};

/** Today in Manila (UTC+8), ISO. */
export const manilaToday = (now = Date.now()) => new Date(now + 8 * 3600_000).toISOString().slice(0, 10);

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000);
}

export interface OldPrice {
  itemId: string;
  description: string;
  supplier: string;
  unitPricePhp: number;
  priceDate: string;
  /** Days since the price date. */
  ageDays: number;
  /** The supplier's valid-until date has passed. */
  expired: boolean;
  validUntil?: string;
  /** Options (Good / Better / Best) whose purchasing list uses this price. */
  options: string[];
  /** A newer price for the same item from another supplier serving this job (cheapest of them), if any. */
  newer?: { supplier: string; unitPricePhp: number; priceDate: string };
}

export interface OldPriceInput {
  options: { label: string; lines: BomLine[] }[];
  /** The job's offers (already narrowed to its region): used for valid-until and newer prices. */
  offers: PriceEntry[];
  maxDays: number;
  today?: string;
  /** True when the installer typed this line's unit price on the purchasing list (then it is theirs, not the supplier's). */
  priceTyped?: (option: string, itemId: string) => boolean;
}

const plainSupplier = (s: string) => s.replace(/\s*\(.*\)\s*$/, '');

/** Every old or expired price the design uses, oldest first. Lines without a price or date are skipped. */
export function findOldPrices({ options, offers, maxDays, today = manilaToday(), priceTyped }: OldPriceInput): OldPrice[] {
  const byItem = new Map<string, OldPrice>();
  for (const { label, lines } of options) {
    for (const l of lines) {
      const priceDate = l.priceDate;
      if (l.unitPricePhp == null || !priceDate || !l.supplier) continue;
      if (l.itemId.startsWith('extra-') || priceTyped?.(label, l.itemId)) continue;
      const offer = offers.find((o) => o.itemId === l.itemId && o.supplier === l.supplier && o.priceDate === priceDate);
      const validUntil = offer?.validUntil;
      const expired = !!validUntil && validUntil < today;
      const ageDays = daysBetween(priceDate, today);
      if (ageDays <= maxDays && !expired) continue;
      const seen = byItem.get(l.itemId);
      if (seen) {
        if (!seen.options.includes(label)) seen.options.push(label);
        continue;
      }
      const newer = offers
        .filter((o) => o.itemId === l.itemId && o.priceDate > priceDate && daysBetween(o.priceDate, today) <= maxDays && !(o.validUntil && o.validUntil < today))
        .sort((a, b) => a.unitPricePhp - b.unitPricePhp || b.priceDate.localeCompare(a.priceDate))[0];
      byItem.set(l.itemId, {
        itemId: l.itemId,
        description: l.description,
        supplier: plainSupplier(l.supplier),
        unitPricePhp: l.unitPricePhp,
        priceDate,
        ageDays,
        expired,
        ...(validUntil ? { validUntil } : {}),
        options: [label],
        ...(newer ? { newer: { supplier: plainSupplier(newer.supplier), unitPricePhp: newer.unitPricePhp, priceDate: newer.priceDate } } : {}),
      });
    }
  }
  return [...byItem.values()].sort((a, b) => a.priceDate.localeCompare(b.priceDate) || a.description.localeCompare(b.description));
}

/** Old price lines of one option, by item id (for tagging rows on the purchasing list). */
export function oldPriceIds(old: OldPrice[], option: string): Set<string> {
  return new Set(old.filter((o) => o.options.includes(option)).map((o) => o.itemId));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-10-26" → "26 Oct 2026" */
export function shortDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}

/** "price from 26 Oct 2026, 39 days old" / "valid until 30 Nov 2026 (passed)" */
export function ageText(o: Pick<OldPrice, 'priceDate' | 'ageDays' | 'expired' | 'validUntil'>): string {
  const age = `price from ${shortDay(o.priceDate)}, ${o.ageDays} day${o.ageDays === 1 ? '' : 's'} old`;
  return o.expired && o.validUntil ? `${age}, valid until ${shortDay(o.validUntil)} (passed)` : age;
}

/** Banner headline, e.g. "3 items use prices older than 60 days". */
export function headline(old: OldPrice[], maxDays: number): string {
  const n = old.length;
  const expiredOnly = old.every((o) => o.expired && o.ageDays <= maxDays);
  if (expiredOnly) return `${n} item${n === 1 ? ' uses a price' : 's use prices'} past the supplier's valid-until date`;
  return `${n} item${n === 1 ? ' uses a price' : 's use prices'} older than ${maxDays} days`;
}
