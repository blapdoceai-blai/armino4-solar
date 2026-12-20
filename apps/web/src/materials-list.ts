import { INSTALL_TOOLS, type BomLine, type BomSection } from '@armino4/solar-engine';
import { printHtml } from './print';

/**
 * Materials list for the contractor's purchasing staff (Billy 2026-12-01): every item, quantity
 * and where to buy it, with NO prices or totals. A white A4 page with a title and page numbers,
 * printed or saved as PDF from the browser's print dialog.
 */
export const SECTION_NAMES: { id: BomSection; name: string }[] = [
  { id: 'panels', name: 'Panels' },
  { id: 'inverter', name: 'Inverter' },
  { id: 'battery', name: 'Battery' },
  { id: 'mounting', name: 'Mounting' },
  { id: 'dc', name: 'DC cabling' },
  { id: 'protection', name: 'Protection' },
  { id: 'ac', name: 'AC side' },
  { id: 'earthing', name: 'Earthing' },
  { id: 'other', name: 'Other' },
];

/** Takes any price out of an item name, e.g. "rail 2.4 m (₱480 + 12% VAT)" -> "rail 2.4 m". */
export function withoutPrice(text: string): string {
  return text
    .replace(/\s*\([^()]*(₱|PHP|Php)[^()]*\)/g, '')
    .replace(/\s*(₱|PHP\s?|Php\s?)\s?[\d,]+(\.\d+)?(\s*\+\s*\d+%\s*VAT)?/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const HEAD_CSS = `.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 6mm; }
.head img { max-height: 16mm; max-width: 50mm; object-fit: contain; }`;
const headHtml = (title: string, logoUrl?: string) =>
  `<div class="head"><h1>${esc(title)}</h1>${logoUrl ? `<img src="${esc(logoUrl)}" alt="">` : ''}</div>`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const qtyText = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));

export interface MaterialsListInput {
  lines: BomLine[];
  clientName: string;
  option: string;
  companyName?: string;
  /** Company logo (company setup); printed top right when set. */
  logoUrl?: string;
  /** yyyy-mm-dd */
  date: string;
}

export function materialsListHtml({ lines, clientName, option, companyName, logoUrl, date }: MaterialsListInput): string {
  const kept = lines.filter((l) => l.qty > 0);
  let n = 0;
  const sections = SECTION_NAMES.map((sec) => {
    const rows = kept.filter((l) => l.section === sec.id);
    if (!rows.length) return '';
    return `<tbody><tr class="sec"><th colspan="6">${esc(sec.name)}</th></tr>${rows
      .map(
        (l) =>
          `<tr><td class="n">${++n}</td><td>${esc(withoutPrice(l.description))}</td><td class="q">${qtyText(l.qty)}</td><td>${esc(
            l.supplier ?? 'Buy elsewhere',
          )}</td><td class="box"></td><td></td></tr>`,
      )
      .join('')}</tbody>`;
  }).join('');
  const title = `Materials list · ${clientName || 'Untitled project'} · ${option}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page { size: A4 portrait; margin: 14mm 12mm 16mm;
  @bottom-left { content: "${esc(title).replace(/"/g, '')}"; font: 8pt Arial, sans-serif; color: #555; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, sans-serif; color: #555; } }
html, body { background: #fff; color: #000; margin: 0; font: 9.5pt Arial, Helvetica, sans-serif; }
h1 { font-size: 15pt; margin: 0 0 2mm; }
${HEAD_CSS}
.meta { display: grid; grid-template-columns: repeat(4, auto); gap: 1mm 6mm; justify-content: start; margin-bottom: 4mm; }
.meta span { color: #555; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th, td { border: 0.3mm solid #999; padding: 1.4mm 2mm; text-align: left; vertical-align: top; }
thead th { background: #eee; }
tr { break-inside: avoid; }
tr.sec th { background: #f6f6f6; font-size: 10pt; border-top: 0.5mm solid #000; }
td.n { width: 6mm; text-align: right; color: #555; }
td.q { width: 12mm; text-align: right; font-weight: bold; }
td.box { width: 14mm; }
.sign { margin-top: 8mm; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8mm; }
.sign div { border-top: 0.3mm solid #000; padding-top: 1mm; color: #555; }
.foot { margin-top: 4mm; color: #555; font-size: 8pt; }
</style></head><body>
${headHtml('Materials list', logoUrl)}
<div class="meta">
<span>Client</span><strong>${esc(clientName || 'Untitled project')}</strong>
<span>Option</span><strong>${esc(option)}</strong>
${companyName ? `<span>Contractor</span><strong>${esc(companyName)}</strong>` : ''}
<span>Date</span><strong>${esc(date)}</strong>
<span>Items</span><strong>${kept.length}</strong>
</div>
<table><thead><tr><th>#</th><th>Item</th><th>Qty</th><th>Supplier</th><th>Bought ✓</th><th>Remarks</th></tr></thead>${sections}</table>
${toolsHtml()}
<div class="sign"><div>Prepared by</div><div>Purchased by</div><div>Received by / date</div></div>
<p class="foot">For purchasing only. Prices are not shown; check them with the supplier or the office.</p>
</body></html>`;
}

