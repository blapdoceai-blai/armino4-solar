/**
 * Warranty claims with suppliers and brands (migration 46).
 *
 * A part fails at a client's site. The installer logs it (part, serials, symptoms, error code,
 * photos), files it with the supplier it bought from (a registered supplier answers in the app) or
 * with the brand's service desk (printed claim form, or a message to paste in an email or Messenger),
 * then follows it through: filed, in review, more info needed, approved or rejected, shipped,
 * received, closed (replaced, repaired, credit ...). Each step has its date; follow-ups are dated.
 */
import { daysBetween, type TicketRecord, type WarrantyView } from './aftersales';

export type ClaimStatus = 'draft' | 'filed' | 'in_review' | 'info_needed' | 'approved' | 'rejected' | 'shipped' | 'received' | 'closed';
export type ClaimOutcome = 'replaced' | 'repaired' | 'credit' | 'refund' | 'rejected' | 'withdrawn';
export type PartType = 'panel' | 'inverter' | 'battery' | 'protection' | 'mounting' | 'other';
export type ClaimTo = 'supplier' | 'brand';

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  draft: 'Not sent yet',
  filed: 'Filed',
  in_review: 'In review',
  info_needed: 'More info needed',
  approved: 'Approved',
  rejected: 'Rejected',
  shipped: 'Replacement shipped',
  received: 'Part received',
  closed: 'Closed',
};
export const CLAIM_STATUSES = Object.keys(CLAIM_STATUS_LABEL) as ClaimStatus[];
/** The happy path, for the progress line. */
export const CLAIM_STEPS: ClaimStatus[] = ['draft', 'filed', 'in_review', 'approved', 'shipped', 'received', 'closed'];
/** What a registered supplier can set from its side (the rest is the installer's). */
export const SUPPLIER_STATUSES: ClaimStatus[] = ['in_review', 'info_needed', 'approved', 'rejected', 'shipped'];

export const OUTCOME_LABEL: Record<ClaimOutcome, string> = {
  replaced: 'Replaced',
  repaired: 'Repaired',
  credit: 'Credit note',
  refund: 'Refund',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};
export const PART_LABEL: Record<PartType, string> = {
  panel: 'Solar panel',
  inverter: 'Inverter',
  battery: 'Battery',
  protection: 'Breaker / SPD / fuse',
  mounting: 'Mounting',
  other: 'Other',
};

export interface ClaimRecord {
  id: string;
  seq: number;
  ticketId: string | null;
  warrantyCode: string | null;
  partType: PartType;
  product: string;
  serials: string | null;
  qty: number;
  installedOn: string | null;
  warrantyEndOn: string | null;
  failedOn: string | null;
  errorCode: string | null;
  symptoms: string | null;
  checksDone: string | null;
  claimTo: ClaimTo;
  supplierId: string | null;
  contact: string | null;
  status: ClaimStatus;
  outcome: ClaimOutcome | null;
  caseRef: string | null;
  courier: string | null;
  newSerials: string | null;
  filedOn: string | null;
  decidedOn: string | null;
  shippedOn: string | null;
  receivedOn: string | null;
  closedOn: string | null;
  followUpOn: string | null;
  costPhp: number | null;
  creditPhp: number | null;
  notes: string | null;
  supplierUpdatedAt: string | null;
  createdAt?: string;
  updatedAt?: string | null;
}
export type ClaimInput = Omit<ClaimRecord, 'id' | 'seq' | 'filedOn' | 'decidedOn' | 'shippedOn' | 'receivedOn' | 'closedOn' | 'supplierUpdatedAt' | 'createdAt' | 'updatedAt'>;

export interface ClaimEvent {
  id?: string;
  claimId: string;
  side: 'installer' | 'supplier';
  kind: 'status' | 'note' | 'follow_up';
  status: ClaimStatus | null;
  body: string | null;
  author: string | null;
  createdAt: string;
}

export interface ClaimFile {
  id: string;
  claimId: string;
  side: 'installer' | 'supplier';
  bucket: 'install-photos' | 'supplier-files';
  path: string;
  name: string;
  caption: string | null;
  mime: string | null;
  createdAt: string;
  uploadedBy?: string | null;
}

