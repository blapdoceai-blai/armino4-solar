import { useEffect, useState, type ReactNode } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { getProfile, startCompany, type Profile } from './api';

/** Sign-in, then (first time) start a company. Renders children with the signed-in profile. */
export function AuthGate({ db, children }: { db: SupabaseClient; children: (profile: Profile, signOut: () => void) => ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = db.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, [db]);

  useEffect(() => {
    if (!session) {
      setProfile(session === null ? null : undefined);
      return;
    }
    setProfile(undefined);
    getProfile(db)
      .then(setProfile)
      .catch((e: Error) => setErr(e.message));
  }, [db, session]);

  const signOut = () => void db.auth.signOut();

  if (session === undefined || (session && profile === undefined && !err)) return <div className="center muted">Loading…</div>;
  if (!session) return <SignIn db={db} />;
  if (err) return <div className="center banner fail">{err}</div>;
  if (!profile) return <StartCompany db={db} onDone={() => getProfile(db).then(setProfile)} signOut={signOut} />;
  return <>{children(profile, signOut)}</>;
}

function SignIn({ db }: { db: SupabaseClient }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setMsg(null);
    const r = mode === 'in' ? await db.auth.signInWithPassword({ email, password }) : await db.auth.signUp({ email, password });
    setBusy(false);
    if (r.error) setMsg({ ok: false, text: r.error.message });
    else if (mode === 'up' && !r.data.session) setMsg({ ok: true, text: 'Check your email to confirm the account, then sign in.' });
  };
  return (
    <div className="auth card">
      <h1>ARMINO4 Solar Edition</h1>
      <p className="muted">{mode === 'in' ? 'Sign in to your company workspace.' : 'Create an account.'}</p>
      <label>
        Email
        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        Password
        <input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
      <button className="primary" disabled={busy || !email || password.length < 8} onClick={submit}>
        {mode === 'in' ? 'Sign in' : 'Create account'}
      </button>
      <button className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
        {mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}
      </button>
    </div>
  );
}

function StartCompany({ db, onDone, signOut }: { db: SupabaseClient; onDone: () => void; signOut: () => void }) {
  const [name, setName] = useState('');
  const [fullName, setFullName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="auth card">
      <h2>Set up your company</h2>
      <p className="muted">You will be the owner. Colleagues you add later share its clients, designs and prices.</p>
      <label>
        Company name
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Your name
        <input value={fullName} onChange={(e) => setFullName(e.target.value)} />
      </label>
      {err && <div className="banner fail">{err}</div>}
      <button
        className="primary"
        disabled={name.trim().length < 2}
        onClick={() =>
          startCompany(db, name, fullName)
            .then(onDone)
            .catch((e: Error) => setErr(e.message))
        }
      >
        Create company
      </button>
      <button className="link" onClick={signOut}>
        Sign out
      </button>
    </div>
  );
}