/** Tools and test instruments for the job (buy or borrow): a checklist, not materials, never priced. */
export function toolsHtml(): string {
  return `<h2 style="font-size:11pt;margin:6mm 0 2mm">Tools and test instruments (buy or borrow; not in the price)</h2>
<table><thead><tr><th>#</th><th>Tool</th><th>Specification</th><th>Notes</th><th>Ready ✓</th></tr></thead><tbody>${INSTALL_TOOLS.map(
    (t, k) => `<tr class="tool"><td class="n">${k + 1}</td><td>${esc(t.item)}</td><td>${esc(t.spec)}</td><td>${esc(t.note ?? '')}</td><td class="box"></td></tr>`,
  ).join('')}</tbody></table>`;
}

/** Opens the browser's print dialog for the list (Save as PDF or print). */
export function printMaterialsList(input: MaterialsListInput): void {
  printHtml(materialsListHtml(input));
}

const php2 = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (x: number) => `₱${php2.format(x)}`;

/**
 * Materials list WITH prices (Billy 2026-12-02): the internal purchasing copy. Same layout as the
 * no-prices list plus unit price, line total, supplier and price date per line, section subtotals,
 * a total per supplier, the priced grand total, and the "buy elsewhere (not priced)" items.
 * Item names keep any price written in them. Not for the client.
 */
