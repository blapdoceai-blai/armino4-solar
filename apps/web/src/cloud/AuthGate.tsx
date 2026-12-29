import { useEffect, useState, type ReactNode } from 'react';
import { ThemeSwitch } from '../ThemeSwitch';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { getProfile, startCompany, type Profile } from './api';
import { acceptInvite, myInvites, REGION_REQUIRED, roleName, saveRegion, type MyInvite } from './company';
import { Landing } from '../landing/Landing';
import { authPage, inPageLink } from '../landing/route';
import { mySupplier, pendingSupplierToken, rememberSupplierToken, supplierToken, type MySupplier } from './suppliers';
import { SupplierApp, SupplierRegister } from '../supplier/SupplierApp';
import { OpenInBrowserNote } from '../InstallApp';
import { RegionSelect } from '../RegionSelect';
import { emailTypoSuggestion, missingForSubmit, signUpAndSignIn } from './signup';

/** Sign-in, then (first time) start a company. Renders children with the signed-in profile. */
export function AuthGate({ db, children }: { db: SupabaseClient; children: (profile: Profile, signOut: () => void, refresh: () => Promise<void>) => ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [supplier, setSupplier] = useState<MySupplier | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // A supplier link (/supplier/<token>) is kept across sign-up (and the email link, if Supabase still sends one).
  const [supToken, setSupToken] = useState<string | null>(() => {
    const t = supplierToken(window.location.pathname);
    if (t) rememberSupplierToken(t);
    return t ?? pendingSupplierToken();
  });

  // Re-render when Sign in / Start free / About switch the page in place (see goTo).
  const [, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session));
    // Supabase also fires SIGNED_IN when the tab becomes visible again and TOKEN_REFRESHED every
    // hour, each with a new session object. Only a different user (or a sign-out) counts here:
    // otherwise the workspace would unmount, drop unsaved edits and jump back to the client list.
    const { data: sub } = db.auth.onAuthStateChange((_e, s) => setSession((prev) => (sameUser(prev, s) ? prev : s)));
    return () => sub.subscription.unsubscribe();
  }, [db]);

  const userId = session?.user.id ?? (session === null ? null : undefined);
  useEffect(() => {
    if (!userId) {
      setProfile(userId === null ? null : undefined);
      return;
    }
    setProfile(undefined);
    Promise.all([getProfile(db), mySupplier(db)])
      .then(([p, s]) => {
        setSupplier(s);
        setProfile(p);
      })
      .catch((e: Error) => setErr(e.message));
  }, [db, userId]);

  const signOut = () => void db.auth.signOut();

  if (session === undefined || (session && profile === undefined && !err)) return <div className="center muted">Loading…</div>;
  if (!session) {
    const page = authPage(window.location.pathname);
    if (supplierToken(window.location.pathname))
      return <SignIn db={db} initialMode="up" intro="Create an account for your supply company (free), or sign in if you already have one. After you create the account, this invite opens again." />;
    return page ? <SignIn key={page} db={db} initialMode={page === 'signup' ? 'up' : 'in'} /> : <Landing />;
  }
  // Signed in from /signin or /signup: show the workspace at / so a reload stays in the app.
  if (authPage(window.location.pathname)) window.history.replaceState(null, '', '/' + window.location.search + window.location.hash);
  if (err) return <div className="center banner fail">{err}</div>;
  const refresh = () => getProfile(db).then(setProfile);
  const refreshSupplier = () => mySupplier(db).then(setSupplier);
  if (supToken) {
    const dropLink = () => {
      rememberSupplierToken(null);
      window.history.replaceState(null, '', '/');
      setSupToken(null);
    };
    if (profile)
      return (
        <div className="auth card">
          <h2>This is an installer account</h2>
          <p className="muted">
            You opened a supplier link while signed in to {profile.companyName}. Supplier accounts are separate: sign out, then open the link again and sign up with
            the supply company's email.
          </p>
          <button className="primary" onClick={signOut}>
            Sign out
          </button>
          <button className="link" onClick={dropLink}>
            Ignore the link and go to my workspace
          </button>
        </div>
      );
    return (
      <SupplierRegister
        db={db}
        token={supToken}
        isSupplier={!!supplier}
        onDone={() => {
          setSupToken(null);
          void refreshSupplier();
        }}
        signOut={signOut}
      />
    );
  }
  if (!profile && supplier) return <SupplierApp db={db} supplier={supplier} signOut={signOut} refresh={refreshSupplier} />;
  if (!profile) return <StartCompany db={db} onDone={refresh} signOut={signOut} />;
  // Companies made before sign-up asked for it. Only an owner can save it, so the team is not held up.
  if (profile.role === 'owner' && profile.company.needsRegion) return <ChooseRegion db={db} profile={profile} onDone={refresh} signOut={signOut} />;
  return <>{children(profile, signOut, refresh)}</>;
}

