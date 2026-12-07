import { PRIVACY_VERSION, TERMS_VERSION } from './content';

/** Kept in the new user's account (auth user metadata): which Terms and Privacy versions they agreed to, and when. */
export function signUpAgreement(now: Date): { terms_version: string; privacy_version: string; terms_accepted_at: string } {
  return { terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION, terms_accepted_at: now.toISOString() };
}
