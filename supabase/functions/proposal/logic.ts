// Pure logic for the proposal function: freeze a quote into what the client sees, check what the
// client sends, and build/read PayMongo checkout bodies. No I/O here (tested in logic_test.ts).

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const isObj = (x: unknown): x is J => typeof x === 'object' && x !== null && !Array.isArray(x);
export const LABELS = ['Good', 'Better', 'Best', 'Near-zero'] as const;
export type Label = (typeof LABELS)[number];
type Row = { label: string; value: string };

/** One option as the client sees it. Prices are the installer's quote prices, frozen. */
export interface ProposalOption {
  label: Label;
  designId: string;
  available: boolean;
  headline: { system: string; battery: string; offset: number; monthlySavingPhp: number; paybackYears: number | null; billAfter?: string };
  totalPhp: number;
  system: Row[];
  equipment: { section: string; items: { description: string; qty: number }[] }[];
  price: { label: string; amountPhp: number }[];
  savings: Row[];
  /** Monthly payment plans, when the engine's quote document carries them. */
  financing?: Row[];
  warranties: Row[];
  assumptions: string[];
  /**
   * Doc 08 money story and 24-hour day (engine proposalStory), since 2026-12-03. Absent on older links,
   * which the page still shows the old way.
   */
  story?: J;
  /** Doc 08 §8: safety checks; 'reviewed' = a red check an engineer accepted with a reason. */
  checks?: { status: string; message: string }[];
  /** Doc 07 client price breakdown, payment milestones and maintenance plan (engine clientPricing). */
  pricing?: J;
  /** Doc 08 §7: panels / inverter / battery cards with warranty and badges (engine equipmentCards), since 2026-12-04. */
  cards?: J[];
  /** What the total price covers, described without amounts (engine scopeOfWork), since 2026-12-06. */
  scope?: { title: string; detail: string }[];
  /** "Total price, VAT 12% included." or null. */
  taxLine?: string | null;
}

/** Doc 08 §10: the installer's service promise, frozen with the proposal. */
export interface ServiceTerms {
  workmanshipYears: number | null;
  responseHours: number | null;
  onsiteHours: number | null;
  monitoring: boolean | null;
  coverage: string | null;
}

export interface ProposalContent {
  /** 2: doc 08 page (options carry `story`). */
  version: 1 | 2;
  quoteNo: string;
  issuedOn: string;
  validUntil: string;
  company: { name: string; address: string | null; contact: string | null };
  client: { name: string; address: string | null };
  recommended: Label;
  options: ProposalOption[];
  /** Options not shown because they come out the same as another (e.g. Best = Better when the roof is full). */
  sameAs?: { label: Label; sameAs: Label }[];
  notes: string | null;
  disclaimers: string[];
  service?: ServiceTerms | null;
  /**
   * 6 Dec 2026 (Billy): true = the client sees the amount of each price line; false or absent = total
   * only (each option's total, payments and a description of everything included).
   */
  priceBreakdown?: boolean;
}

/** The parts of the engine's QuoteDocument read here. */
interface QuoteDocument {
  draft: boolean;
  selected: string;
  validUntil: string;
  company: { name: string; address?: string | null; contact?: string | null };
  client: { name: string; address?: string | null };
  sameAs?: { label: string; sameAs: string }[];
  summary: { label: string; system: string; battery: string; offset: number; monthlySavingPhp: number; totalPhp: number; paybackYears: number | null; billAfter?: string }[];
  system: Row[];
  equipment: ProposalOption['equipment'];
  price: { label: string; amountPhp: number }[];
  totals: { totalPhp: number };
  savings: Row[];
  financing?: Row[];
  warranties: Row[];
  assumptions: string[];
  notes: string | null;
  disclaimers: string[];
  scope?: { title: string; detail: string }[];
  taxLine?: string | null;
}

const rows = (x: unknown): Row[] | undefined =>
  Array.isArray(x) ? x.filter((r) => isObj(r) && typeof r.label === 'string').map((r) => ({ label: String(r.label), value: String(r.value ?? '') })) : undefined;