/** Same signed-in user: a refreshed token or a tab coming back into view, not a new sign-in. */
export function sameUser(a: Session | null | undefined, b: Session | null | undefined): boolean {
  return !!a && !!b && a.user.id === b.user.id;
}

function SignIn({ db, initialMode = 'in', intro }: { db: SupabaseClient; initialMode?: 'in' | 'up'; intro?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'in' | 'up'>(initialMode);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const submit = async () => {
    // The button stays tappable: a greyed-out button with no reason made new users give up.
    const missing = missingForSubmit(mode, email, password, agreed);
    if (missing) return setMsg({ ok: false, text: missing });
    setBusy(true);
    setMsg(null);
    if (mode === 'in') {
      const r = await db.auth.signInWithPassword({ email: email.trim(), password });
      setBusy(false);
      if (r.error)
        setMsg({
          ok: false,
          text: /not confirmed/i.test(r.error.message) ? 'Open the email we sent you and tap its link once, then tap Sign in again.' : r.error.message,
        });
      return;
    }
    // Create account signs the user in straight away (AuthGate sees the new session and opens the app).
    const r = await signUpAndSignIn(db, email, password);
    setBusy(false);
    if (r.kind === 'error') setMsg({ ok: false, text: r.message });
    else if (r.kind === 'needs-email-link') {
      // Keep the typed email and password in the Sign in form, so after the email link it's one tap.
      setMode('in');
      setMsg({ ok: true, text: 'Account created. Open the email we sent you and tap its link once, then tap Sign in below.' });
    }
  };
  const typo = mode === 'up' ? emailTypoSuggestion(email) : null;
  return (
    <div className="auth card auth-first">
      {/* Create account starts with the two boxes to fill in: everything else is below the button. */}
      {mode === 'in' && (
        <div className="pp-theme">
          <ThemeSwitch />
        </div>
      )}
      <div className="auth-brand">
        <img className="app-logo" src="/icons/app-logo-96.png" width={48} height={48} alt="" />
        <h1>{mode === 'up' ? 'Create your free account' : 'ARMINO4 Solar Edition'}</h1>
      </div>
      <p className="muted">
        {intro ?? (mode === 'in' ? 'Sign in to your company workspace.' : '30 days free with 3 client quotes. No card needed.')}
      </p>
      {mode === 'in' && <OpenInBrowserNote />}
      {!intro && mode === 'in' && (
        <p className="banner pass small">New here? Tap "Create an account" below. Any email works, like anyname@gmail.com, even a made-up one.</p>
      )}
      <label>
        Email
        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {!intro && mode === 'up' && (
        <p className="small muted auth-hint">Any email works, like anyname@gmail.com, even a made-up one. Use a real one if you want reminders and receipts.</p>
      )}
      {typo && (
        <p className="small">
          Did you mean{' '}
          <button className="link" onClick={() => setEmail(typo)}>
            {typo}
          </button>
          ? Reminders and receipts go to this email.
        </p>
      )}
      <label>
        Password
        <input
          type={showPw ? 'text' : 'password'}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void submit()}
        />
      </label>
      <label className="agree">
        <input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} />
        <span>Show password{mode === 'up' ? ' · at least 8 characters' : ''}</span>
      </label>
      {mode === 'up' && (
        <label className="agree">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>
            I agree to the{' '}
            <a href="/terms" target="_blank" rel="noopener">
              Terms of Service
            </a>{' '}
            and have read the{' '}
            <a href="/privacy" target="_blank" rel="noopener">
              Privacy Policy
            </a>
            .
          </span>
        </label>
      )}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
      <button className="primary" disabled={busy} onClick={submit}>
        {busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}
      </button>
      <button
        className="link"
        onClick={() => {
          setMode(mode === 'in' ? 'up' : 'in');
          setMsg(null);
        }}
      >
        {mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}
      </button>
      <a className="small" href="/" onClick={inPageLink}>
        About ARMINO4 Solar Edition
      </a>
    </div>
  );
}

