// What the public proposal page receives from the `proposal` function (see supabase/functions/proposal/logic.ts),
// and small pure helpers for the page and the installer's list.

export type Label = 'Good' | 'Better' | 'Best' | 'Near-zero';
export type Row = { label: string; value: string };

export interface PublicOption {
  label: Label;
  available: boolean;
  headline: { system: string; battery: string; offset: number; monthlySavingPhp: number; paybackYears: number | null; billAfter?: string };
  totalPhp: number;
  system: Row[];
  equipment: { section: string; items: { description: string; qty: number }[] }[];
  price: { label: string; amountPhp: number }[];
  savings: Row[];
  financing?: Row[];
  warranties: Row[];
  assumptions: string[];
  /** Doc 08 money story (proposals made from 3 Dec 2026). */
  story?: Story;
  checks?: { status: 'pass' | 'warn' | 'fail' | 'reviewed'; message: string }[];
  /** Doc 07 turnkey pricing for the client (when the quote uses it). */
  pricing?: ClientPricing;
  /** Doc 08 §7 equipment cards with badges (engine equipmentCards; links made from 4 Dec 2026). */
  cards?: EquipmentCard[];
  /** Total only (6 Dec 2026): `price` is empty and this describes everything the total includes. */
  scope?: { title: string; detail: string }[];
  /** "Total price, VAT 12% included." or null. */
  taxLine?: string | null;
}

export interface EquipmentCard {
  item: 'panels' | 'inverter' | 'battery';
  title: string;
  name: string;
  qty: number;
  size: string;
  warranty: string;
  badges: { key: 'tier1' | 'compatible' | 'ph-warranty'; label: string; detail: string }[];
}

export type Season = 'dry' | 'average' | 'rainy';
export interface StoryHour { hour: number; load: number; direct: number; battIn: number; battOut: number; export: number; grid: number; soc: number }
export interface Payback { years: number | null; calendarYear: number | null }
/** engine ProposalStory (packages/solar-engine/src/proposal-story.ts), as stored in the proposal. */
export interface Story {
  version: 1;
  settings: { escalation: number; netMeteringWaitMonths: number; fixedChargesPhp: number; netMetering: boolean; financing: { downPct: number; months: number; annualRate: number } | null };
  /** The client's utility, short name (2026-12-07). Absent on older links: Meralco. */
  utility?: string;
  ratePhpPerKwh: number;
  exportCreditPhpPerKwh: number;
  billTodayPhp: number;
  energyBillPhp?: number;
  monthlyUseKwh: number;
  pricePhp: number;
  startYear: number;
  bills: { year: number; billPhp: number; paidBeforePhp: number }[];
  meralco10yrPhp: number;
  meralco25yrPhp: number;
  savings: {
    fixedChargesPhp: number;
    maxSavingPhp: number;
    newBillBeforePhp: number;
    newBillAfterPhp: number;
    savingBeforePhp: number;
    savingAfterPhp: number;
    creditCarriedYearEndPhp: number;
    reachesFixedCharges: boolean;
    lowMonthPhp?: number;
    highMonthPhp?: number;
    matchesQuote?: boolean;
  };
  year1SavingPhp: number;
  lifetimeSavingPhp: number;
  payback: Payback;
  financing: { downPaymentPhp: number; financedPhp: number; monthlyPaymentPhp: number; months: number; totalPaidPhp: number; interestPhp: number; netMonthlyPhp: number } | null;
  paybackFinanced: Payback | null;
  lcoePhpPerKwh: number | null;
  timesCheaper: number | null;
  netSavingsPhp: number;
  days: Record<Season, { hours: StoryHour[]; caption: string; batteryEmptyAt: string | null; lastsNight: boolean; totals: { solar: number; load: number; selfUse: number; export: number; grid: number } }>;
  assumptions: string[];
}

