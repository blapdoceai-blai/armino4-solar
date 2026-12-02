// Pure logic for the client portal function: check what the client sends (a problem report, a
// photo) and shape what the client may see. No I/O here (tested in logic_test.ts).

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;

export const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ticket categories the client can pick (same codes as the After-sales tab, apps/web/src/aftersales.ts). */
export const CATEGORY_CODES = ['no_power', 'low_output', 'inverter_alarm', 'battery', 'monitoring', 'roof_leak', 'damage', 'breaker_trip', 'other'] as const;

/** Limits that keep a leaked link from flooding the installer. */
export const LIMITS = {
  ticketsPerDay: 5,
  openPortalTickets: 10,
  photosPerTicket: 6,
  photoBytes: 5 * 1024 * 1024,
};

const clean = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().replace(/[ \t]+/g, ' ').slice(0, max) : '');

export interface ReportRequest {
  title: string;
  category: string;
  description: string | null;
  name: string;
  contact: string | null;
  urgent: boolean;
}

/** Checks the client's "Report a problem" form. */
export function parseReport(body: J): ReportRequest | string {
  const category = typeof body.category === 'string' ? body.category : '';
  if (!(CATEGORY_CODES as readonly string[]).includes(category)) return 'Choose what the problem is';
  const title = clean(body.title, 200);
  if (title.length < 2) return 'Write a short title for the problem';
  const description = clean(body.description, 4000) || null;
  const name = clean(body.name, 120);
  if (name.length < 2) return 'Type your name';
  const contact = clean(body.contact, 120) || null;
  return { title, category, description, name, contact, urgent: body.urgent === true };
}

const MAGIC: Record<string, number[]> = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/webp': [0x52, 0x49, 0x46, 0x46], // RIFF….WEBP
};
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export interface PhotoRequest {
  ticketId: string;
  mime: string;
  ext: string;
  bytes: Uint8Array;
  caption: string | null;
}

/** Checks a photo the client adds to a ticket: a JPEG, PNG or WebP data URL, at most 5 MB. */
export function parsePhoto(body: J): PhotoRequest | string {
  const ticketId = typeof body.ticket_id === 'string' ? body.ticket_id : '';
  if (!UUID.test(ticketId)) return 'Choose the problem report first';
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(typeof body.image === 'string' ? body.image : '');
  if (!m) return 'Choose a photo (JPEG, PNG or WebP)';
  const mime = m[1]!;
  if (m[2]!.length > Math.ceil((LIMITS.photoBytes * 4) / 3) + 4) return 'The photo is larger than 5 MB';
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0));
  } catch {
    return 'That file is not a photo';
  }
  if (bytes.length > LIMITS.photoBytes) return 'The photo is larger than 5 MB';
  if (bytes.length < 100 || MAGIC[mime]!.some((b, i) => bytes[i] !== b)) return 'That file is not a photo';
  if (mime === 'image/webp' && String.fromCharCode(...bytes.slice(8, 12)) !== 'WEBP') return 'That file is not a photo';
  return { ticketId, mime, ext: EXT[mime]!, bytes, caption: clean(body.caption, 300) || null };
}

/** Where a client's photo is stored: the install-photos bucket, under the ticket (migration 29 rule). */
export const photoPath = (companyId: string, clientId: string, ticketId: string, id: string, ext: string) =>
  `${companyId}/${clientId}/service/${ticketId}/${id}-client.${ext}`;

const OPEN = ['open', 'scheduled', 'in_progress', 'waiting_parts'];
export const isOpenStatus = (s: string) => OPEN.includes(s);

/** A ticket as the client sees it: no cost, crew name or internal notes. */
export function publicTicket(t: J) {
  return {
    id: String(t.id),
    title: String(t.title),
    category: String(t.category),
    priority: String(t.priority),
    status: String(t.status),
    description: t.description ?? null,
    reportedOn: String(t.reported_on),
    visitOn: t.visit_on ?? null,
    resolution: t.resolution ?? null,
    resolvedOn: t.resolved_on ?? null,
    fromClient: t.source === 'portal',
  };
}

/** Warranty rows as the client sees them (the internal notes stay with the installer). */
export function publicWarranty(w: J) {
  return {
    code: String(w.code),
    label: String(w.label),
    product: w.product ?? null,
    serials: w.serials ?? null,
    startOn: w.start_on ?? null,
    productYears: w.product_years == null ? null : Number(w.product_years),
    performanceYears: w.performance_years == null ? null : Number(w.performance_years),
    registeredOn: w.registered_on ?? null,
    notes: null,
  };
}

/** What the installer's app stored as the summary; anything unexpected is dropped. */
export function publicSummary(s: unknown) {
  const o = (typeof s === 'object' && s !== null && !Array.isArray(s) ? s : {}) as J;
  const str = (x: unknown, max = 300) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : null);
  const ws = Array.isArray(o.warranties) ? o.warranties.slice(0, 12) : [];
  return {
    systemText: str(o.systemText, 400),
    kWp: typeof o.kWp === 'number' && Number.isFinite(o.kWp) ? o.kWp : null,
    hasBattery: o.hasBattery === true,
    installedOption: str(o.installedOption, 20),
    backup: str(o.backup, 300),
    monthlySavingPhp: typeof o.monthlySavingPhp === 'number' && Number.isFinite(o.monthlySavingPhp) ? o.monthlySavingPhp : null,
    warranties: ws
      .filter((w: unknown) => typeof w === 'object' && w !== null && typeof (w as J).code === 'string' && typeof (w as J).label === 'string')
      .map((w: J) => ({
        code: String(w.code).slice(0, 40),
        label: String(w.label).slice(0, 120),
        product: str(w.product),
        serials: null,
        startOn: null,
        productYears: typeof w.productYears === 'number' ? w.productYears : null,
        performanceYears: typeof w.performanceYears === 'number' ? w.performanceYears : null,
        registeredOn: null,
        notes: null,
        unsaved: true,
      })),
  };
}

/** Manila calendar date (yyyy-mm-dd). */
export const manilaDate = (d = new Date()) => new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