export const claimNo = (seq: number) => `WC-${String(seq).padStart(4, '0')}`;
export const isOpenClaim = (c: Pick<ClaimRecord, 'status'>) => c.status !== 'closed' && c.status !== 'rejected';
/** Waiting on the supplier or brand (not on us). */
export const withSupplier = (c: Pick<ClaimRecord, 'status'>) => c.status === 'filed' || c.status === 'in_review' || c.status === 'approved' || c.status === 'shipped';

/** Step index on the happy path; "more info needed" sits with review, "rejected" ends after it. */
export function stepIndex(s: ClaimStatus): number {
  if (s === 'info_needed') return CLAIM_STEPS.indexOf('in_review');
  if (s === 'rejected') return CLAIM_STEPS.indexOf('approved');
  return CLAIM_STEPS.indexOf(s);
}

export const partOfWarranty = (code: string | null | undefined): PartType =>
  code === 'panels' ? 'panel' : code === 'inverter' ? 'inverter' : code === 'battery' ? 'battery' : 'other';

/** Is the failure inside the product warranty? From the end date saved on the claim and the failure date. */
export function coverOf(c: Pick<ClaimRecord, 'warrantyEndOn' | 'failedOn'>, today: string): 'in' | 'out' | 'unknown' {
  if (!c.warrantyEndOn) return 'unknown';
  return (c.failedOn ?? today) <= c.warrantyEndOn ? 'in' : 'out';
}
export const COVER_TEXT = { in: 'Inside warranty', out: 'Warranty ended before the failure', unknown: 'Warranty end not known' } as const;

/** The serials of a warranty line when only part of the set failed: the installer trims the list. */
const firstLines = (s: string | null, n: number) =>
  s
    ? s
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, n)
        .join('\n') || null
    : null;

/** A new claim from a service ticket and the client's warranties. */
export function claimFromTicket(
  t: Pick<TicketRecord, 'id' | 'title' | 'description' | 'reportedOn' | 'warrantyCode' | 'category'> | null,
  warranties: WarrantyView[],
  commissionedOn: string | null,
  today: string,
  pick?: string | null,
): ClaimInput {
  const code = pick ?? t?.warrantyCode ?? (t?.category === 'inverter_alarm' ? 'inverter' : t?.category === 'battery' ? 'battery' : t?.category === 'low_output' ? 'panels' : null);
  const w = warranties.find((x) => x.w.code === code) ?? null;
  const partType = partOfWarranty(code);
  // "24 × JA Solar ..." on the warranty line: a claim is usually for one or a few panels.
  const product = (w?.w.product ?? '').replace(/^\d+\s*×\s*/, '').trim();
  const err = /\b(?:error|code|alarm|fault|shows|showing)\s*:?\s*([A-Z]{0,3}\s?-?\d{1,4})\b/i.exec(`${t?.title ?? ''} ${t?.description ?? ''}`)?.[1] ?? null;
  return {
    ticketId: t?.id ?? null,
    warrantyCode: w ? w.w.code : null,
    partType,
    product: product || (partType === 'other' ? '' : PART_LABEL[partType]),
    serials: firstLines(w?.w.serials ?? null, partType === 'panel' ? 0 : 1),
    qty: 1,
    installedOn: w?.start ?? commissionedOn,
    warrantyEndOn: w?.productEnd ?? null,
    failedOn: t?.reportedOn ?? today,
    errorCode: err,
    symptoms: [t?.title, t?.description].filter(Boolean).join('. ') || null,
    checksDone: null,
    claimTo: 'supplier',
    supplierId: null,
    contact: null,
    status: 'draft',
    outcome: null,
    caseRef: null,
    courier: null,
    newSerials: null,
    followUpOn: null,
    costPhp: null,
    creditPhp: null,
    notes: null,
  };
}

/** What stops a claim from being filed (shown under the File button), or null. */
export function fileProblem(c: Pick<ClaimRecord, 'product' | 'serials' | 'symptoms' | 'claimTo' | 'supplierId' | 'partType'>): string | null {
  if (c.product.trim().length < 2) return 'Type the brand and model of the failed part.';
  if (c.claimTo === 'supplier' && !c.supplierId) return 'Pick the supplier, or choose “the brand” if you claim with the maker.';
  if (!c.symptoms?.trim()) return 'Describe the fault: what happens, since when, error codes.';
  if (c.partType !== 'mounting' && c.partType !== 'other' && !c.serials?.trim()) return 'Add the serial number of the failed part: makers ask for it first.';
  return null;
}

