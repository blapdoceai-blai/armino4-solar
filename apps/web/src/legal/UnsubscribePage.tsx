import { useEffect, useState } from 'react';
import { supabase } from '../cloud/supabase';
import { unsubscribeToken } from './unsubscribe';
import '../landing/landing.css';
import './legal.css';

/** /unsubscribe?t=<token> from our emails. A tap is needed: mail scanners open links by themselves. */
export function UnsubscribePage() {
  const token = unsubscribeToken(window.location.search);
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'bad' | 'error'>(token ? 'ask' : 'bad');
  useEffect(() => {
    document.title = 'Unsubscribe · ARMINO4 Solar Edition';
  }, []);
  const go = async () => {
    if (!supabase) return setState('error');
    setState('busy');
    const { data, error } = await supabase.rpc('email_unsubscribe', { p_token: token });
    setState(error ? 'error' : data ? 'done' : 'bad');
  };
  return (
    <div className="landing legal">
      <header className="lp-top">
        <div className="lp-wrap lp-top-row">
          <a className="lp-brand" href="/">
            <img className="app-logo lp-logo" src="/icons/app-logo-96.png" width={36} height={36} alt="" />
            <span>
              ARMINO4 <b>Solar Edition</b>
            </span>
          </a>
        </div>
      </header>
      <main className="lp-wrap lp-narrow lg-main" aria-live="polite">
        {state === 'done' ? (
          <>
            <h1>You are unsubscribed</h1>
            <p>We will not send you news about the app again. Your account still works.</p>
          </>
        ) : state === 'bad' ? (
          <>
            <h1>This link is not complete</h1>
            <p>Please open the Unsubscribe link in the email again.</p>
          </>
        ) : (
          <>
            <h1>Stop emails about the app?</h1>
            <p>We will not send you news about ARMINO4 Solar again. Your account still works.</p>
            {state === 'error' && <p role="alert">That did not go through. Check your internet and tap again.</p>}
            <button type="button" className="lp-btn lp-btn-primary" disabled={state === 'busy'} onClick={() => void go()}>
              {state === 'busy' ? 'Please wait…' : 'Unsubscribe'}
            </button>
          </>
        )}
      </main>
    </div>
  );
}
