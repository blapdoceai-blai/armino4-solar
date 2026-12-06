// Renders a QuoteDocument (packages/solar-engine/src/quote-doc.ts) to an A4 PDF, white background.
// Pure: bytes in memory, no I/O. Fonts are embedded (Liberation Sans subset) so ₱ prints.
import { PDFDocument, type PDFFont, type PDFImage, type PDFPage, rgb, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { LIBERATION_SANS_BOLD, LIBERATION_SANS_REGULAR } from '../_shared/quote-fonts.ts';

// The parts of QuoteDocument the renderer reads (full type in the engine package).
export interface QuoteDoc {
  quoteNo: string;
  issuedOn: string;
  validUntil: string;
  company: { name: string; address?: string | null; contact?: string | null };
  client: { name: string; address?: string | null; contact?: string | null };
  selected: string;
  draft: boolean;
  draftReasons: string[];
  sameAs?: { label: string; sameAs: string }[];
  summary: { label: string; system: string; battery: string; offset: number; monthlySavingPhp: number; totalPhp: number; paybackYears: number | null; blocked: boolean; billAfter?: string; monthlyByPlan?: { planId: string; name: string; monthlyPaymentPhp: number }[] }[];
  system: { label: string; value: string }[];
  equipment: { section: string; items: { description: string; qty: number }[] }[];
  price: { label: string; amountPhp: number }[];
  totals: { totalPhp: number };
  savings: { label: string; value: string }[];
  /** Ways to pay for the priced option (absent on documents made before 1 Dec 2026). */
  financing?: { label: string; value: string }[];
  overrides: { message: string; by: string; reason: string; at: string }[];
  warranties: { label: string; value: string }[];
  assumptions: string[];
  notes: string | null;
  disclaimers: string[];
  /** Doc 07 turnkey pricing (3 Dec 2026); null/absent on markup-priced quotes. */
  clientPricing?: {
    included: { label: string; value: string }[];
    milestones: { no: number; label: string; due: string; basis: string; amountPhp: number }[];
    maintenance: { text: string };
    guarantee: { text: string } | null;
    netMetering?: boolean;
    taxNote?: string | null;
  } | null;
  /** Client copy (6 Dec 2026): everything the total covers, described without amounts. */
  scope?: { title: string; detail: string }[];
  /** "Total price, VAT 12% included." or null. */
  taxLine?: string | null;
  /** Revised quote (3 Dec 2026): Rev 2 replaces the client's earlier quote. */
  revision?: { no: number; replaces: string | null } | null;
}

const A4 = { w: 595.28, h: 841.89 };
const M = 42; // margin
const INK = rgb(0.11, 0.13, 0.16);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.85, 0.87, 0.9);
const ACCENT = rgb(0.04, 0.4, 0.8);
const RED = rgb(0.75, 0.12, 0.12);
const PALE_RED = rgb(0.99, 0.92, 0.92);
const PALE = rgb(0.95, 0.97, 1);

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const peso = (x: number) => (x < 0 ? '-₱' : '₱') + Math.abs(x).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const peso0 = (x: number) => '₱' + Math.round(x).toLocaleString('en-PH');
const pct = (x: number) => `${Math.round(x * 100)}%`;
const qty = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2));
const longDate = (iso: string) => {
  const d = new Date(iso + 'T00:00:00Z');
  return d.toLocaleDateString('en-PH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

class Writer {
  page!: PDFPage;
  y = 0;
  pages: PDFPage[] = [];
  constructor(
    private pdf: PDFDocument,
    readonly f: PDFFont,
    readonly fb: PDFFont,
    private draft: boolean,
  ) {
    this.newPage();
  }
  newPage() {
    this.page = this.pdf.addPage([A4.w, A4.h]);
    this.pages.push(this.page);
    this.y = A4.h - M;
    if (this.draft) {
      this.page.drawText('DRAFT', { x: 150, y: 300, size: 120, font: this.fb, color: rgb(0.93, 0.8, 0.8), rotate: degrees(40), opacity: 0.5 });
    }
  }
  need(h: number) {
    if (this.y - h < M + 30) this.newPage();
  }
  wrap(text: string, size: number, width: number, font = this.f): string[] {
    const out: string[] = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
        else {
          out.push(line);
          line = word;
        }
      }
      out.push(line);
    }
    return out;
  }
  text(s: string, x: number, size: number, opts: { font?: PDFFont; color?: ReturnType<typeof rgb>; width?: number; lead?: number } = {}) {
    const font = opts.font ?? this.f;
    const lines = this.wrap(s, size, opts.width ?? A4.w - M - x, font);
    const lead = opts.lead ?? size * 1.35;
    for (const l of lines) {
      this.need(lead);
      this.page.drawText(l, { x, y: this.y - size, size, font, color: opts.color ?? INK });
      this.y -= lead;
    }
  }
  right(s: string, xRight: number, yTop: number, size: number, font = this.f, color = INK) {
    this.page.drawText(s, { x: xRight - font.widthOfTextAtSize(s, size), y: yTop - size, size, font, color });
  }
  rule(color = LINE) {
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: A4.w - M, y: this.y }, thickness: 0.7, color });
  }
  heading(s: string) {
    this.need(80); // keep a heading with at least a few lines of its section
    this.y -= 10;
    this.text(s, M, 12, { font: this.fb, color: ACCENT });
    this.y -= 2;
    this.rule();
    this.y -= 6;
  }
  /** Two columns: label on the left, wrapped value on the right. */
  pairs(rows: { label: string; value: string }[], labelW = 150, size = 9.5) {
    for (const r of rows) {
      const lines = this.wrap(r.value, size, A4.w - M - (M + labelW));
      const h = lines.length * size * 1.4 + 3;
      this.need(h);
      this.page.drawText(r.label, { x: M, y: this.y - size, size, font: this.f, color: MUTED });
      lines.forEach((l, i) => this.page.drawText(l, { x: M + labelW, y: this.y - size - i * size * 1.4, size, font: this.f, color: INK }));
      this.y -= h;
    }
  }
}

