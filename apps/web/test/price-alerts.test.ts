import { describe, expect, it } from 'vitest';
import { groupAlerts, lineText, manilaDate, quoteSummary } from '../src/cloud/price-alerts';

const base = {
  quote_no: 'Q-261202-AB12',
  client_id: 'c1',
  client_name: 'Arlyn',
  quote_status: 'sent',
  option_label: 'Better',
  issued_on: '2026-11-29',
  valid_until: '2026-12-29',
  quote_total_php: '480000.00',
  quoted_price_date: '2026-11-30',
  current_price_date: '2026-12-02',
  changed_at: '2026-12-01T17:30:00+00:00',
  supplier_name: 'One Solar',
  min_order_qty: null,
};

const rows = [
  { ...base, quote_id: 'q1', description: 'JA Solar 630 W', qty: '16.00', quoted_price_php: '6000.00', current_price_php: '6300.00', kind: 'up' as const, impact_php: '4800.00' },
  { ...base, quote_id: 'q1', description: 'Deye 12K', qty: '1.00', quoted_price_php: '80000.00', current_price_php: '76000.00', kind: 'down' as const, impact_php: '-4000.00' },
  { ...base, quote_id: 'q2', client_name: 'Billy', description: 'Dyness PowerBrick', qty: 1, quoted_price_php: 120000, current_price_php: null, kind: 'out_of_stock' as const, impact_php: null },
  { ...base, quote_id: 'q3', client_name: 'Cora', description: 'Rail 2.4 m', qty: 10, quoted_price_php: 540, current_price_php: null, kind: 'min_order' as const, impact_php: null, min_order_qty: 100 },
];

describe('supplier price alerts', () => {
  it('groups lines by quote and adds up the cost change', () => {
    const g = groupAlerts(rows);
    expect(g.map((q) => q.quoteId)).toEqual(['q2', 'q3', 'q1']); // cannot-buy first
    const q1 = g.find((q) => q.quoteId === 'q1')!;
    expect(q1.lines).toHaveLength(2);
    expect(q1.impactPhp).toBe(800);
    expect(q1.unavailable).toBe(0);
    expect(q1.totalPhp).toBe(480000);
  });

  it('says what changed on each line', () => {
    const [, , q1] = groupAlerts(rows);
    expect(lineText(q1.lines[0])).toBe('₱6,000 → ₱6,300 at One Solar (+₱300 each, +₱4,800 on 16)');
    expect(lineText(q1.lines[1])).toBe('₱80,000 → ₱76,000 at One Solar (−₱4,000 each)');
    const [q2, q3] = groupAlerts(rows);
    expect(lineText(q2.lines[0])).toBe('Out of stock at One Solar (quoted at ₱120,000)');
    expect(lineText(q3.lines[0])).toBe('Now sold only from 100 pieces at One Solar; the quote needs 10 (quoted at ₱540)');
    expect(lineText({ ...q2.lines[0], kind: 'removed', supplier: null })).toBe('No longer listed (quoted at ₱120,000)');
  });

  it('sums up the quote in one line', () => {
    const [q2, , q1] = groupAlerts(rows);
    expect(quoteSummary(q1)).toBe('Your cost is up ₱800 (0.2% of the ₱480,000 quote).');
    expect(quoteSummary(q2)).toBe("1 item can't be bought from the quoted supplier.");
    expect(quoteSummary({ ...q1, impactPhp: -500 })).toBe('Your cost is down ₱500 (0.1% of the ₱480,000 quote).');
    expect(quoteSummary({ ...q1, impactPhp: 0 })).toBe('Prices changed but the total cost is the same.');
  });

  it('dates changes in Manila', () => {
    expect(manilaDate('2026-12-01T17:30:00+00:00')).toBe('2026-12-02');
  });

  it('keeps cheaper-supplier savings apart from the quoted supplier\'s changes', () => {
    const g = groupAlerts([
      ...rows.slice(0, 2),
      { ...base, quote_id: 'q1', description: 'JA Solar 630 W', qty: 16, quoted_price_php: 6000, current_price_php: 5700, kind: 'cheaper_elsewhere' as const, impact_php: -9600, other_supplier_name: 'IAN Solar' },
    ]);
    const q1 = g[0];
    expect(q1.impactPhp).toBe(800);
    expect(q1.savingPhp).toBe(9600);
    expect(q1.cheaperItems).toBe(1);
    expect(lineText(q1.lines[2])).toBe('₱5,700 at IAN Solar, quoted from One Solar at ₱6,000 (save ₱600 each, ₱9,600 on 16)');
    expect(quoteSummary(q1)).toBe('Your cost is up ₱800 (0.2% of the ₱480,000 quote); buying 1 item from another supplier would save ₱9,600.');
    expect(quoteSummary({ ...q1, impactPhp: 0 })).toBe('Buying 1 item from another supplier would save ₱9,600.');
  });
});
