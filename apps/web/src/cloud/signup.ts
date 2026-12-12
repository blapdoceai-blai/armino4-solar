import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { signUpAgreement } from '../legal/agreement';

/**
 * Create account with no email step: the user lands in the app straight away.
 *
 * With Supabase Auth "Confirm email" OFF, signUp already returns a session. If the switch is still
 * ON (or an account with this email exists), we try the same email + password as a sign-in, so the
 * user never has to type them again.
 */
export type SignUpResult =
  | { kind: 'signed-in'; session: Session }
  /** Account made, but Supabase still asks for the email link before sign-in. Keep the typed details. */
  | { kind: 'needs-email-link' }
  | { kind: 'error'; message: string };

export async function signUpAndSignIn(db: SupabaseClient, email: string, password: string, now = new Date()): Promise<SignUpResult> {
  const up = await db.auth.signUp({ email: email.trim(), password, options: { data: signUpAgreement(now) } });
  if (!up.error && up.data.session) return { kind: 'signed-in', session: up.data.session };
  const alreadyRegistered = !!up.error && /already (been )?registered|already exists/i.test(up.error.message);
  if (up.error && !alreadyRegistered) return { kind: 'error', message: up.error.message };
  const r = await db.auth.signInWithPassword({ email: email.trim(), password });
  if (r.data.session) return { kind: 'signed-in', session: r.data.session };
  if (r.error && /not confirmed/i.test(r.error.message)) return { kind: 'needs-email-link' };
  if (alreadyRegistered) return { kind: 'error', message: 'This email already has an account. Tap "Have an account? Sign in" and use its password, or reset it.' };
  return { kind: 'error', message: r.error?.message ?? 'Could not sign in. Try Sign in.' };
}

const COMMON_DOMAINS = ['gmail.com', 'yahoo.com', 'yahoo.com.ph', 'outlook.com', 'hotmail.com', 'icloud.com', 'ymail.com', 'live.com'];

/**
 * With no email check, a typo'd address means reminder and billing emails go nowhere.
 * Suggest the likely address for common mistakes like "gmial.com" or "gmail.con". Null if it looks fine.
 */
export function emailTypoSuggestion(email: string): string | null {
  const m = /^([^@\s]+)@([^@\s]+)$/.exec(email.trim().toLowerCase());
  if (!m) return null;
  const [, user, domain] = m as unknown as [string, string, string];
  if (COMMON_DOMAINS.includes(domain)) return null;
  let best: { d: string; dist: number } | null = null;
  for (const d of COMMON_DOMAINS) {
    const dist = editDistance(domain, d);
    if (dist > 0 && dist <= 2 && (!best || dist < best.dist)) best = { d, dist };
  }
  return best ? `${user}@${best.d}` : null;
}

function editDistance(a: string, b: string): number {
  // Damerau-Levenshtein (adjacent swaps count as 1: "gmial" -> "gmail").
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  return d[a.length]![b.length]!;
}

/** What the user still has to do before Create account / Sign in can go, in plain words. Null when ready. */
export function missingForSubmit(mode: 'in' | 'up', email: string, password: string, agreed: boolean): string | null {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return 'Type your email address, like juan@gmail.com.';
  if (mode === 'in') return password ? null : 'Type your password.';
  if (password.length < 8) return `Make the password at least 8 characters (now ${password.length}).`;
  if (!agreed) return 'Tick the box to agree to the Terms of Service, then tap Create account.';
  return null;
}