// ---------------------------------------------------------------- alerts

export interface ClaimAlert {
  level: 'fail' | 'warn';
  text: string;
}

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

/** Follow-ups and stuck claims, worst first. */
export function claimAlerts(claims: ClaimRecord[], today: string): ClaimAlert[] {
  const out: ClaimAlert[] = [];
  for (const c of claims.filter(isOpenClaim)) {
    const n = claimNo(c.seq);
    const what = `${n} ${c.product}`;
    if (c.status === 'info_needed') out.push({ level: 'fail', text: `${what}: the supplier needs more information` });
    if (c.followUpOn && c.followUpOn < today) out.push({ level: 'fail', text: `${what}: follow-up was due ${c.followUpOn} (${days(daysBetween(c.followUpOn, today))} ago)` });
    else if (c.followUpOn === today) out.push({ level: 'warn', text: `${what}: follow up today` });
    if (c.status === 'draft' && c.createdAt && daysBetween(c.createdAt.slice(0, 10), today) > 3)
      out.push({ level: 'warn', text: `${what}: logged ${days(daysBetween(c.createdAt.slice(0, 10), today))} ago and not filed yet` });
    if ((c.status === 'filed' || c.status === 'in_review') && c.filedOn && daysBetween(c.filedOn, today) > 30)
      out.push({ level: 'warn', text: `${what}: with the ${c.claimTo} ${days(daysBetween(c.filedOn, today))} and no decision` });
    if (c.status === 'shipped' && c.shippedOn && daysBetween(c.shippedOn, today) > 14)
      out.push({ level: 'warn', text: `${what}: shipped ${c.shippedOn} and not received` });
    if (c.status === 'received' && c.receivedOn && daysBetween(c.receivedOn, today) > 7)
      out.push({ level: 'warn', text: `${what}: part received ${c.receivedOn}; install it and close the claim` });
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'fail' ? -1 : 1));
}

/** Days from filing to closing (or to today). */
export const claimAge = (c: Pick<ClaimRecord, 'filedOn' | 'closedOn' | 'decidedOn' | 'status'>, today: string) =>
  c.filedOn ? daysBetween(c.filedOn, c.closedOn ?? (c.status === 'rejected' ? (c.decidedOn ?? today) : today)) : null;

// ---------------------------------------------------------------- what is sent to the supplier or brand

export interface ClaimContext {
  companyName: string;
  companyContact?: string | null;
  /** Shown on the brand form only (a brand needs the site); never sent to app suppliers. */
  siteCity?: string | null;
  to: string;
}

const lines = (s: string | null) => (s ?? '').split('\n').map((x) => x.trim()).filter(Boolean);