/** Doc 07 client pricing (engine clientPricing): no cost, overhead or margin. */
export interface ClientPricing {
  sellingPricePhp: number;
  vatPhp: number;
  categories: { key: string; label: string; amountPhp: number }[];
  included: { label: string; value: string }[];
  milestones: { no: number; key: string; label: string; due: string; basis?: string; amountPhp: number }[];
  maintenance?: { firstYearFree: boolean; annualPct: number; annualFeePhp: number; text: string } | null;
  guarantee?: { days: number; refundPctPerDay: number; refundPerDayPhp: number; text: string } | null;
  /** False: zero export, no net metering in the price (3 Dec 2026). */
  netMetering?: boolean;
  taxNote?: string | null;
}

export interface ServiceTerms {
  workmanshipYears: number | null;
  responseHours: number | null;
  onsiteHours: number | null;
  monitoring: boolean | null;
  coverage: string | null;
}

export interface PublicProposal {
  /** Company logo in the public company-logos bucket (migration 32); absent before it. */
  logoPath?: string | null;
  content: {
    version?: 1 | 2;
    service?: ServiceTerms | null;
    quoteNo: string;
    issuedOn: string;
    validUntil: string;
    company: { name: string; address: string | null; contact: string | null };
    client: { name: string; address: string | null };
    recommended: Label;
    options: PublicOption[];
    sameAs?: { label: Label; sameAs: Label }[];
    notes: string | null;
    disclaimers: string[];
  };
  status: 'open' | 'accepted' | 'paid' | 'withdrawn' | 'expired';
  /** Withdrawn because a revised proposal replaced it: the new link (`/p/<token>`). */
  replacedBy?: string | null;
  depositPct: number;
  accepted: { option: Label; totalPhp: number; depositPhp: number; signerName: string; signedAt: string } | null;
  paid: { at: string; amountPhp: number; method: string | null } | null;
  payment: { online: boolean; instructions: string | null };
  /** Per option: the deposit and the exact consent words (made by the server). */
  /** fromSchedule: the deposit is payment 1 of the quote's payment schedule (not the link's %). */
  terms: Record<string, { depositPhp: number; consent: string; fromSchedule?: boolean }>;
  checkout_url?: string;
  checkout_error?: string;
}

/** The token from /p/<token> (or ?proposal=<token>), else null. */
export function proposalToken(pathname: string, search = ''): string | null {
  const m = /^\/p\/([A-Za-z0-9_-]{32,64})\/?$/.exec(pathname);
  if (m) return m[1]!;
  const q = new URLSearchParams(search).get('proposal');
  return q && /^[A-Za-z0-9_-]{32,64}$/.test(q) ? q : null;
}

const METHOD: Record<string, string> = { gcash: 'GCash', paymaya: 'Maya', card: 'card', qrph: 'QR Ph', dob: 'online banking', grab_pay: 'GrabPay', manual: 'recorded by the installer' };
export const methodName = (m: string | null) => (m ? (METHOD[m] ?? m) : 'online');

export const longDate = (iso: string) =>
  new Date(iso.length === 10 ? iso + 'T00:00:00+08:00' : iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Manila' });

/** Installer list: one line on where a proposal stands. */
export function statusLine(p: {
  status: string;
  expiresOn: string;
  viewCount: number;
  firstViewedAt: string | null;
  acceptedOption: string | null;
  signerName: string | null;
  depositPhp: number | null;
  paidAmountPhp: number | null;
  paidMethod: string | null;
  today: string;
}): string {
  const peso = (x: number) => '₱' + Math.round(x).toLocaleString('en-PH');
  if (p.status === 'withdrawn') return 'Withdrawn';
  if (p.status === 'paid') return `${p.acceptedOption} signed by ${p.signerName}; deposit ${peso(p.paidAmountPhp ?? 0)} paid (${methodName(p.paidMethod)})`;
  if (p.status === 'accepted')
    return `${p.acceptedOption} signed by ${p.signerName}${p.depositPhp ? `; deposit ${peso(p.depositPhp)} not yet paid` : ''}`;
  if (p.today > p.expiresOn) return `Expired ${p.expiresOn}`;
  return p.viewCount ? `Opened ${p.viewCount} time${p.viewCount === 1 ? '' : 's'}, not signed yet` : 'Not opened yet';
}
