/** Online proposals: staff reads go to the tables (RLS); every write goes through the `proposal` function. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { publicOrigin } from './public-url';
import type { PublicProposal } from '../proposal/view';

async function call<T>(db: SupabaseClient, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.functions.invoke('proposal', { body });
  if (error) {
    let msg = error.message;
    try {
      const b = await (error as { context?: Response }).context?.json();
      if (b?.error) msg = b.error as string;
    } catch {
      /* keep the generic message */
    }
    if (/Failed to send a request|not found/i.test(msg) && !/proposal|quote/i.test(msg))
      msg = `${msg}. Is the "proposal" function deployed (Verify JWT off)?`;
    throw new Error(msg);
  }
  return data as T;
}

export interface ProposalRow {
  id: string;
  quoteId: string;
  quoteNo: string;
  token: string;
  status: 'open' | 'accepted' | 'paid' | 'withdrawn';
  depositPct: number;
  expiresOn: string;
  createdAt: string;
  firstViewedAt: string | null;
  viewCount: number;
  acceptedOption: string | null;
  acceptedTotalPhp: number | null;
  depositPhp: number | null;
  signerName: string | null;
  signerEmail: string | null;
  signedAt: string | null;
  signaturePath: string | null;
  checkoutId: string | null;
  paidAt: string | null;
  paidAmountPhp: number | null;
  paidMethod: string | null;
}

const num = (x: unknown) => (x == null ? null : Number(x));

export async function listProposals(db: SupabaseClient, clientId: string): Promise<ProposalRow[]> {
  const { data, error } = await db
    .from('proposals')
    .select(
      'id, quote_id, token, content, status, deposit_pct, expires_on, created_at, first_viewed_at, view_count, accepted_option, accepted_total_php, deposit_php, signer_name, signer_email, signed_at, signature_path, checkout_id, paid_at, paid_amount_php, paid_method',
    )
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });
  if (error) {
    // Before migration 26 is applied the table is missing; the Quote screen still works.
    if (/proposals/.test(error.message) && /does not exist|schema cache/.test(error.message)) return [];
    throw new Error(error.message);
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    quoteId: r.quote_id,
    quoteNo: (r.content as { quoteNo?: string })?.quoteNo ?? '',
    token: r.token,
    status: r.status,
    depositPct: Number(r.deposit_pct),
    expiresOn: r.expires_on,
    createdAt: r.created_at,
    firstViewedAt: r.first_viewed_at,
    viewCount: r.view_count,
    acceptedOption: r.accepted_option,
    acceptedTotalPhp: num(r.accepted_total_php),
    depositPhp: num(r.deposit_php),
    signerName: r.signer_name,
    signerEmail: r.signer_email,
    signedAt: r.signed_at,
    signaturePath: r.signature_path,
    checkoutId: r.checkout_id,
    paidAt: r.paid_at,
    paidAmountPhp: num(r.paid_amount_php),
    paidMethod: r.paid_method,
  }));
}

export const proposalUrl = (token: string) => `${publicOrigin()}/p/${token}`;

export const createProposal = (db: SupabaseClient, quoteId: string, depositPct: number) =>
  call<{ proposal_id: string; token: string }>(db, { action: 'create', quote_id: quoteId, deposit_pct: depositPct });
export const withdrawProposal = (db: SupabaseClient, id: string) => call<{ ok: true }>(db, { action: 'withdraw', proposal_id: id });
export const checkPayment = (db: SupabaseClient, id: string) => call<{ status: string; note?: string }>(db, { action: 'check_payment', proposal_id: id });
export const markPaid = (db: SupabaseClient, id: string, amountPhp: number, note: string) =>
  call<{ ok: true }>(db, { action: 'mark_paid', proposal_id: id, amount_php: amountPhp, note });

export interface PaymentSettings {
  connected: boolean;
  livemode: boolean;
  hint: string | null;
  /** Migration 40: PayMongo tells the app the moment a deposit is paid (webhook in the installer's account). */
  webhook?: boolean;
  webhook_error?: string | null;
}
export const paymentSettings = (db: SupabaseClient) => call<PaymentSettings>(db, { action: 'payment_settings' });
export const savePaymongoKey = (db: SupabaseClient, key: string | null) => call<PaymentSettings>(db, { action: 'save_key', paymongo_secret_key: key });
export const connectWebhook = (db: SupabaseClient) => call<PaymentSettings>(db, { action: 'connect_webhook' });

export async function getDepositSettings(db: SupabaseClient, companyId: string): Promise<{ depositPct: number; instructions: string }> {
  const { data, error } = await db.from('companies').select('deposit_pct, payment_instructions').eq('id', companyId).maybeSingle();
  if (error) {
    if (/deposit_pct/.test(error.message)) return { depositPct: 0.3, instructions: '' }; // before migration 26
    throw new Error(error.message);
  }
  return { depositPct: Number(data?.deposit_pct ?? 0.3), instructions: (data?.payment_instructions as string | null) ?? '' };
}

/** Owner only (companies_update policy); false when RLS let nothing through. */
export async function saveDepositSettings(db: SupabaseClient, companyId: string, depositPct: number, instructions: string): Promise<boolean> {
  const { data, error } = await db
    .from('companies')
    .update({ deposit_pct: depositPct, payment_instructions: instructions.trim() || null })
    .eq('id', companyId)
    .select('id');
  if (error) throw new Error(error.message);
  return !!data?.length;
}

