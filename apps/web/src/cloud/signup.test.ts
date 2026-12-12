import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { emailTypoSuggestion, missingForSubmit, signUpAndSignIn } from './signup';

const session = { user: { id: 'u1' }, access_token: 't' };
function fakeDb(up: unknown, signIn: unknown) {
  const auth = { signUp: vi.fn().mockResolvedValue(up), signInWithPassword: vi.fn().mockResolvedValue(signIn) };
  return { db: { auth } as unknown as SupabaseClient, auth };
}

describe('signUpAndSignIn', () => {
  it('lands in the app when signUp returns a session (Confirm email off)', async () => {
    const { db, auth } = fakeDb({ data: { session }, error: null }, null);
    expect(await signUpAndSignIn(db, ' a@b.com ', 'password1')).toEqual({ kind: 'signed-in', session });
    expect(auth.signUp.mock.calls[0]?.[0].email).toBe('a@b.com');
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it('signs in with the same details when signUp gives no session', async () => {
    const { db, auth } = fakeDb({ data: { session: null, user: {} }, error: null }, { data: { session }, error: null });
    expect(await signUpAndSignIn(db, 'a@b.com', 'password1')).toEqual({ kind: 'signed-in', session });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.com', password: 'password1' });
  });
  it('reports the email link when Supabase still requires it', async () => {
    const { db } = fakeDb({ data: { session: null, user: {} }, error: null }, { data: { session: null }, error: { message: 'Email not confirmed' } });
    expect(await signUpAndSignIn(db, 'a@b.com', 'password1')).toEqual({ kind: 'needs-email-link' });
  });
  it('signs an existing user in when they press Create account again with the right password', async () => {
    const { db } = fakeDb({ data: { session: null }, error: { message: 'User already registered' } }, { data: { session }, error: null });
    expect(await signUpAndSignIn(db, 'a@b.com', 'password1')).toEqual({ kind: 'signed-in', session });
  });
  it('explains an existing account with a different password', async () => {
    const { db } = fakeDb({ data: { session: null }, error: { message: 'User already registered' } }, { data: { session: null }, error: { message: 'Invalid login credentials' } });
    const r = await signUpAndSignIn(db, 'a@b.com', 'wrongpass');
    expect(r.kind).toBe('error');
    expect(r.kind === 'error' && r.message).toMatch(/already has an account/);
  });
  it('passes other signUp errors through without trying sign-in', async () => {
    const { db, auth } = fakeDb({ data: { session: null }, error: { message: 'Password should be at least 8 characters' } }, null);
    expect(await signUpAndSignIn(db, 'a@b.com', 'short')).toEqual({ kind: 'error', message: 'Password should be at least 8 characters' });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe('emailTypoSuggestion', () => {
  it.each([
    ['juan@gmial.com', 'juan@gmail.com'],
    ['juan@gmail.con', 'juan@gmail.com'],
    ['juan@gmal.com', 'juan@gmail.com'],
    ['Juan@Yaho.com', 'juan@yahoo.com'],
    ['juan@hotmial.com', 'juan@hotmail.com'],
  ])('%s -> %s', (typed, fix) => expect(emailTypoSuggestion(typed)).toBe(fix));
  it.each(['juan@gmail.com', 'sales@blasolar.ph', 'juan@yahoo.com.ph', 'not-an-email', 'ops@armino4solar.com'])('leaves %s alone', (e) =>
    expect(emailTypoSuggestion(e)).toBeNull(),
  );
});

describe('missingForSubmit', () => {
  it('says what is missing instead of greying out the button', () => {
    expect(missingForSubmit('up', '', 'abcd1234', true)).toMatch(/email/);
    expect(missingForSubmit('up', 'juan@gmail', 'abcd1234', true)).toMatch(/email/);
    expect(missingForSubmit('up', 'juan@gmail.com', 'abc', true)).toBe('Make the password at least 8 characters (now 3).');
    expect(missingForSubmit('up', 'juan@gmail.com', 'abcd1234', false)).toMatch(/Tick the box/);
    expect(missingForSubmit('up', ' juan@gmail.com ', 'abcd1234', true)).toBeNull();
  });
  it('sign in only needs an email and a password', () => {
    expect(missingForSubmit('in', 'juan@gmail.com', '', false)).toBe('Type your password.');
    expect(missingForSubmit('in', 'juan@gmail.com', 'short', false)).toBeNull();
  });
});