/** Plain text to paste in an email or Messenger to a supplier or brand that is not on the app. */
export function claimMessage(c: ClaimRecord, ctx: ClaimContext): string {
  const serials = lines(c.serials);
  return [
    `Warranty claim ${claimNo(c.seq)} from ${ctx.companyName}`,
    '',
    `Product: ${c.qty > 1 ? `${c.qty} × ` : ''}${c.product}`,
    `Serial number${serials.length > 1 ? 's' : ''}: ${serials.join(', ') || 'to follow'}`,
    `Installed / commissioned: ${c.installedOn ?? 'to follow'}`,
    c.warrantyEndOn ? `Product warranty until: ${c.warrantyEndOn}` : null,
    `Failed on: ${c.failedOn ?? 'to follow'}`,
    c.errorCode ? `Error code: ${c.errorCode}` : null,
    ctx.siteCity ? `Site: ${ctx.siteCity}` : null,
    '',
    `Fault: ${c.symptoms ?? ''}`,
    c.checksDone ? `Checks done: ${c.checksDone}` : null,
    '',
    'Photos of the unit, the label with the serial and the error screen are attached.',
    `Please send your case / RMA number and the next steps. ${ctx.companyContact ? `Contact: ${ctx.companyContact}.` : ''}`.trim(),
  ]
    .filter((x) => x !== null)
    .join('\n');
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** A4 warranty claim form to attach to an email or hand to the brand's service desk. */
export function claimFormHtml(
  c: ClaimRecord,
  ctx: ClaimContext & { printedOn: string; photos: { caption: string; src: string }[]; events: ClaimEvent[] },
): string {
  const title = `Warranty claim ${claimNo(c.seq)}`;
  const row = (k: string, v: string | null | undefined) => `<tr><th>${esc(k)}</th><td>${v ? esc(v).replace(/\n/g, '<br>') : '—'}</td></tr>`;
  const cover = coverOf(c, ctx.printedOn);
  const log = ctx.events
    .filter((e) => e.kind !== 'follow_up')
    .map(
      (e) =>
        `<tr><td class="nw">${e.createdAt.slice(0, 10)}</td><td>${e.side === 'supplier' ? 'Supplier' : 'Installer'}${e.author ? ` · ${esc(e.author)}` : ''}</td><td>${
          e.kind === 'status' ? `Status: ${CLAIM_STATUS_LABEL[e.status ?? 'draft'] ?? e.status}` : esc(e.body ?? '')
        }</td></tr>`,
    )
    .join('');
  const photos = ctx.photos.length
    ? `<h2>Photos</h2><div class="photos">${ctx.photos.map((p) => `<figure><img src="${p.src}" alt=""><figcaption>${esc(p.caption)}</figcaption></figure>`).join('')}</div>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page { size: A4 portrait; margin: 14mm 12mm 16mm;
  @bottom-left { content: "${esc(title)} · ${esc(ctx.companyName).replace(/"/g, '')}"; font: 8pt Arial, sans-serif; color: #555; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, sans-serif; color: #555; } }
html, body { background: #fff; color: #000; margin: 0; font: 9.5pt Arial, Helvetica, sans-serif; }
h1 { font-size: 15pt; margin: 0 0 1mm; } h2 { font-size: 11pt; margin: 5mm 0 2mm; border-bottom: 0.4mm solid #000; break-after: avoid; }
.sub { color: #444; margin: 0 0 3mm; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 0.3mm solid #999; padding: 1.4mm 2mm; text-align: left; vertical-align: top; }
th { background: #f0f0f0; width: 42mm; font-weight: bold; }
td.nw { white-space: nowrap; width: 22mm; }
.log th { width: auto; }
.cover { font-weight: bold; } .cover.out { color: #b00; }
.photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
figure { margin: 0; break-inside: avoid; } figure img { width: 100%; height: 48mm; object-fit: cover; border: 0.3mm solid #999; }
figcaption { font-size: 7.5pt; color: #444; }
.sign { margin-top: 12mm; display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; }
.sign div { border-top: 0.3mm solid #000; padding-top: 1mm; color: #555; }
</style></head><body>
<h1>${esc(title)}</h1>
<p class="sub">From ${esc(ctx.companyName)}${ctx.companyContact ? ` · ${esc(ctx.companyContact)}` : ''} · to ${esc(ctx.to)} · ${ctx.printedOn}</p>
<h2>Failed part</h2>
<table>
${row('Part', PART_LABEL[c.partType])}
${row('Brand and model', c.product)}
${row('Quantity', String(c.qty))}
${row(lines(c.serials).length > 1 ? 'Serial numbers' : 'Serial number', c.serials)}
${row('Installed / commissioned', c.installedOn)}
${row('Product warranty until', c.warrantyEndOn)}
<tr><th>Warranty</th><td class="cover ${cover}">${COVER_TEXT[cover]}</td></tr>
${ctx.siteCity ? row('Site', ctx.siteCity) : ''}
</table>
<h2>Fault</h2>
<table>
${row('Failed on', c.failedOn)}
${row('Error code', c.errorCode)}
${row('What happens', c.symptoms)}
${row('Checks done before claiming', c.checksDone)}
</table>
<h2>Claim</h2>
<table>
${row('Status', CLAIM_STATUS_LABEL[c.status])}
${row('Filed on', c.filedOn)}
${row('Case / RMA number', c.caseRef)}
${row('Courier and tracking', c.courier)}
${row('Replacement serial', c.newSerials)}
${c.outcome ? row('Outcome', OUTCOME_LABEL[c.outcome]) : ''}
</table>
${log ? `<h2>Log</h2><table class="log"><tbody>${log}</tbody></table>` : ''}
${photos}
<div class="sign"><div>For the installer / date</div><div>Received by (supplier or brand) / date</div></div>
</body></html>`;
}