/** One question, once: a company with no region cannot go on until its owner picks one (Billy, 2026-12-27). */
function ChooseRegion({ db, profile, onDone, signOut }: { db: SupabaseClient; profile: Profile; onDone: () => Promise<void>; signOut: () => void }) {
  const [region, setRegion] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await saveRegion(db, profile.companyId, region);
      await onDone();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="auth card">
      <h2>Where do you install?</h2>
      <p className="muted">{profile.companyName} needs a region so your jobs use prices from suppliers that deliver there.</p>
      <label>
        Region
        <RegionSelect value={region} onChange={setRegion} blank="Choose your region" />
      </label>
      {err && <div className="banner fail">{err}</div>}
      <button className="primary" disabled={busy} onClick={save}>
        {busy ? 'Saving…' : 'Continue'}
      </button>
      <button className="link" onClick={signOut}>
        Sign out
      </button>
    </div>
  );
}

function StartCompany({ db, onDone, signOut }: { db: SupabaseClient; onDone: () => void; signOut: () => void }) {
  const [name, setName] = useState('');
  const [fullName, setFullName] = useState('');
  const [region, setRegion] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [invites, setInvites] = useState<MyInvite[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    myInvites(db).then(setInvites);
  }, [db]);
  const join = async (i: MyInvite) => {
    if (fullName.trim().length < 2) return setErr('Type your name first.');
    setBusy(true);
    setErr(null);
    try {
      await acceptInvite(db, i.id, fullName);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const create = async () => {
    // Say what is missing instead of a greyed-out button (same as Create account).
    if (name.trim().length < 2) return setErr('Type your company name.');
    if (!region) return setErr(REGION_REQUIRED);
    setBusy(true);
    setErr(null);
    try {
      await startCompany(db, name, fullName, region);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  if (invites === null) return <div className="center muted">Loading…</div>;
  if (invites.length)
    return (
      <div className="auth card">
        <h2>You're invited</h2>
        <label>
          Your name
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="As your team should see it" />
        </label>
        <div className="invites">
          {invites.map((i) => (
            <button key={i.id} className="primary" disabled={busy || fullName.trim().length < 2} onClick={() => join(i)}>
              Join {i.companyName} as {roleName(i.role).toLowerCase()}
            </button>
          ))}
        </div>
        <p className="muted small">
          {invites[0]!.invitedBy ? `Invited by ${invites[0]!.invitedBy}. ` : ''}You will share the company's clients, designs and prices.
        </p>
        {err && <div className="banner fail">{err}</div>}
        <button className="link" onClick={() => setInvites([])}>
          Start my own company instead
        </button>
        <button className="link" onClick={signOut}>
          Sign out
        </button>
      </div>
    );
  return (
    <div className="auth card">
      <h2>Set up your company</h2>
      <p className="muted">
        You will be the owner. Invite colleagues later from the Company tab. Joining a colleague's company instead? Ask its owner to invite this email, then sign in
        again.
      </p>
      <label>
        Company name
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Your name
        <input value={fullName} onChange={(e) => setFullName(e.target.value)} />
      </label>
      <label>
        Region where you install
        <RegionSelect value={region} onChange={setRegion} blank="Choose your region" />
      </label>
      {err && <div className="banner fail">{err}</div>}
      <button
        className="primary"
        disabled={busy}
        onClick={create}
      >
        Create company
      </button>
      <button className="link" onClick={signOut}>
        Sign out
      </button>
    </div>
  );
}
