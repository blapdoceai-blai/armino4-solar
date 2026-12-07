/**
 * How installers pay ARMINO4 for plans and quote credits.
 *
 * 'manual' (now): our PayMongo account can only take test payments until the business upgrade, so the
 * landing page and Plan & billing ask installers to send the money by GCash or bank transfer, and the
 * ARMINO4 team turns the plan on by hand. 'online': PayMongo checkout (GCash, Maya, QR Ph, card).
 *
 * To switch back after the PayMongo upgrade, set PLAN_PAYMENTS to 'online'. Nothing else changes.
 * Client deposits on proposal links are separate: they always use each installer's own PayMongo key.
 */
export type PlanPaymentMode = 'online' | 'manual';

export const PLAN_PAYMENTS: PlanPaymentMode = 'manual';

/**
 * Where installers send the money in manual mode. Empty values are left out; when every account is
 * empty, the page asks the installer to message us for the details instead.
 */
export const MANUAL_PAYMENT = {
  gcashNumber: '', // e.g. '0917 123 4567'
  gcashName: '', // account name as GCash shows it, e.g. 'B**** A.'
  bankName: '', // e.g. 'BDO'
  bankAccountName: '',
  bankAccountNumber: '',
  /** Where to send the receipt screenshot, besides the Help button. Empty = Help button only. */
  proofContact: '',
};

export interface PayAccount {
  label: string;
  lines: string[];
}

/** The GCash and bank accounts that have details filled in. */
export function manualAccounts(m: typeof MANUAL_PAYMENT = MANUAL_PAYMENT): PayAccount[] {
  const out: PayAccount[] = [];
  if (m.gcashNumber.trim()) out.push({ label: 'GCash', lines: [m.gcashNumber.trim(), m.gcashName.trim()].filter(Boolean) });
  if (m.bankAccountNumber.trim())
    out.push({ label: m.bankName.trim() || 'Bank transfer', lines: [m.bankAccountNumber.trim(), m.bankAccountName.trim()].filter(Boolean) });
  return out;
}

/**
 * Short code the owner writes in the GCash / bank message, so the team can find the company:
 * select id from companies where replace(id::text, '-', '') ilike '1a2b3c4d%';
 */
export function paymentReference(companyId: string): string {
  return `A4-${companyId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

/** Short line for public pages (landing hero, FAQ). */
export function payLaterLine(mode: PlanPaymentMode = PLAN_PAYMENTS): string {
  return mode === 'online' ? 'No card needed. Pay later with GCash, Maya, QR Ph or card.' : 'No card needed. Pay later by GCash or bank transfer.';
}

export function howToPayAnswer(mode: PlanPaymentMode = PLAN_PAYMENTS): string {
  return mode === 'online'
    ? 'GCash, Maya, QR Ph from any banking app, or card, through PayMongo. Plans are prepaid and do not renew by themselves.'
    : 'By GCash or bank transfer. Choose your plan or quote pack in the app under Plan & billing, send the amount shown, then send us the receipt. We turn your plan on once we see the payment. Plans are prepaid and do not renew by themselves.';
}
