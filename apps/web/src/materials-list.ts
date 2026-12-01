import type { BomLine, BomSection } from '@armino4/solar-engine';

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

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const qtyText = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));

export interface MaterialsListInput {
  lines: BomLine[];
  clientName: string;
  option: string;
  companyName?: string;
  /** yyyy-mm-dd */
  date: string;
}

export function materialsListHtml({ lines, clientName, option, companyName, date }: MaterialsListInput): string {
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
<h1>Materials list</h1>
<div class="meta">
<span>Client</span><strong>${esc(clientName || 'Untitled project')}</strong>
<span>Option</span><strong>${esc(option)}</strong>
${companyName ? `<span>Contractor</span><strong>${esc(companyName)}</strong>` : ''}
<span>Date</span><strong>${esc(date)}</strong>
<span>Items</span><strong>${kept.length}</strong>
</div>
<table><thead><tr><th>#</th><th>Item</th><th>Qty</th><th>Supplier</th><th>Bought ✓</th><th>Remarks</th></tr></thead>${sections}</table>
<div class="sign"><div>Prepared by</div><div>Purchased by</div><div>Received by / date</div></div>
<p class="foot">For purchasing only. Prices are not shown; check them with the supplier or the office.</p>
</body></html>`;
}

/** Opens the browser's print dialog for the list (Save as PDF or print). */
export function printMaterialsList(input: MaterialsListInput): void {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(materialsListHtml(input));
  doc.close();
  const w = frame.contentWindow!;
  const done = () => setTimeout(() => frame.remove(), 1000);
  w.addEventListener('afterprint', done);
  setTimeout(() => {
    w.focus();
    w.print();
  }, 100);
}