/**
 * Runs the engine once per saved option (each as the "selected" one, with the quote's own terms) and
 * keeps what the client needs. The quote's option must still price exactly as quoted, otherwise
 * prices moved since the quote and the installer should make a new one.
 */
export function buildProposalContent(
  input: J,
  quote: { quoteNo: string; issuedOn: string; validUntil: string; totalPhp: number },
  build: (input: J) => QuoteDocument,
  /** Doc 08: the engine's proposalStory for one option (absent: a version 1 proposal). */
  story?: (args: J) => J,
  extra: { settings?: J; service?: ServiceTerms | null; cards?: (facts: J) => J[]; priceBreakdown?: boolean } = {},
): ProposalContent | string {
  const opts = (Array.isArray(input.options) ? input.options : []) as { label: string; designId: string }[];
  const selected = String(input.selected);
  const docs = new Map<string, QuoteDocument>();
  for (const o of opts) docs.set(o.label, build({ ...input, selected: o.label }));
  const main = docs.get(selected);
  if (!main) return 'The quoted option is not saved any more. Save the design and make a new quote.';
  if (main.draft) return 'This quote is a DRAFT (red safety checks). Fix the checks or have an engineer override them, then make a new quote.';
  if (Math.abs(main.totals.totalPhp - quote.totalPhp) > 0.5)
    return `Prices changed since quote ${quote.quoteNo} (now ₱${main.totals.totalPhp.toLocaleString('en-PH')}). Make a new quote, then send the link.`;

  const options: ProposalOption[] = opts
    .filter((o) => (LABELS as readonly string[]).includes(o.label))
    .filter((o) => !(main.sameAs ?? []).some((r) => r.label === o.label))
    // A Near-zero option the roof can't reach is not in the quote's summary: the client doesn't see it.
    .filter((o) => main.summary.some((x) => x.label === o.label))
    .map((o) => {
      const d = docs.get(o.label)!;
      const s = d.summary.find((x) => x.label === o.label)!;
      const financing = rows(d.financing);
      const opt = (input.options as J[]).find((x) => x.label === o.label) ?? {};
      return {
        label: o.label as Label,
        designId: o.designId,
        available: !d.draft,
        headline: { system: s.system, battery: s.battery, offset: s.offset, monthlySavingPhp: s.monthlySavingPhp, paybackYears: s.paybackYears, ...(s.billAfter ? { billAfter: s.billAfter } : {}) },
        totalPhp: d.totals.totalPhp,
        system: d.system,
        equipment: d.equipment,
        price: d.price,
        ...(d.scope ? { scope: d.scope, taxLine: d.taxLine ?? null } : {}),
        savings: d.savings,
        ...(financing && financing.length ? { financing } : {}),
        warranties: d.warranties,
        assumptions: d.assumptions,
        // Doc 08 §7: equipment cards with badges, only from the catalog facts saved with the option.
        ...(story && extra.cards && isObj(opt.facts)
          ? {
              cards: extra.cards({
                ...(opt.facts as J),
                panels: Number(opt.panels ?? 0),
                kWp: Number(opt.kWp ?? 0),
                batteryCount: Number(opt.batteryCount ?? 0),
                batteryKwh: Number(opt.batteryKwh ?? 0),
                checks: Array.isArray(opt.checks) ? opt.checks : [],
                warranties: d.warranties,
              }),
            }
          : {}),
        // Doc 07 turnkey pricing (client categories, milestones, maintenance) once the quote uses it.
        ...((d as J).clientPricing ? { pricing: (d as J).clientPricing } : {}),
        ...(story
          ? {
              story: story(storyArgs(input, opt, d.totals.totalPhp, quote.issuedOn, extra.settings)),
              // Doc 08 §8: the safety checks, pass/warn/fail with their plain message (no names of who overrode).
              checks: (Array.isArray(opt.checks) ? opt.checks : []).map((c: J) => ({
                status: c.status === 'fail' && c.override ? 'reviewed' : String(c.status),
                message: String(c.message ?? ''),
              })),
            }
          : {}),
      };
    });

  return {
    version: story ? 2 : 1,
    quoteNo: quote.quoteNo,
    issuedOn: quote.issuedOn,
    validUntil: quote.validUntil,
    company: { name: main.company.name, address: main.company.address ?? null, contact: main.company.contact ?? null },
    client: { name: main.client.name, address: main.client.address ?? null },
    recommended: selected as Label,
    options,
    ...(main.sameAs?.length ? { sameAs: main.sameAs as { label: Label; sameAs: Label }[] } : {}),
    notes: main.notes,
    disclaimers: main.disclaimers,
    ...(story ? { service: extra.service ?? null } : {}),
    priceBreakdown: extra.priceBreakdown === true,
  };
}