export async function signatureUrl(db: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await db.storage.from('proposal-signatures').createSignedUrl(path, 600);
  if (error || !data) throw new Error(error?.message ?? 'Could not open the signature');
  return data.signedUrl;
}

// ---------------------------------------------------------------- public page (no sign-in)

export const viewProposal = (db: SupabaseClient, token: string) => call<PublicProposal>(db, { action: 'view', token });
export const acceptProposal = (
  db: SupabaseClient,
  token: string,
  f: { option: string; name: string; email: string; signature: string; consentText: string },
) => call<PublicProposal>(db, { action: 'accept', token, option: f.option, name: f.name, email: f.email, agree: true, signature: f.signature, consent_text: f.consentText });
export const payDeposit = (db: SupabaseClient, token: string) => call<{ checkout_url?: string } & Partial<PublicProposal>>(db, { action: 'pay', token });

/** Doc 08 §7: the client's Save proposal / Book site visit buttons. */
export const sendProposalRequest = (
  db: SupabaseClient,
  token: string,
  kind: 'save' | 'book',
  f: { name: string; mobile: string; email: string; date: string; time: string; note: string },
) => call<{ ok: true }>(db, { action: kind, token, name: f.name, mobile: f.mobile, email: f.email, date: f.date, time: f.time, note: f.note });

// ---------------------------------------------------------------- doc 08 settings and client requests (migration 48)

/** engine ProposalSettings, as the installer edits it (fractions, not %). */
export interface ProposalPageSettings {
  escalation: number;
  netMeteringWaitMonths: number;
  fixedChargesPhp: number;
  degradation: number;
  netMetering: boolean;
  exportCreditPhpPerKwh?: number;
  loadProfile: 'residential' | 'home-office' | 'commercial-daytime';
  financing: { downPct: number; months: number; annualRate: number } | null;
  batteryReplacementYear: number;
  omPhpPerYear: number;
  /** 6 Dec 2026: true = the client sees the amount of each price line; false/absent = total only. */
  showPriceBreakdown?: boolean;
}

export interface ServiceTermsRow {
  workmanship_yr?: number;
  response_hr?: number;
  onsite_hr?: number;
  monitoring?: boolean;
  coverage?: string;
}

/** Company defaults (missing before migration 48: empty). */
export async function getProposalPageDefaults(db: SupabaseClient, companyId: string): Promise<{ defaults: Partial<ProposalPageSettings>; service: ServiceTermsRow; ready: boolean }> {
  const { data, error } = await db.from('companies').select('proposal_defaults, service_terms').eq('id', companyId).maybeSingle();
  if (error) {
    if (/proposal_defaults|service_terms/.test(error.message)) return { defaults: {}, service: {}, ready: false };
    throw new Error(error.message);
  }
  return { defaults: (data?.proposal_defaults ?? {}) as Partial<ProposalPageSettings>, service: (data?.service_terms ?? {}) as ServiceTermsRow, ready: true };
}

/** Owner only; false when RLS let nothing through. */
export async function saveProposalPageDefaults(db: SupabaseClient, companyId: string, patch: { proposal_defaults?: Partial<ProposalPageSettings>; service_terms?: ServiceTermsRow }): Promise<boolean> {
  const { data, error } = await db.from('companies').update(patch).eq('id', companyId).select('id');
  if (error) throw new Error(error.message);
  return !!data?.length;
}

export const createProposalWithSettings = (db: SupabaseClient, quoteId: string, depositPct: number, settings: ProposalPageSettings) =>
  call<{ proposal_id: string; token: string; replaced?: number }>(db, { action: 'create', quote_id: quoteId, deposit_pct: depositPct, settings });

export interface ProposalRequestRow {
  id: string;
  proposalId: string;
  kind: 'save' | 'visit';
  name: string | null;
  mobile: string | null;
  email: string | null;
  preferredDate: string | null;
  preferredTime: string | null;
  note: string | null;
  status: 'new' | 'done' | 'cancelled';
  createdAt: string;
}

export async function listProposalRequests(db: SupabaseClient, proposalIds: string[]): Promise<ProposalRequestRow[]> {
  if (!proposalIds.length) return [];
  const { data, error } = await db
    .from('proposal_requests')
    .select('id, proposal_id, kind, name, mobile, email, preferred_date, preferred_time, note, status, created_at')
    .in('proposal_id', proposalIds)
    .order('created_at', { ascending: false });
  if (error) {
    if (/proposal_requests/.test(error.message)) return []; // before migration 48
    throw new Error(error.message);
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    proposalId: r.proposal_id,
    kind: r.kind,
    name: r.name,
    mobile: r.mobile,
    email: r.email,
    preferredDate: r.preferred_date,
    preferredTime: r.preferred_time,
    note: r.note,
    status: r.status,
    createdAt: r.created_at,
  }));
}

export async function setProposalRequestStatus(db: SupabaseClient, id: string, status: 'new' | 'done' | 'cancelled') {
  const { error } = await db.from('proposal_requests').update({ status }).eq('id', id);
  if (error) throw new Error(error.message);
}
