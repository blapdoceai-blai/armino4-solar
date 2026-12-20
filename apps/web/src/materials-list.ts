import { INSTALL_TOOLS, type BomLine, type BomSection, type DesignOption } from '@armino4/solar-engine';
import { printSections, sectionIntro, systemLine, systemShort, wireSummary, type PrintRow } from './bom-print';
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
  /** The option's design: system size line, section intros and the wire size summary. */
  design?: DesignOption;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (date: string) => {
  const m = /^(\d{4})-(\d{2})/.exec(date);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : date;
};

/** Shared print style of both lists (Billy's BOM printout, 2026-12-20). */
const LIST_CSS = `html, body { background: #fff; color: #000; margin: 0; font: 9pt Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1 { font-size: 16pt; margin: 0 0 1mm; color: #24344d; }
h2 { font-size: 12pt; margin: 6mm 0 1mm; color: #24344d; break-after: avoid; }
.sub { font-size: 10.5pt; margin: 0 0 2mm; }
.intro { margin: 0 0 2mm; color: #222; break-after: avoid; }
.before { margin: 0 0 3mm; }
${HEAD_CSS}
.meta { display: grid; grid-template-columns: repeat(4, auto); gap: 1mm 6mm; justify-content: start; margin-bottom: 3mm; }
.meta span { color: #555; }
table { width: 100%; border-collapse: collapse; margin-bottom: 1mm; }
table.fx { table-layout: fixed; }
table.fx td { overflow-wrap: anywhere; }
thead { display: table-header-group; }
th, td { border: 0.3mm solid #c9c9c9; padding: 1.3mm 1.8mm; text-align: left; vertical-align: top; }
thead th { color: #fff; font-weight: bold; }
tbody tr:nth-child(even) td { background: #f6f6f6; }
tr { break-inside: avoid; }
td.n { width: 6mm; text-align: right; color: #555; }
td.q { width: 10mm; text-align: right; font-weight: bold; }
td.u { width: 14mm; }
td.m, th.m { text-align: right; white-space: nowrap; }
td.box { width: 12mm; }
td.it { font-weight: bold; }
.d, .note { color: #555; font-size: 7.5pt; font-style: normal; font-weight: normal; }
.pee { border: 0.4mm solid #000; padding: 1.5mm 2.5mm; margin: 3mm 0; font-weight: bold; }
.sign { margin-top: 8mm; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8mm; break-inside: avoid; }
.sign div { border-top: 0.3mm solid #000; padding-top: 1mm; color: #555; }
.foot { margin-top: 4mm; color: #555; font-size: 8pt; }`;

const pageRule = (orientation: 'portrait' | 'landscape', footer: string) => `@page { size: A4 ${orientation}; margin: 14mm 12mm 16mm;
  @bottom-left { content: "${esc(footer).replace(/"/g, '')}"; font: 8pt Arial, sans-serif; color: #555; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, sans-serif; color: #555; } }`;

const titleOf = (d?: DesignOption) => (d && d.batteryCount === 0 ? 'Grid-tie solar system' : 'Hybrid solar system');

function topHtml(i: MaterialsListInput, heading: string, kept: number): string {
  return `${headHtml(`${titleOf(i.design)} — ${heading}`, i.logoUrl)}
${i.design ? `<p class="sub">${esc(systemLine(i.design))}</p>` : ''}
<div class="meta">
<span>Client</span><strong>${esc(i.clientName || 'Untitled project')}</strong>
<span>Option</span><strong>${esc(i.option)}</strong>
${i.companyName ? `<span>Contractor</span><strong>${esc(i.companyName)}</strong>` : ''}
<span>Date</span><strong>${esc(i.date)}</strong>
<span>Items</span><strong>${kept}</strong>
</div>
<p class="before"><strong>Before you buy:</strong> confirm the actual panel datasheet (Voc, Isc, max series fuse), the inverter datasheet (MPPT range, max battery current, approved batteries) and your roof type. Cable lengths are estimates for a typical house layout: measure your actual routes and add 10%. Wire sizes follow PH-market THHN sizes (mm²).</p>`;
}

const footerOf = (i: MaterialsListInput, heading: string) =>
  `${titleOf(i.design)} — ${heading}${i.design ? ` · ${systemShort(i.design)}` : ''} · ${i.clientName || 'Untitled project'} · ${i.option} · ${monthYear(i.date)}`;

function wireHtml(d?: DesignOption): string {
  if (!d) return '';
  return `<h2>Wire size summary</h2>
<table><thead><tr style="background:#3e6b4f"><th>Circuit</th><th>Wire</th><th>Basis</th></tr></thead><tbody>${wireSummary(d)
    .map((w) => `<tr><td>${esc(w.circuit)}</td><td>${esc(w.wire)}</td><td>${esc(w.basis)}</td></tr>`)
    .join('')}</tbody></table>`;
}