/** Per link (settings.showPriceBreakdown), else the company default; total only when neither says true. */
export function priceBreakdownFor(linkSettings: unknown, companyDefaults: unknown): boolean {
  const pick = (x: unknown) => (isObj(x) && typeof x.showPriceBreakdown === 'boolean' ? (x.showPriceBreakdown as boolean) : null);
  return pick(linkSettings) ?? pick(companyDefaults) ?? false;
}

/** Peso amounts in the assumptions that would give a line price away (battery replacement "at about ₱316,250"). */
const LINE_PRICE_IN_TEXT = /,? at about ₱[\d,.]+/g;

/**
 * What the client may see of the prices (6 Dec 2026, Billy). Total only (the default, and every link
 * made before the setting existed): no amount per price line, no VAT amount, no battery price in the
 * assumptions; each option keeps its total, payments and a description of everything included. The
 * amounts are taken out here, on the server, so they are not in the page's data either.
 */
export function clientPrices(c: ProposalContent): ProposalContent {
  if (c.priceBreakdown === true) return c;
  return {
    ...c,
    options: c.options.map((o) => {
      const scope = o.scope?.length
        ? o.scope
        : // Links made before 6 Dec 2026 carry no scope: name the price lines, without amounts.
          o.price.filter((p) => !/^VAT|discount/i.test(p.label)).map((p) => ({ title: p.label, detail: 'Included' }));
      const taxLine =
        o.taxLine !== undefined
          ? o.taxLine
          : o.price.some((p) => /^VAT/i.test(p.label) && p.amountPhp > 0)
            ? 'Total price, VAT included.'
            : null;
      const pricing = isObj(o.pricing)
        ? (({ categories: _c, vatPhp: _v, taxNote: _t, ...rest }) => ({ ...rest, categories: [] }))(o.pricing as J)
        : undefined;
      const story = isObj(o.story) && Array.isArray(o.story.assumptions)
        ? { ...o.story, assumptions: (o.story.assumptions as string[]).map((a) => a.replace(LINE_PRICE_IN_TEXT, ' (its cost is counted)')) }
        : o.story;
      return {
        ...o,
        price: [],
        scope,
        taxLine,
        ...(pricing ? { pricing } : {}),
        ...(story !== undefined ? { story } : {}),
        assumptions: o.assumptions.map((a) => a.replace(LINE_PRICE_IN_TEXT, ' (its cost is counted)')),
      };
    }),
  };
}

/**
 * The engine's proposalStory input for one saved option: the design's own numbers and assumptions, the
 * quoted price, and the battery's price to the client today (its cost × the quote's markup) for the
 * replacement counted in year N.
 */
