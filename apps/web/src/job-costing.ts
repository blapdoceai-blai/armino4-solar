/**
 * Job costing (migration 42): what a job actually cost against what was quoted, and the real margin.
 *
 * Quoted cost = equipment at supplier cost + labour + permits from the quote's price snapshot. The
 * markup and the contingency are the quoted margin: contingency is money set aside for surprises, so
 * when nothing goes wrong it stays as profit.
 * Contract = the signed (or quoted) price + extras billed to the client − discounts given.
 * Margin = contract − actual cost, and as a share of the contract.
 */

export type CostCategory = 'materials' | 'labour' | 'permits' | 'transport' | 'rental' | 'subcontract' | 'other';
export type ChargeCategory = 'extra' | 'discount';
export type EntryKind = 'cost' | 'charge';
export type Basis = 'signed' | 'approved' | 'sent' | 'latest' | 'chosen';

export const COST_CATEGORIES: { id: CostCategory; name: string }[] = [
  { id: 'materials', name: 'Materials' },
  { id: 'labour', name: 'Labour' },
  { id: 'permits', name: 'Permits and fees' },
  { id: 'transport', name: 'Transport and delivery' },
  { id: 'rental', name: 'Equipment rental' },
  { id: 'subcontract', name: 'Subcontractor' },
  { id: 'other', name: 'Other' },
];
export const CHARGE_CATEGORIES: { id: ChargeCategory; name: string }[] = [
  { id: 'extra', name: 'Extra work billed to the client' },
  { id: 'discount', name: 'Discount given' },
];
export const categoryName = (c: string) => [...COST_CATEGORIES, ...CHARGE_CATEGORIES].find((x) => x.id === c)?.name ?? c;

export const BASIS_TEXT: Record<Basis, string> = {
  signed: 'signed online',
  approved: 'marked Approved',
  sent: 'latest quote sent',
  latest: 'latest quote (not yet sent)',
  chosen: 'chosen by hand',
};

export interface QuotedLine {
  description: string;
  section: string;
  qty: number;
  unitPricePhp: number | null;
  supplier: string | null;
}

export interface QuotedCosts {
  equipmentPhp: number;
  markupPhp: number;
  laborPhp: number;
  permitsPhp: number;
  contingencyPhp: number;
}

export interface Baseline {
  quoteId: string | null;
  quoteNo: string | null;
  option: string | null;
  basis: Basis;
  pricePhp: number;
  /** Null when no quote holds the cost breakdown of the signed option. */
  quoted: QuotedCosts | null;
  lines: QuotedLine[];
  baselineSetAt: string;
  closedOn: string | null;
  notes: string | null;
}

export interface CostEntry {
  id: string;
  kind: EntryKind;
  category: CostCategory | ChargeCategory;
  description: string;
  quoteLine: number | null;
  qty: number | null;
  amountPhp: number;
  spentOn: string;
  paidTo: string | null;
  note: string | null;
}

export interface CategoryRow {
  id: 'materials' | 'labour' | 'permits' | 'other';
  name: string;
  quotedPhp: number | null;
  actualPhp: number;
  /** Actual − quoted: above zero is over budget. Null without a quoted figure. */
  overPhp: number | null;
}

export interface LineRow extends QuotedLine {
  index: number;
  quotedPhp: number | null;
  actualPhp: number | null;
  entries: number;
  overPhp: number | null;
}