export interface RenderOptions {
  /**
   * Client copy (6 Dec 2026, Billy): no amount per price line, only each option's total and the grand
   * total; the price section becomes "What your total price includes", a description of every part of
   * the work. Payments, savings, ways to pay and the equipment list (quantities, no prices) stay.
   */
  totalOnly?: boolean;
}

/** `logo`: the company's PNG or JPEG (optional); printed top left, at most 150 × 48 pt. */
export async function renderQuotePdf(doc: QuoteDoc, logo?: Uint8Array, opts: RenderOptions = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const f = await pdf.embedFont(b64(LIBERATION_SANS_REGULAR), { subset: false });
  const fb = await pdf.embedFont(b64(LIBERATION_SANS_BOLD), { subset: false });
  pdf.setTitle(`Quotation ${doc.quoteNo} for ${doc.client.name}`);
  pdf.setAuthor(doc.company.name);
  pdf.setCreator('ARMINO4 Solar Edition');
  pdf.setProducer('ARMINO4 Solar Edition');
  const w = new Writer(pdf, f, fb, doc.draft);
  const R = A4.w - M;

  // Header: installer on the left, quote facts on the right.
  const top = w.y;
  const img = logo ? await embedLogo(pdf, logo) : null;
  if (img) {
    const s = Math.min(150 / img.width, 48 / img.height, 1);
    const h = img.height * s;
    w.page.drawImage(img, { x: M, y: w.y - h, width: img.width * s, height: h });
    w.y -= h + 6;
  }
  w.text(doc.company.name, M, 18, { font: fb, width: 300 });
  for (const s of [doc.company.address, doc.company.contact]) if (s) w.text(s, M, 9, { color: MUTED, width: 300 });
  const afterLeft = w.y;
  w.right('QUOTATION', R, top, 16, fb, ACCENT);
  const rev = doc.revision && doc.revision.no > 1 ? doc.revision : null;
  w.right(`No. ${doc.quoteNo}${rev ? ` · Rev ${rev.no}` : ''}`, R, top - 22, 9.5, f, INK);
  w.right(`Date: ${longDate(doc.issuedOn)}`, R, top - 35, 9.5, f, INK);
  w.right(`Valid until: ${longDate(doc.validUntil)}`, R, top - 48, 9.5, fb, INK);
  if (rev?.replaces) w.right(`Replaces ${rev.replaces}`, R, top - 61, 8.5, f, MUTED);
  w.y = Math.min(afterLeft, top - (rev?.replaces ? 75 : 62)) - 8;
  w.rule(INK);
  w.y -= 12;

  w.text('Prepared for', M, 8.5, { color: MUTED });
  w.text(doc.client.name, M, 12, { font: fb });
  for (const s of [doc.client.address, doc.client.contact]) if (s) w.text(s, M, 9, { color: MUTED });
  w.y -= 4;

  if (doc.draft) {
    const lines = ['DRAFT: not valid for sending. These safety checks are red and need a fix or an engineer override:', ...doc.draftReasons.map((r) => `• ${r}`)];
    const wrapped = lines.flatMap((l) => w.wrap(l, 9, R - M - 16));
    const h = wrapped.length * 12.5 + 12;
    w.need(h + 6);
    w.page.drawRectangle({ x: M, y: w.y - h, width: R - M, height: h, color: PALE_RED, borderColor: RED, borderWidth: 0.8 });
    w.y -= 7;
    wrapped.forEach((l, i) => {
      w.page.drawText(l, { x: M + 8, y: w.y - 9, size: 9, font: i === 0 ? fb : f, color: RED });
      w.y -= 12.5;
    });
    w.y -= 10;
  }

  // Options at a glance
  w.heading('Your options');
  const cols = [
    { t: 'Option', x: M, w: 46 },
    { t: 'System', x: M + 48, w: 142 },
    { t: 'Battery', x: M + 194, w: 112 },
    { t: 'Covers', x: M + 310, w: 38, r: true },
    { t: 'Saving/mo', x: M + 352, w: 52, r: true },
    { t: 'Total price', x: M + 408, w: 62, r: true },
    { t: 'Payback', x: M + 474, w: 37, r: true },
  ];
  w.need(16);
  for (const c of cols) {
    if (c.r) w.right(c.t, c.x + c.w, w.y, 8, fb, MUTED);
    else w.page.drawText(c.t, { x: c.x, y: w.y - 8, size: 8, font: fb, color: MUTED });
  }
  w.y -= 13;
  for (const s of doc.summary) {
    const sys = w.wrap(s.system, 8.5, cols[1]!.w);
    const bat = w.wrap(s.battery, 8.5, cols[2]!.w);
    // Near-zero bill: one muted line under the row saying what stays on the Meralco bill.
    const after = s.billAfter ? w.wrap(s.billAfter, 7.5, R - cols[1]!.x) : [];
    const h = Math.max(sys.length, bat.length) * 11 + after.length * 10 + 8;
    w.need(h);
    const sel = s.label === doc.selected;
    if (sel) w.page.drawRectangle({ x: M - 4, y: w.y - h + 3, width: R - M + 8, height: h, color: PALE });
    const y0 = w.y - 2;
    const name = s.label + (sel ? ' •' : '');
    const nameSize = Math.min(8.5, (8.5 * cols[0]!.w) / fb.widthOfTextAtSize(name, 8.5));
    w.page.drawText(name, { x: cols[0]!.x, y: y0 - 8.5, size: nameSize, font: fb, color: sel ? ACCENT : INK });
    sys.forEach((l, i) => w.page.drawText(l, { x: cols[1]!.x, y: y0 - 8.5 - i * 11, size: 8.5, font: f, color: INK }));
    bat.forEach((l, i) => w.page.drawText(l, { x: cols[2]!.x, y: y0 - 8.5 - i * 11, size: 8.5, font: f, color: INK }));
    w.right(pct(s.offset), cols[3]!.x + cols[3]!.w, y0, 8.5);
    w.right(peso0(s.monthlySavingPhp), cols[4]!.x + cols[4]!.w, y0, 8.5);
    w.right(peso0(s.totalPhp), cols[5]!.x + cols[5]!.w, y0, 8.5, fb);
    w.right(s.paybackYears != null ? `${s.paybackYears} y` : 'n/a', cols[6]!.x + cols[6]!.w, y0, 8.5);
    const yAfter = y0 - 8.5 - Math.max(sys.length, bat.length) * 11;
    after.forEach((l, i) => w.page.drawText(l, { x: cols[1]!.x, y: yAfter - i * 10, size: 7.5, font: f, color: MUTED }));
    w.y -= h;
  }
  w.y -= 2;
  for (const r of doc.sameAs ?? []) w.text(`${r.label} is not shown: it comes out the same as ${r.sameAs} (same equipment and price).`, M, 7.5, { color: MUTED });
  w.text('• = the option this quotation prices in detail. "Covers" is solar production as a share of your use. Payback is on the total price.', M, 7.5, { color: MUTED });
  // Monthly payment per option for each loan or card plan (cash has none).
  const planIds = (doc.summary[0]?.monthlyByPlan ?? []).filter((m) => m.monthlyPaymentPhp > 0).map((m) => m.planId);
  if (planIds.length) {
    w.y -= 2;
    for (const id of planIds) {
      const name = doc.summary[0]!.monthlyByPlan!.find((m) => m.planId === id)!.name;
      const per = doc.summary.map((s) => `${s.label} ${peso0(s.monthlyByPlan?.find((m) => m.planId === id)?.monthlyPaymentPhp ?? 0)}`).join(' · ');
      w.text(`${name} per month: ${per}`, M, 8.5);
    }
  }

  w.heading(`${doc.selected} option: your system`);
  w.pairs(doc.system);

  if (opts.totalOnly && doc.scope?.length) {
    w.heading('What your total price includes');
    const tw = 150;
    for (const sc of doc.scope) {
      const lines = w.wrap(sc.detail, 9, R - M - tw);
      w.need(lines.length * 12 + 4);
      w.page.drawText(sc.title, { x: M, y: w.y - 9, size: 9, font: fb, color: INK });
      lines.forEach((l, i) => w.page.drawText(l, { x: M + tw, y: w.y - 9 - i * 12, size: 9, font: f, color: INK }));
      w.y -= lines.length * 12 + 4;
    }
  } else {
    w.heading('Price');
    for (const p of doc.price) {
      w.need(15);
      w.page.drawText(p.label, { x: M, y: w.y - 10, size: 10, font: f, color: INK });
      w.right(peso(p.amountPhp), R, w.y, 10);
      w.y -= 15;
    }
  }
  w.y -= 2;
  w.rule(INK);
  w.y -= 6;
  w.need(34);
  w.page.drawText('Total price', { x: M, y: w.y - 12, size: 12, font: fb, color: INK });
  w.right(peso(doc.totals.totalPhp), R, w.y, 13, fb, INK);
  w.y -= 22;
  if (opts.totalOnly && doc.taxLine) w.text(doc.taxLine, M, 8.5, { color: MUTED });
  if (opts.totalOnly) w.y -= 4;

  const cp = doc.clientPricing;
  if (cp) {
    if (!opts.totalOnly) {
      // The client copy already lists these in "What your total price includes".
      w.need(95); // keep the heading with its lines
      w.text('Also included in the price', M, 9.5, { font: fb });
      w.pairs(cp.included, 205, 9);
    }

    w.heading('Payment schedule');
    for (const m of cp.milestones) {
      const lines = w.wrap(`${m.due}. ${m.basis}.`, 8, R - M - 200);
      w.need(14 + lines.length * 10);
      w.page.drawText(`${m.no}. ${m.label}`, { x: M, y: w.y - 10, size: 10, font: fb, color: INK });
      w.right(peso(m.amountPhp), R, w.y, 10);
      w.y -= 13;
      lines.forEach((l, i) => w.page.drawText(l, { x: M + 12, y: w.y - 8 - i * 10, size: 8, font: f, color: MUTED }));
      w.y -= lines.length * 10 + 4;
    }
    w.text(
      cp.netMetering === false
        ? 'The payments add up to the total price. Zero export: no net metering is included in this quote.'
        : opts.totalOnly
          ? 'The payments add up to the total price.'
          : 'The payments add up to the total price. Net metering amounts include VAT.',
      M,
      7.5,
      { color: MUTED },
    );
    if (cp.taxNote && !opts.totalOnly) w.text(cp.taxNote, M, 7.5, { color: MUTED });

    w.heading('Maintenance plan');
    w.text(cp.maintenance.text, M, 9.5);
    if (cp.guarantee) {
      w.y -= 2;
      w.text(`Installation guarantee: ${cp.guarantee.text} The contract states the same terms.`, M, 9.5);
    }
  }

  w.heading('Savings');
  w.pairs(doc.savings);

  if (doc.financing?.length) {
    w.heading('Ways to pay');
    w.pairs(doc.financing, 205, 9);
    w.text('Monthly payments are estimates; the bank sets the final rate and term on approval. The saving continues after the loan is paid off.', M, 7.5, { color: MUTED });
  }

  w.heading('Equipment and materials');
  for (const sec of doc.equipment) {
    w.need(28);
    w.text(sec.section, M, 9.5, { font: fb });
    for (const it of sec.items) {
      const lines = w.wrap(it.description, 9, R - M - 70);
      w.need(lines.length * 12);
      lines.forEach((l, i) => w.page.drawText(l, { x: M + 10, y: w.y - 9 - i * 12, size: 9, font: f, color: INK }));
      w.right(qty(it.qty), R, w.y, 9);
      w.y -= lines.length * 12;
    }
    w.y -= 4;
  }

  if (doc.overrides.length) {
    w.heading('Engineer review');
    for (const o of doc.overrides) {
      w.text(o.message, M, 9, { font: fb });
      w.text(`Accepted by ${o.by} on ${o.at}: ${o.reason}`, M + 10, 9, { color: MUTED });
      w.y -= 3;
    }
  }

  w.heading('Warranties');
  w.pairs(doc.warranties);

  w.heading('Basis of this quotation');
  for (const a of doc.assumptions) w.text(a, M, 8.5, { color: MUTED });
  if (doc.notes) {
    w.y -= 4;
    w.text('Notes', M, 9, { font: fb });
    w.text(doc.notes, M, 9);
  }
  w.y -= 4;
  for (const d of doc.disclaimers) w.text(d, M, 8.5, { color: MUTED });

  // Footer on every page
  const n = w.pages.length;
  w.pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: M + 14 }, end: { x: R, y: M + 14 }, thickness: 0.5, color: LINE });
    p.drawText(`${doc.company.name} · Quotation ${doc.quoteNo}${doc.revision && doc.revision.no > 1 ? ` Rev ${doc.revision.no}` : ''}${doc.draft ? ' · DRAFT' : ''}`, { x: M, y: M, size: 7.5, font: f, color: MUTED });
    const right = `Prepared with ARMINO4 Solar Edition · Page ${i + 1} of ${n}`;
    p.drawText(right, { x: R - f.widthOfTextAtSize(right, 7.5), y: M, size: 7.5, font: f, color: MUTED });
  });

  return await pdf.save();
}

/** PNG or JPEG by its first bytes; anything else (or a broken file) prints no logo. */
async function embedLogo(pdf: PDFDocument, b: Uint8Array): Promise<PDFImage | null> {
  try {
    if (b[0] === 0x89 && b[1] === 0x50) return await pdf.embedPng(b);
    if (b[0] === 0xff && b[1] === 0xd8) return await pdf.embedJpg(b);
  } catch {
    /* no logo */
  }
  return null;
}