export function storyArgs(input: J, opt: J, totalPhp: number, startDate: string, settings: J | undefined): J {
  const markup = Number(input.terms?.markupPct ?? 0);
  const lines: J[] = Array.isArray(opt.lines) ? opt.lines : [];
  const batteryCost = lines.filter((l) => l.section === 'battery').reduce((s, l) => s + Number(l.unitPricePhp ?? 0) * Number(l.qty ?? 0), 0);
  return {
    ...(Array.isArray(opt.arrays) && opt.arrays.length ? { arrays: opt.arrays } : {}),
    kWp: Number(opt.kWp ?? 0),
    dailyKwh: Number(opt.dailyKwh ?? 0),
    batteryKwh: Number(opt.batteryCount ?? 0) > 0 ? Number(opt.batteryKwh ?? 0) : 0,
    monthlyUseKwh: Number(input.monthlyUseKwh ?? 0),
    monthlyBillPhp: Number(input.monthlyBillPhp ?? 0),
    pricePhp: totalPhp,
    batteryPricePhp: Math.round(batteryCost * (1 + markup)),
    startDate,
    assumptions: input.assumptions ?? {},
    settings,
    // The quote's saving (same as Sizing): the page's averages are matched to it, so the client sees one number.
    ...(Number(opt.monthlySavingPhp) > 0
      ? { quoteSavings: { monthlySavingPhp: Number(opt.monthlySavingPhp), exportCreditMonthlyPhp: Number(opt.exportCreditMonthlyPhp ?? 0) } }
      : {}),
  };
}

/** Doc 08 §10 from companies.service_terms (untrusted jsonb). */
export function serviceTermsFrom(x: unknown): ServiceTerms | null {
  if (!isObj(x)) return null;
  const n = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
  const t: ServiceTerms = {
    workmanshipYears: n(x.workmanship_yr, 50),
    responseHours: n(x.response_hr, 720),
    onsiteHours: n(x.onsite_hr, 720),
    monitoring: typeof x.monitoring === 'boolean' ? x.monitoring : null,
    coverage: typeof x.coverage === 'string' && x.coverage.trim() ? x.coverage.trim().slice(0, 1000) : null,
  };
  return Object.values(t).some((v) => v !== null) ? t : null;
}