export function pricedMaterialsListHtml({ lines, clientName, option, companyName, logoUrl, date }: MaterialsListInput): string {
  const kept = lines.filter((l) => l.qty > 0);
  const priced = kept.filter((l) => l.unitPricePhp != null);
  const unpriced = kept.filter((l) => l.unitPricePhp == null);
  const amt = (l: BomLine) => (l.unitPricePhp ?? 0) * l.qty;
  const total = priced.reduce((t, l) => t + amt(l), 0);
  const bySupplier = new Map<string, { total: number; items: number }>();
  for (const l of priced) {
    const k = l.supplier ?? 'Supplier not named';
    const e = bySupplier.get(k) ?? { total: 0, items: 0 };
    e.total += amt(l);
    e.items += 1;
    bySupplier.set(k, e);
  }
  let n = 0;
  const sections = SECTION_NAMES.map((sec) => {
    const rows = kept.filter((l) => l.section === sec.id);
    if (!rows.length) return '';
    const sub = rows.reduce((t, l) => t + amt(l), 0);
    const open = rows.filter((l) => l.unitPricePhp == null).length;
    return `<tbody><tr class="sec"><th colspan="8">${esc(sec.name)}</th></tr>${rows
      .map((l) => {
        const p = l.unitPricePhp;
        return `<tr${p == null ? ' class="np"' : ''}><td class="n">${++n}</td><td>${esc(l.description)}${
          l.note ? `<div class="note">${esc(l.note)}</div>` : ''
        }</td><td class="q">${qtyText(l.qty)}</td><td class="m">${p == null ? '—' : money(p)}</td><td class="m">${
          p == null ? 'not priced' : money(amt(l))
        }</td><td>${esc(p == null ? 'Buy elsewhere' : (l.supplier ?? 'Supplier not named'))}${
          p != null && l.priceDate ? `<div class="d">${esc(l.priceDate)}</div>` : ''
        }${l.source === 'manual' ? '<div class="d">edited</div>' : ''}</td><td class="box"></td><td></td></tr>`;
      })
      .join('')}<tr class="sub"><td colspan="4">${esc(sec.name)} subtotal${
      open ? ` <span class="d">(${open} item${open > 1 ? 's' : ''} not priced)</span>` : ''
    }</td><td class="m">${money(sub)}</td><td colspan="3"></td></tr></tbody>`;
  }).join('');
  const supplierRows = [...bySupplier.entries()]
    .sort((a, b) => b[1].total - a[1].total)
    .map(([k, e]) => `<tr><td>${esc(k)}</td><td class="q">${e.items}</td><td class="m">${money(e.total)}</td></tr>`)
    .join('');
  const unpricedRows = unpriced
    .map((l) => `<tr><td>${esc(l.description)}</td><td class="q">${qtyText(l.qty)}</td><td>${esc(SECTION_NAMES.find((s) => s.id === l.section)?.name ?? '')}</td></tr>`)
    .join('');
  const title = `Materials list with prices · ${clientName || 'Untitled project'} · ${option}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page { size: A4 portrait; margin: 14mm 12mm 16mm;
  @bottom-left { content: "${esc(title).replace(/"/g, '')} · INTERNAL"; font: 8pt Arial, sans-serif; color: #555; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, sans-serif; color: #555; } }
html, body { background: #fff; color: #000; margin: 0; font: 9pt Arial, Helvetica, sans-serif; }
h1 { font-size: 15pt; margin: 0 0 2mm; }
h2 { font-size: 11pt; margin: 6mm 0 2mm; break-after: avoid; }
${HEAD_CSS}
.meta { display: grid; grid-template-columns: repeat(4, auto); gap: 1mm 6mm; justify-content: start; margin-bottom: 3mm; }
.meta span { color: #555; }
.internal { border: 0.4mm solid #000; padding: 1.5mm 2.5mm; margin-bottom: 3mm; font-weight: bold; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th, td { border: 0.3mm solid #999; padding: 1.3mm 1.8mm; text-align: left; vertical-align: top; }
thead th { background: #eee; }
tr { break-inside: avoid; }
tr.sec th { background: #f6f6f6; font-size: 10pt; border-top: 0.5mm solid #000; }
tr.sub td { font-weight: bold; background: #fafafa; }
tr.np td { color: #444; font-style: italic; }
td.n { width: 6mm; text-align: right; color: #555; }
td.q { width: 10mm; text-align: right; font-weight: bold; }
td.m, th.m { text-align: right; white-space: nowrap; }
td.box { width: 12mm; }
.d, .note { color: #555; font-size: 7.5pt; font-style: normal; font-weight: normal; }
.summary { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; break-inside: avoid; }
.grand td { font-size: 11pt; font-weight: bold; border-top: 0.6mm solid #000; }
.sign { margin-top: 8mm; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8mm; break-inside: avoid; }
.sign div { border-top: 0.3mm solid #000; padding-top: 1mm; color: #555; }
.foot { margin-top: 4mm; color: #555; font-size: 8pt; }
</style></head><body>
${headHtml('Materials list with prices', logoUrl)}
<div class="meta">
<span>Client</span><strong>${esc(clientName || 'Untitled project')}</strong>
<span>Option</span><strong>${esc(option)}</strong>
${companyName ? `<span>Contractor</span><strong>${esc(companyName)}</strong>` : ''}
<span>Date</span><strong>${esc(date)}</strong>
<span>Items</span><strong>${kept.length} (${priced.length} priced, ${unpriced.length} not priced)</strong>
<span>Priced total</span><strong>${money(total)}</strong>
</div>
<div class="internal">INTERNAL PURCHASING COPY. Supplier cost prices, not the client's price. Do not give to the client.</div>
<table><thead><tr><th>#</th><th>Item</th><th>Qty</th><th class="m">Unit price</th><th class="m">Line total</th><th>Supplier · price date</th><th>Bought ✓</th><th>Remarks</th></tr></thead>${sections}</table>
<h2>Totals</h2>
<div class="summary">
<table><thead><tr><th>Supplier</th><th>Items</th><th class="m">Total</th></tr></thead><tbody>${supplierRows}<tr class="grand"><td>Priced grand total</td><td class="q">${priced.length}</td><td class="m">${money(total)}</td></tr></tbody></table>
<table><thead><tr><th>Buy elsewhere (not priced)</th><th>Qty</th><th>Section</th></tr></thead><tbody>${
    unpricedRows || '<tr><td colspan="3">None. Every item has a price.</td></tr>'
  }</tbody></table>
</div>
${toolsHtml()}
<div class="sign"><div>Prepared by</div><div>Checked / approved by</div><div>Purchased by / date</div></div>
<p class="foot">Prices are supplier prices with the date of each price list; check them with the supplier before buying. The grand total leaves out the ${
    unpriced.length
  } item${unpriced.length === 1 ? '' : 's'} not priced.</p>
</body></html>`;
}

/** Opens the browser's print dialog for the priced list (Save as PDF or print). */
export function printPricedMaterialsList(input: MaterialsListInput): void {
  printHtml(pricedMaterialsListHtml(input));
}