/** Same column widths in every section table (mm; 0 = takes the rest). */
const cols = (mm: number[]) => `<colgroup>${mm.map((w) => (w ? `<col style="width:${w}mm">` : '<col>')).join('')}</colgroup>`;

const PEE_NOTE = 'Prepared for review — must be signed and sealed by a licensed PEE before permit submission.';

export function materialsListHtml(i: MaterialsListInput): string {
  const kept = i.lines.filter((l) => l.qty > 0);
  const secs = printSections(i.lines);
  const sections = secs
    .map(
      (s) => `<h2>${s.no}. ${esc(s.group.title)}</h2>
<p class="intro">${esc(sectionIntro(s.group.id, i.design))}</p>
<table class="fx">${cols([8, 36, 0, 12, 18, 50, 32, 14])}<thead><tr style="background:${s.group.colour}"><th>#</th><th>Item</th><th>Specification / size</th><th>Qty</th><th>Unit</th><th>Notes</th><th>Supplier</th><th>Bought ✓</th></tr></thead><tbody>${s.rows
        .map(
          (r: PrintRow, k: number) =>
            `<tr><td class="n">${k + 1}</td><td class="it">${esc(withoutPrice(r.item))}</td><td>${esc(withoutPrice(r.spec))}</td><td class="q">${qtyText(r.line.qty)}</td><td class="u">${esc(r.unit)}</td><td>${esc(r.note)}</td><td>${esc(
              r.line.supplier ?? 'Buy elsewhere',
            )}</td><td class="box"></td></tr>`,
        )
        .join('')}</tbody></table>`,
    )
    .join('');
  const heading = 'complete bill of materials';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(`Materials list · ${i.clientName || 'Untitled project'} · ${i.option}`)}</title><style>
${pageRule('landscape', footerOf(i, 'bill of materials'))}
${LIST_CSS}
</style></head><body>
${topHtml(i, heading, kept.length)}
${sections}
<h2>${secs.length + 1}. Tools and test instruments</h2>
<p class="intro">Buy or borrow these for the installation. Not in the price.</p>
${toolsHtml()}
${wireHtml(i.design)}
<p class="pee">${esc(PEE_NOTE)}</p>
<div class="sign"><div>Prepared by</div><div>Purchased by</div><div>Received by / date</div></div>
<p class="foot">For purchasing only. Prices are not shown; check them with the supplier or the office.</p>
</body></html>`;
}

/** Tools and test instruments for the job (buy or borrow): a checklist, not materials, never priced. */
export function toolsHtml(): string {
  return `<table><thead><tr style="background:#3e6b4f"><th>#</th><th>Tool</th><th>Specification</th><th>Notes</th><th>Ready ✓</th></tr></thead><tbody>${INSTALL_TOOLS.map(
    (t, k) => `<tr class="tool"><td class="n">${k + 1}</td><td class="it">${esc(t.item)}</td><td>${esc(t.spec)}</td><td>${esc(t.note ?? '')}</td><td class="box"></td></tr>`,
  ).join('')}</tbody></table>`;
}

/** Opens the browser's print dialog for the list (Save as PDF or print). */
export function printMaterialsList(input: MaterialsListInput): void {
  printHtml(materialsListHtml(input));
}

const php2 = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (x: number) => `₱${php2.format(x)}`;

/**
 * Materials list WITH prices (Billy 2026-12-02): the internal purchasing copy. Same sections as the
 * no-prices list plus unit price, line total, supplier and price date per line, section subtotals,
 * totals per purchasing-list section and per supplier, the priced grand total, and the
 * "buy elsewhere (not priced)" items. Item names keep any price written in them. Not for the client.
 */
export function pricedMaterialsListHtml(i: MaterialsListInput): string {
  const kept = i.lines.filter((l) => l.qty > 0);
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
  const bySection = new Map<BomSection, number>();
  for (const l of priced) bySection.set(l.section, (bySection.get(l.section) ?? 0) + amt(l));
  const secs = printSections(i.lines);
  const sections = secs
    .map((s) => {
      const sub = s.rows.reduce((t, r) => t + amt(r.line), 0);
      const open = s.rows.filter((r) => r.line.unitPricePhp == null).length;
      return `<h2>${s.no}. ${esc(s.group.title)}</h2>