/** JSON with sorted keys, so the hash is the same after Postgres jsonb reorders them. */
export function stableStringify(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stableStringify).join(',')}]`;
  if (isObj(x))
    return `{${Object.keys(x)
      .filter((k) => x[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(x[k])}`)
      .join(',')}}`;
  return JSON.stringify(x);
}

export async function sha256Hex(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 32 random bytes, base64url: 43 characters nobody can guess. */
export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;

/** Deposit in whole pesos. */
export const depositPhp = (totalPhp: number, pct: number) => Math.round(totalPhp * pct);

/** Payment 1 ("Deposit at signing") of the option's doc 07 payment schedule, when the quote has one. */
export function scheduleDeposit(opt: { pricing?: J }): number | null {
  const ms = isObj(opt.pricing) && Array.isArray(opt.pricing.milestones) ? (opt.pricing.milestones as J[]) : [];
  const m = ms.find((x) => isObj(x) && x.key === 'signing');
  const amt = m ? Number(m.amountPhp) : NaN;
  return Number.isFinite(amt) && amt >= 0 ? Math.round(amt * 100) / 100 : null;
}

/**
 * The deposit the client signs for: the quote's own payment 1 when it has a payment schedule (so the page
 * asks for the same deposit the quote and its "Price and terms of payment" show; 6 Dec 2026 run-through
 * found ₱30,000 on the schedule but ₱157,757 = 30% at signing), else the link's deposit %.
 */
export function optionDeposit(opt: { totalPhp: number; pricing?: J }, pct: number): { depositPhp: number; fromSchedule: boolean } {
  const s = scheduleDeposit(opt);
  return s != null ? { depositPhp: s, fromSchedule: true } : { depositPhp: depositPhp(opt.totalPhp, pct), fromSchedule: false };
}

export const peso = (x: number) => '₱' + x.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function consentText(p: { company: string; option: string; totalPhp: number; quoteNo: string; depositPhp: number }): string {
  return (
    `I accept the ${p.option} option of ${p.company.endsWith('s') ? `${p.company}'` : `${p.company}'s`} quotation ${p.quoteNo} for ${peso(p.totalPhp)}, as shown on this page, ` +
    (p.depositPhp > 0 ? `and agree to pay a deposit of ${peso(p.depositPhp)}. ` : '. ') +
    'The final design is subject to a site survey. I agree that signing on this screen has the same effect as my handwritten signature ' +
    '(Republic Act 8792, the Electronic Commerce Act).'
  );
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const MAX_SIGNATURE_BYTES = 300_000;

export interface AcceptRequest {
  option: Label;
  name: string;
  email: string | null;
  signature: Uint8Array;
}

/** Checks the client's accept form. The signature is a PNG data URL drawn on the page. */
export function parseAccept(body: J): AcceptRequest | string {
  const option = body.option;
  if (typeof option !== 'string' || !(LABELS as readonly string[]).includes(option)) return 'Choose an option first';
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 120) return 'Type your full name';
  const email = typeof body.email === 'string' && body.email.trim() ? body.email.trim().toLowerCase() : null;
  if (email && (email.length > 254 || !EMAIL.test(email))) return 'That email address does not look right';
  if (body.agree !== true) return 'Tick the box to agree to the terms';
  const sig = typeof body.signature === 'string' ? body.signature : '';
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(sig);
  if (!m) return 'Sign in the box first';
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  } catch {
    return 'Sign in the box first';
  }
  if (bytes.length > MAX_SIGNATURE_BYTES) return 'The signature image is too large. Clear it and sign again.';
  if (bytes.length < 100 || PNG_MAGIC.some((b, i) => bytes[i] !== b)) return 'Sign in the box first';
  return { option: option as Label, name, email, signature: bytes };
}

export interface ProposalRow {
  id: string;
  token: string;
  content: ProposalContent;
  status: 'open' | 'accepted' | 'paid' | 'withdrawn';
  deposit_pct: number | string;
  expires_on: string;
  accepted_option: string | null;
  accepted_total_php: number | string | null;
  deposit_php: number | string | null;
  signer_name: string | null;
  signed_at: string | null;
  checkout_id: string | null;
  paid_at: string | null;
  paid_amount_php: number | string | null;
  paid_method: string | null;
}

/** What the public page gets: the frozen content without internal ids, plus where the proposal stands. */
/** `logoPath`: the company's current logo in the public company-logos bucket (migration 32), or null. */
/** `replacedBy`: the newer proposal link that replaced this one (`/p/<token>`), when it was withdrawn for a revision. */
export function publicView(
  r: ProposalRow,
  today: string,
  pay: { online: boolean; instructions: string | null },
  logoPath: string | null = null,
  replacedBy: string | null = null,
) {
  const expired = r.status === 'open' && today > r.expires_on;
  return {
    replacedBy: r.status === 'withdrawn' ? replacedBy : null,
    content: (({ priceBreakdown: _b, ...c }) => ({ ...c, options: c.options.map(({ designId: _d, ...o }) => o) }))(clientPrices(r.content)),
    status: expired ? 'expired' : r.status,
    depositPct: Number(r.deposit_pct),
    accepted: r.signed_at
      ? {
          option: r.accepted_option,
          totalPhp: Number(r.accepted_total_php),
          depositPhp: Number(r.deposit_php ?? 0),
          signerName: r.signer_name,
          signedAt: r.signed_at,
        }
      : null,
    paid: r.paid_at ? { at: r.paid_at, amountPhp: Number(r.paid_amount_php ?? 0), method: r.paid_method } : null,
    payment: { online: pay.online, instructions: pay.instructions },
    logoPath,
    // The exact words the client agrees to per option; the page shows them and sends them back.
    terms: Object.fromEntries(
      r.content.options.map((o) => {
        const { depositPhp: dep, fromSchedule } = optionDeposit(o, Number(r.deposit_pct));
        return [o.label, { depositPhp: dep, fromSchedule, consent: consentText({ company: r.content.company.name, option: o.label, totalPhp: o.totalPhp, quoteNo: r.content.quoteNo, depositPhp: dep }) }];
      }),
    ),
  };
}

// ---------------------------------------------------------------- PayMongo

/** PayMongo amounts are whole centavos (₱1 = 100). */
export const centavos = (php: number) => Math.round(php * 100);

/** Methods on the PayMongo page; only those enabled on the installer's account work. Override with PAYMONGO_METHODS. */
export const DEFAULT_METHODS = ['qrph', 'gcash', 'paymaya', 'card'];
export function paymentMethods(env: string | undefined): string[] {
  const list = (env ?? '').split(',').map((s) => s.trim()).filter((s) => /^[a-z_]+$/.test(s));
  return list.length ? [...new Set(list)] : DEFAULT_METHODS;
}

/** Only the app's own address (APP_URL, comma-separated) or localhost may be a return address. */
export function returnBase(origin: string | null, appUrls: string | undefined): string {
  const allowed = (appUrls ?? 'https://armino4solar.com,https://www.armino4solar.com,https://armino4-solar.pages.dev').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const o = (origin ?? '').replace(/\/+$/, '');
  if (o && (allowed.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o))) return o;
  return allowed[0];
}

export const KEY = /^sk_(test|live)_[A-Za-z0-9]{8,}$/;

export function depositCheckoutBody(p: {
  proposalId: string;
  token: string;
  company: string;
  option: string;
  quoteNo: string;
  depositPhp: number;
  depositPct: number;
  email: string | null;
  name: string;
  methods: string[];
  base: string;
}) {
  const attributes: J = {
    line_items: [
      {
        name: `Deposit: ${p.option} solar system`,
        description: p.depositPct > 0 ? `${Math.round(p.depositPct * 100)}% deposit on quotation ${p.quoteNo}` : `Deposit on quotation ${p.quoteNo}`,
        amount: centavos(p.depositPhp),
        currency: 'PHP',
        quantity: 1,
      },
    ],
    payment_method_types: p.methods,
    description: `Deposit to ${p.company} for quotation ${p.quoteNo}`.slice(0, 255),
    reference_number: p.proposalId,
    send_email_receipt: !!p.email,
    show_description: true,
    show_line_items: true,
    success_url: `${p.base}/p/${p.token}?paid=1`,
    cancel_url: `${p.base}/p/${p.token}`,
    metadata: { proposal_id: p.proposalId, kind: 'proposal_deposit' },
  };
  attributes.billing = { name: p.name, ...(p.email ? { email: p.email } : {}) };
  return { data: { attributes } };
}

/** A retrieved checkout session (GET /v1/checkout_sessions/{id}): the paid payment, if any. */
export function readPaidSession(body: J): { amountPhp: number; method: string | null; paidAt: string } | null {
  const a = body?.data?.attributes;
  const payments: J[] = [
    ...(Array.isArray(a?.payments) ? a.payments : []),
    ...(Array.isArray(a?.payment_intent?.attributes?.payments) ? a.payment_intent.attributes.payments : []),
  ];
  const p = payments.find((x) => x?.attributes?.status === 'paid');
  if (!p) return null;
  const paidAt = Number(p.attributes.paid_at);
  return {
    amountPhp: Number(p.attributes.amount) / 100,
    method: p.attributes.source?.type ?? p.attributes.payment_method_type ?? null,
    paidAt: Number.isFinite(paidAt) && paidAt > 0 ? new Date(paidAt * 1000).toISOString() : new Date().toISOString(),
  };
}

// ---------------------------------------------------------------- deposit webhook (migration 40)

/** The event the deposit webhook listens to. */
export const DEPOSIT_EVENTS = ['checkout_session.payment.paid'];

/** Where the installer's PayMongo account sends paid deposits: paymongo-webhook with the company id. */
export function depositWebhookUrl(supabaseUrl: string, companyId: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/paymongo-webhook?company=${companyId}`;
}

export interface PaymongoWebhook {
  id: string;
  url: string;
  status: string;
  secret: string | null;
  events: string[];
}

/** GET /v1/webhooks → the webhook already pointing at `url`, if any (so a reconnect does not add a second one). */
export function findWebhook(list: J, url: string): PaymongoWebhook | null {
  const rows: J[] = Array.isArray(list?.data) ? list.data : [];
  for (const r of rows) {
    const w = readWebhook({ data: r });
    if (w && w.url === url) return w;
  }
  return null;
}

/** A webhook resource ({ data: { id, attributes } }) in the shape used here, or null. */
export function readWebhook(body: J): PaymongoWebhook | null {
  const d = body?.data;
  const a = d?.attributes;
  if (!isObj(d) || !isObj(a) || typeof d.id !== 'string' || typeof a.url !== 'string') return null;
  const secret = typeof a.secret_key === 'string' && /^whsk_[A-Za-z0-9]+$/.test(a.secret_key) ? a.secret_key : null;
  return { id: d.id, url: a.url, status: String(a.status ?? ''), secret, events: Array.isArray(a.events) ? a.events.map(String) : [] };
}

export const webhookCreateBody = (url: string) => ({ data: { attributes: { url, events: DEPOSIT_EVENTS } } });

/** PayMongo error body → one readable line. */
export function paymongoError(body: J, status: number): string {
  const d = Array.isArray(body?.errors) ? body.errors.map((e: J) => e?.detail).filter(Boolean).join('; ') : '';
  return (d || `PayMongo answered ${status}`).slice(0, 300);
}

// ---------------------------------------------------------------- doc 08 §7: Save proposal, Book site visit

export interface ClientRequest {
  kind: 'save' | 'visit';
  name: string | null;
  mobile: string | null;
  email: string | null;
  preferredDate: string | null;
  preferredTime: 'morning' | 'afternoon' | 'any' | null;
  note: string | null;
}

const MOBILE = /^\+?[0-9 ()-]{7,20}$/;
/** At most this many Save/Book requests per proposal per day (a public link must not become a spam gun). */
export const MAX_REQUESTS_PER_DAY = 10;

const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Checks what the client typed. `today` is Manila's date: a visit is from tomorrow up to 90 days out. */
export function parseClientRequest(body: J, today: string): ClientRequest | string {
  const kind = body.action === 'book' ? 'visit' : body.action === 'save' ? 'save' : null;
  if (!kind) return 'Unknown request';
  const s = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
  const name = s(body.name, 120);
  if (name && name.length < 2) return 'Type your name';
  const mobile = s(body.mobile, 20);
  if (mobile && !MOBILE.test(mobile)) return 'That mobile number does not look right';
  const email = s(body.email, 254)?.toLowerCase() ?? null;
  if (email && !EMAIL.test(email)) return 'That email address does not look right';
  if (!mobile && !email) return 'Type your mobile number or email so we can reach you';
  let preferredDate: string | null = null;
  let preferredTime: ClientRequest['preferredTime'] = null;
  if (kind === 'visit') {
    const d = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
    if (!d || Number.isNaN(Date.parse(d + 'T00:00:00Z'))) return 'Pick a date for the site visit';
    if (d <= today) return 'Pick a date from tomorrow on';
    if (d > addDays(today, 90)) return 'Pick a date within the next 3 months';
    preferredDate = d;
    preferredTime = body.time === 'morning' || body.time === 'afternoon' ? body.time : 'any';
  }
  return { kind, name, mobile, email, preferredDate, preferredTime, note: s(body.note, 500) };
}

/** What the installer's webhook (reminder settings, e.g. n8n → Messenger/Telegram) receives. */
export function requestWebhookBody(p: { company: string; quoteNo: string; client: string; path: string; base: string }, r: ClientRequest) {
  const what = r.kind === 'visit' ? `wants a site visit on ${r.preferredDate} (${r.preferredTime})` : 'saved the proposal and wants to be contacted';
  const contact = [r.name, r.mobile, r.email].filter(Boolean).join(', ');
  return {
    type: r.kind === 'visit' ? 'proposal_book_visit' : 'proposal_saved',
    company: p.company,
    quote_no: p.quoteNo,
    client: p.client,
    contact: { name: r.name, mobile: r.mobile, email: r.email },
    preferred_date: r.preferredDate,
    preferred_time: r.preferredTime,
    note: r.note,
    link: `${p.base}${p.path}`,
    text: `${p.client} (${contact}) ${what}. Quote ${p.quoteNo}.${r.note ? ` Note: ${r.note}` : ''}`,
  };
}
