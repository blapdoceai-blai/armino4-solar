/**
 * Supplier price alerts (migration 38): a supplier changed a price after a quote went out.
 * The server compares each sent quote's purchasing list with the same supplier's price now, and
 * (migration 39) flags items another supplier now sells for less.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { peso } from '../format';

export type AlertKind = 'up' | 'down' | 'out_of_stock' | 'min_order' | 'removed' | 'cheaper_elsewhere';

export interface PriceAlertLine {
  description: string;
  qty: number;
  supplier: string | null;
  quotedPricePhp: number;
  quotedPriceDate: string | null;
  currentPricePhp: number | null;
  currentPriceDate: string | null;
  changedAt: string | null;
  kind: AlertKind;
  impactPhp: number | null;
  minOrderQty: number | null;
  /** cheaper_elsewhere: the supplier that now sells it for less. */
  otherSupplier: string | null;
}

export interface QuotePriceAlert {
  quoteId: string;
  quoteNo: string;
  clientId: string;
  clientName: string;
  status: string;
  option: string;
  issuedOn: string | null;
  validUntil: string | null;
  totalPhp: number;
  lines: PriceAlertLine[];
  /** Sum of the quoted suppliers' own price changes (₱; positive = costs more now). */
  impactPhp: number;
  /** What buying the cheaper-elsewhere items from those suppliers would save (₱, positive). */
  savingPhp: number;
  cheaperItems: number;
  /** Lines that cannot be bought from the quoted supplier at the quoted quantity any more. */
  unavailable: number;
}

interface Row {
  quote_id: string;
  quote_no: string | null;
  client_id: string;
  client_name: string;
  quote_status: string;
  option_label: string;
  issued_on: string | null;
  valid_until: string | null;
  quote_total_php: number | string | null;
  description: string;
  qty: number | string;
  supplier_name: string | null;
  quoted_price_php: number | string;
  quoted_price_date: string | null;
  current_price_php: number | string | null;
  current_price_date: string | null;
  changed_at: string | null;
  kind: AlertKind;
  impact_php: number | string | null;
  min_order_qty: number | null;
  other_supplier_name?: string | null;
}

const n = (x: unknown) => (x === null || x === undefined ? 0 : Number(x));
const nn = (x: unknown) => (x === null || x === undefined ? null : Number(x));

/** Server rows (one per changed line) grouped by quote, biggest cost increase first. */
export function groupAlerts(rows: Row[]): QuotePriceAlert[] {
  const by = new Map<string, QuotePriceAlert>();
  for (const r of rows) {
    let q = by.get(r.quote_id);
    if (!q) {
      q = {
        quoteId: r.quote_id,
        quoteNo: r.quote_no ?? r.quote_id.slice(0, 8),
        clientId: r.client_id,
        clientName: r.client_name,
        status: r.quote_status,
        option: r.option_label,
        issuedOn: r.issued_on,
        validUntil: r.valid_until,
        totalPhp: n(r.quote_total_php),
        lines: [],
        impactPhp: 0,
        savingPhp: 0,
        cheaperItems: 0,
        unavailable: 0,
      };
      by.set(r.quote_id, q);
    }
    const line: PriceAlertLine = {
      description: r.description,
      qty: n(r.qty),
      supplier: r.supplier_name,
      quotedPricePhp: n(r.quoted_price_php),
      quotedPriceDate: r.quoted_price_date,
      currentPricePhp: nn(r.current_price_php),
      currentPriceDate: r.current_price_date,
      changedAt: r.changed_at,
      kind: r.kind,
      impactPhp: nn(r.impact_php),
      minOrderQty: r.min_order_qty,
      otherSupplier: r.other_supplier_name ?? null,
    };
    q.lines.push(line);
    if (line.kind === 'cheaper_elsewhere') {
      q.savingPhp += -(line.impactPhp ?? 0);
      q.cheaperItems += 1;
    } else q.impactPhp += line.impactPhp ?? 0;
    if (line.kind === 'out_of_stock' || line.kind === 'min_order' || line.kind === 'removed') q.unavailable += 1;
  }
  const out = [...by.values()];
  for (const q of out) {
    q.impactPhp = Math.round(q.impactPhp * 100) / 100;
    q.savingPhp = Math.round(q.savingPhp * 100) / 100;
  }
  // Problems first: lines that cannot be bought, then the largest increase.
  return out.sort((a, b) => b.unavailable - a.unavailable || b.impactPhp - a.impactPhp || b.savingPhp - a.savingPhp);
}