export interface JobSummary {
  pricePhp: number;
  extrasPhp: number;
  discountsPhp: number;
  contractPhp: number;
  quotedCostPhp: number | null;
  quotedMarginPhp: number | null;
  quotedMarginPct: number | null;
  actualCostPhp: number;
  actualMarginPhp: number;
  actualMarginPct: number | null;
  /** Actual cost − quoted cost (above zero: over budget). */
  overPhp: number | null;
  contingencyPhp: number | null;
  categories: CategoryRow[];
  lines: LineRow[];
  /** Materials bought that are not tied to a quoted line (extra parts, or a line of an older quote). */
  otherMaterialsPhp: number;
  costEntries: number;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const share = (a: number, b: number) => (b > 0 ? a / b : null);

export function jobSummary(b: Baseline, entries: CostEntry[]): JobSummary {
  const costs = entries.filter((e) => e.kind === 'cost');
  const sumCost = (f: (e: CostEntry) => boolean) => r2(costs.filter(f).reduce((a, e) => a + e.amountPhp, 0));
  const extrasPhp = r2(entries.filter((e) => e.kind === 'charge' && e.category === 'extra').reduce((a, e) => a + e.amountPhp, 0));
  const discountsPhp = r2(entries.filter((e) => e.kind === 'charge' && e.category === 'discount').reduce((a, e) => a + e.amountPhp, 0));
  const contractPhp = r2(b.pricePhp + extrasPhp - discountsPhp);
  const q = b.quoted;
  const quotedCostPhp = q ? r2(q.equipmentPhp + q.laborPhp + q.permitsPhp) : null;
  const actualCostPhp = sumCost(() => true);
  const quotedMarginPhp = quotedCostPhp == null ? null : r2(b.pricePhp - quotedCostPhp);
  const actualMarginPhp = r2(contractPhp - actualCostPhp);

  const row = (id: CategoryRow['id'], name: string, quotedPhp: number | null, actualPhp: number): CategoryRow => ({
    id,
    name,
    quotedPhp,
    actualPhp,
    overPhp: quotedPhp == null ? null : r2(actualPhp - quotedPhp),
  });
  const categories: CategoryRow[] = [
    row('materials', 'Materials and equipment', q ? q.equipmentPhp : null, sumCost((e) => e.category === 'materials')),
    row('labour', 'Labour', q ? q.laborPhp : null, sumCost((e) => e.category === 'labour')),
    row('permits', 'Permits and fees', q ? q.permitsPhp : null, sumCost((e) => e.category === 'permits')),
    row('other', 'Transport, rental, subcontract, other', q ? 0 : null, sumCost((e) => !['materials', 'labour', 'permits'].includes(e.category))),
  ];

  const lines: LineRow[] = b.lines.map((l, index) => {
    const mine = costs.filter((e) => e.category === 'materials' && e.quoteLine === index);
    const quotedPhp = l.unitPricePhp == null ? null : r2(l.unitPricePhp * l.qty);
    const actualPhp = mine.length ? r2(mine.reduce((a, e) => a + e.amountPhp, 0)) : null;
    return { ...l, index, quotedPhp, actualPhp, entries: mine.length, overPhp: quotedPhp != null && actualPhp != null ? r2(actualPhp - quotedPhp) : null };
  });
  const otherMaterialsPhp = sumCost((e) => e.category === 'materials' && (e.quoteLine == null || e.quoteLine >= b.lines.length));

  return {
    pricePhp: b.pricePhp,
    extrasPhp,
    discountsPhp,
    contractPhp,
    quotedCostPhp,
    quotedMarginPhp,
    quotedMarginPct: quotedMarginPhp == null ? null : share(quotedMarginPhp, b.pricePhp),
    actualCostPhp,
    actualMarginPhp,
    actualMarginPct: share(actualMarginPhp, contractPhp),
    overPhp: quotedCostPhp == null ? null : r2(actualCostPhp - quotedCostPhp),
    contingencyPhp: q ? q.contingencyPhp : null,
    categories,
    lines,
    otherMaterialsPhp,
    costEntries: costs.length,
  };
}

/** Quoted lines with a price and no purchase recorded yet: "Record the rest as quoted" adds these. */
export function unrecordedLines(s: JobSummary): LineRow[] {
  return s.lines.filter((l) => l.quotedPhp != null && l.entries === 0);
}

/** One line for the job's state, e.g. "₱24,000 over the quoted cost so far, margin 18% (quoted 21%)". */
export function marginText(s: JobSummary, closed: boolean): string {
  const pc = (x: number | null) => (x == null ? '–' : `${Math.round(x * 1000) / 10}%`);
  const peso = (x: number) => '₱' + Math.round(Math.abs(x)).toLocaleString('en-PH');
  const when = closed ? '' : ' so far';
  if (s.costEntries === 0) return 'No costs recorded yet.';
  const vs =
    s.overPhp == null
      ? 'No quoted costs to compare with'
      : s.overPhp > 0
        ? `${peso(s.overPhp)} over the quoted cost${when}`
        : s.overPhp < 0
          ? `${peso(s.overPhp)} under the quoted cost${when}`
          : `On the quoted cost${when}`;
  return `${vs}; margin ${pc(s.actualMarginPct)}${s.quotedMarginPct != null ? ` (quoted ${pc(s.quotedMarginPct)})` : ''}.`;
}

/** A row of the Sales tab's job margins table (from job_costing_dashboard). */
export interface MarginRow {
  clientId: string;
  name: string;
  option: string | null;
  quoteNo: string | null;
  pricePhp: number;
  extrasPhp: number;
  discountsPhp: number;
  quotedCostPhp: number;
  hasQuotedCosts: boolean;
  actualCostPhp: number;
  costEntries: number;
  closedOn: string | null;
}

export function marginRow(r: MarginRow) {
  const contractPhp = r2(r.pricePhp + r.extrasPhp - r.discountsPhp);
  const quotedMarginPhp = r.hasQuotedCosts ? r2(r.pricePhp - r.quotedCostPhp) : null;
  const actualMarginPhp = r2(contractPhp - r.actualCostPhp);
  return {
    contractPhp,
    quotedMarginPhp,
    quotedMarginPct: quotedMarginPhp == null ? null : share(quotedMarginPhp, r.pricePhp),
    actualMarginPhp,
    actualMarginPct: share(actualMarginPhp, contractPhp),
    overPhp: r.hasQuotedCosts ? r2(r.actualCostPhp - r.quotedCostPhp) : null,
  };
}

/** Totals over closed jobs (final numbers): contract, cost, margin and the quoted margin of the same jobs. */
export function closedTotals(rows: MarginRow[]) {
  const closed = rows.filter((r) => r.closedOn);
  const contract = r2(closed.reduce((a, r) => a + marginRow(r).contractPhp, 0));
  const cost = r2(closed.reduce((a, r) => a + r.actualCostPhp, 0));
  const withQuote = closed.filter((r) => r.hasQuotedCosts);
  const qPrice = withQuote.reduce((a, r) => a + r.pricePhp, 0);
  const qMargin = withQuote.reduce((a, r) => a + (r.pricePhp - r.quotedCostPhp), 0);
  return {
    jobs: closed.length,
    contractPhp: contract,
    costPhp: cost,
    marginPhp: r2(contract - cost),
    marginPct: share(contract - cost, contract),
    quotedMarginPct: share(qMargin, qPrice),
    overBudget: closed.filter((r) => r.hasQuotedCosts && r.actualCostPhp > r.quotedCostPhp).length,
  };
}