<p class="intro">${esc(sectionIntro(s.group.id, i.design))}</p>
<table class="fx">${cols([8, 30, 0, 11, 15, 22, 24, 30, 34, 13])}<thead><tr style="background:${s.group.colour}"><th>#</th><th>Item</th><th>Specification / size</th><th>Qty</th><th>Unit</th><th class="m">Unit price</th><th class="m">Line total</th><th>Supplier · price date</th><th>Notes</th><th>✓</th></tr></thead><tbody>${s.rows
        .map((r: PrintRow, k: number) => {
          const l = r.line;
          const p = l.unitPricePhp;
          return `<tr${p == null ? ' class="np"' : ''}><td class="n">${k + 1}</td><td class="it">${esc(r.item)}</td><td>${esc(r.spec)}${
            l.note ? `<div class="note">${esc(l.note)}</div>` : ''
          }</td><td class="q">${qtyText(l.qty)}</td><td class="u">${esc(r.unit)}</td><td class="m">${p == null ? '—' : money(p)}</td><td class="m">${
            p == null ? 'not priced' : money(amt(l))
          }</td><td>${esc(p == null ? 'Buy elsewhere' : (l.supplier ?? 'Supplier not named'))}${
            p != null && l.priceDate ? `<div class="d">${esc(l.priceDate)}</div>` : ''
          }${l.source === 'manual' ? '<div class="d">edited</div>' : ''}</td><td>${esc(r.note)}</td><td class="box"></td></tr>`;
        })
        .join('')}<tr class="subt"><td colspan="6">${esc(s.group.title)} subtotal${
        open ? ` <span class="d">(${open} item${open > 1 ? 's' : ''} not priced)</span>` : ''
      }</td><td class="m">${money(sub)}</td><td colspan="3"></td></tr></tbody></table>`;
    })
    .join('');
  const supplierRows = [...bySupplier.entries()]
    .sort((a, b) => b[1].total - a[1].total)
    .map(([k, e]) => `<tr><td>${esc(k)}</td><td class="q">${e.items}</td><td class="m">${money(e.total)}</td></tr>`)
    .join('');
  const sectionRows = SECTION_NAMES.filter((s) => bySection.has(s.id))
    .map((s) => `<tr><td>${esc(s.name)}</td><td class="m">${money(bySection.get(s.id)!)}</td></tr>`)
    .join('');
  const unpricedRows = unpriced
    .map((l) => `<tr><td>${esc(l.description)}</td><td class="q">${qtyText(l.qty)}</td><td>${esc(SECTION_NAMES.find((s) => s.id === l.section)?.name ?? '')}</td></tr>`)
    .join('');
  const heading = 'bill of materials with prices';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(`Materials list with prices · ${i.clientName || 'Untitled project'} · ${i.option}`)}</title><style>
${pageRule('landscape', `${footerOf(i, 'bill of materials with prices')} · INTERNAL`)}
${LIST_CSS}
.internal { border: 0.4mm solid #000; padding: 1.5mm 2.5mm; margin-bottom: 3mm; font-weight: bold; }
tr.subt td { font-weight: bold; background: #ececec !important; }
tr.np td { color: #444; font-style: italic; }
.summary { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6mm; break-inside: avoid; }
.summary thead th { background: #24344d; }
.grand td { font-size: 11pt; font-weight: bold; border-top: 0.6mm solid #000; }
</style></head><body>
${topHtml(i, heading, kept.length)}
<div class="meta"><span>Priced</span><strong>${priced.length} items, ${money(total)}</strong><span>Not priced</span><strong>${unpriced.length} items</strong></div>
<div class="internal">INTERNAL PURCHASING COPY. Supplier cost prices, not the client's price. Do not give to the client.</div>
${sections}
<h2>Totals</h2>
<div class="summary">
<table><thead><tr><th>Supplier</th><th>Items</th><th class="m">Total</th></tr></thead><tbody>${supplierRows}<tr class="grand"><td>Priced grand total</td><td class="q">${priced.length}</td><td class="m">${money(total)}</td></tr></tbody></table>
<table><thead><tr><th>Purchasing list section</th><th class="m">Total</th></tr></thead><tbody>${sectionRows}</tbody></table>
<table><thead><tr><th>Buy elsewhere (not priced)</th><th>Qty</th><th>Section</th></tr></thead><tbody>${
    unpricedRows || '<tr><td colspan="3">None. Every item has a price.</td></tr>'
  }</tbody></table>
</div>
<h2>${secs.length + 1}. Tools and test instruments</h2>
<p class="intro">Buy or borrow these for the installation. Not in the price.</p>
${toolsHtml()}
${wireHtml(i.design)}
<p class="pee">${esc(PEE_NOTE)}</p>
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