/** "₱6,000 → ₱6,300 (+₱300 each, +₱4,800 on 16)" and the like. */
export function lineText(l: PriceAlertLine): string {
  const who = l.supplier ? ` at ${l.supplier}` : '';
  switch (l.kind) {
    case 'up':
    case 'down': {
      const each = (l.currentPricePhp ?? 0) - l.quotedPricePhp;
      const sign = each > 0 ? '+' : '−';
      const total = l.impactPhp ?? each * l.qty;
      const qty = l.qty === 1 ? '' : `, ${sign}${peso(Math.abs(total))} on ${fmtQty(l.qty)}`;
      return `${peso(l.quotedPricePhp)} → ${peso(l.currentPricePhp ?? 0)}${who} (${sign}${peso(Math.abs(each))} each${qty})`;
    }
    case 'out_of_stock':
      return `Out of stock${who} (quoted at ${peso(l.quotedPricePhp)})`;
    case 'min_order':
      return `Now sold only from ${l.minOrderQty ?? 'a minimum'} pieces${who}; the quote needs ${fmtQty(l.qty)} (quoted at ${peso(l.quotedPricePhp)})`;
    case 'cheaper_elsewhere': {
      const each = (l.impactPhp ?? 0) / (l.qty || 1);
      const qty = l.qty === 1 ? '' : `, ${peso(Math.abs(l.impactPhp ?? 0))} on ${fmtQty(l.qty)}`;
      return `${peso(l.currentPricePhp ?? 0)} at ${l.otherSupplier ?? 'another supplier'}, quoted from ${l.supplier ?? 'your supplier'} at ${peso(l.quotedPricePhp)} (save ${peso(Math.abs(each))} each${qty})`;
    }
    case 'removed':
      return `No longer listed${who} (quoted at ${peso(l.quotedPricePhp)})`;
  }
}

/** Manila calendar date of a timestamp (UTC+8, no DST). */
export const manilaDate = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 10);

const fmtQty = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));

/** One line for the whole quote: what it does to the installer's cost. */
export function quoteSummary(q: QuotePriceAlert): string {
  const parts: string[] = [];
  if (q.impactPhp > 0) parts.push(`your cost is up ${peso(q.impactPhp)}${pct(q)}`);
  else if (q.impactPhp < 0) parts.push(`your cost is down ${peso(-q.impactPhp)}${pct(q)}`);
  if (q.unavailable) parts.push(`${q.unavailable} item${q.unavailable === 1 ? '' : 's'} can't be bought from the quoted supplier`);
  if (q.cheaperItems)
    parts.push(`buying ${q.cheaperItems === 1 ? '1 item' : `${q.cheaperItems} items`} from another supplier would save ${peso(q.savingPhp)}`);
  if (!parts.length) parts.push('prices changed but the total cost is the same');
  const s = parts.join('; ');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}
const pct = (q: QuotePriceAlert) => (q.totalPhp > 0 ? ` (${((Math.abs(q.impactPhp) / q.totalPhp) * 100).toFixed(1)}% of the ${peso(q.totalPhp)} quote)` : '');

export const ADVICE =
  'To quote the new prices, open the client, save the design again (it picks up today’s prices and suppliers), then make a new quote. Or keep the quote and absorb the change. When another supplier is cheaper, you can also keep the quote and buy from them.';

export const NOT_SET_UP = 'Supplier price alerts are not set up yet: run migration 38 (price alerts) in the Supabase SQL Editor.';

/** Alerts for the company, or for one client. */
export async function loadPriceAlerts(db: SupabaseClient, clientId?: string): Promise<QuotePriceAlert[]> {
  const { data, error } = await db.rpc('price_alerts', clientId ? { p_client: clientId } : {});
  if (error) throw new Error(/price_alerts/.test(error.message) && /does not exist|schema cache|Could not find/.test(error.message) ? NOT_SET_UP : error.message);
  return groupAlerts((data ?? []) as Row[]);
}

/** Hides the quote's current alerts; a later price change shows again. */
export async function markPriceAlertsSeen(db: SupabaseClient, quoteId: string): Promise<void> {
  const { error } = await db.rpc('mark_price_alerts_seen', { p_quote: quoteId });
  if (error) throw new Error(error.message);
}
