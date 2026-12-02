// What the public proposal page receives from the `proposal` function (see supabase/functions/proposal/logic.ts),
// and small pure helpers for the page and the installer's list.

export type Label = 'Good' | 'Better' | 'Best';
export type Row = { label: string; value: string };

export interface PublicOption {
  label: Label;
  available: boolean;
  headline: { system: string; battery: string; offset: number; monthlySavingPhp: number; paybackYears: number | null };
  totalPhp: number;
  system: Row[];
  equipment: { section: string; items: { description: string; qty: number }[] }[];
  price: { label: string; amountPhp: number }[];
  savings: Row[];
  financing?: Row[];
  warranties: Row[];
  assumptions: string[];
}

export interface PublicProposal {
  /** Company logo in the public company-logos bucket (migration 32); absent before it. */
  logoPath?: string | null;
  content: {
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
  depositPct: number;
  accepted: { option: Label; totalPhp: number; depositPhp: number; signerName: string; signedAt: string } | null;
  paid: { at: string; amountPhp: number; method: string | null } | null;
  payment: { online: boolean; instructions: string | null };
  /** Per option: the deposit and the exact consent words (made by the server). */
  terms: Record<string, { depositPhp: number; consent: string }>;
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
