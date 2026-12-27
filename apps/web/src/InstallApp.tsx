import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { inAppBrowser, openInChromeHref } from './in-app-browser';
import { askInstall, iconAsked, installState, installWay, markIconAsked, onInstallChange, openedFromIcon, type InstallWay } from './install';

const SITE = 'armino4solar.com';

function useInstall() {
  const state = useSyncExternalStore(onInstallChange, installState);
  const ua = navigator.userAgent;
  const way = installWay({ ua, touchPoints: navigator.maxTouchPoints, offered: state === 'offered' });
  return { state, way, ua };
}

/** /signin on this site: signed-in people go straight to their clients from it, everyone else to the form. */
const signInUrl = () => `${window.location.origin}/signin`;

/** On Sign in and Create account, inside Facebook or Messenger: start in the real browser, where the icon and the sign-in stay. */
export function OpenInBrowserNote() {
  const app = inAppBrowser(navigator.userAgent);
  if (!app) return null;
  const chrome = openInChromeHref(navigator.userAgent, window.location.href);
  return (
    <div className="banner warn small install-note">
      <span>You are inside {app}. {chrome ? 'Open in Chrome first' : 'Open in Safari first'}, so you can find the app again later.</span>
      {chrome ? (
        <a className="btn-link" href={chrome}>
          Open in Chrome
        </a>
      ) : (
        <span>
          Tap ⋯, then "Open in browser". Or open Safari and type <strong>{SITE}</strong>.
        </span>
      )}
    </div>
  );
}

function Steps({ way, ua, email }: { way: InstallWay; ua: string; email: string | null }) {
  const [copied, setCopied] = useState(false);
  const account = email ? <strong>{email}</strong> : 'the same email';
  const list = (...items: ReactNode[]) => (
    <ol className="install-steps">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ol>
  );
  if (way === 'in-app-android' || way === 'in-app-iphone') {
    const app = inAppBrowser(ua);
    const chrome = openInChromeHref(ua, signInUrl());
    return (
      <>
        <p>You are inside {app}, which cannot add an icon. {chrome ? 'Chrome' : 'Safari'} can:</p>
        {list(
          chrome ? (
            <a className="btn-link" href={chrome}>
              Open in Chrome
            </a>
          ) : (
            <>
              Open Safari and type <strong>{SITE}</strong>{' '}
              <button
                type="button"
                className="ghost small"
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(signInUrl())
                    .then(() => setCopied(true))
                    .catch(() => undefined)
                }
              >
                {copied ? 'Copied' : 'Copy the link'}
              </button>
            </>
          ),
          <>Sign in there with {account} and your password.</>,
          <>This step opens again there, to add the icon.</>,
        )}
      </>
    );
  }
  if (way === 'iphone-safari' || way === 'iphone-other')
    return (
      <>
        {list(
          way === 'iphone-safari' ? (
            <>
              Tap <strong>⋯</strong> beside the web address, then <strong>Share</strong>. On an older iPhone, tap the Share button (square with an arrow up).
            </>
          ) : (
            <>
              Tap the <strong>Share</strong> button (square with an arrow up) beside the web address.
            </>
          ),
          <>
            Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
          </>,
          <>Open the new icon and sign in once with {account} and your password.</>,
        )}
      </>
    );
  if (way === 'android-menu')
    return list(
      <>
        Tap the browser menu: <strong>⋮</strong> or <strong>≡</strong>.
      </>,
      <>
        Tap <strong>Add to Home screen</strong> (or Install app).
      </>,
      <>
        Tap <strong>Install</strong> or <strong>Add</strong>.
      </>,
    );
  return null;
}

/**
 * "Put the app on my phone": in the menu on every page, and open by itself once on a phone, because an
 * installer who leaves without the icon has only the Facebook ad to come back through.
 */
export function InstallApp({ db }: { db: SupabaseClient }) {
  const box = useRef<HTMLDialogElement>(null);
  const { state, way, ua } = useInstall();
  const [email, setEmail] = useState<string | null>(null);
  const fromIcon = openedFromIcon();
  const usable = !fromIcon && (way !== 'none' || state === 'installed');
  const phone = way !== 'none' && (/Android|iPhone|iPad|iPod/i.test(ua) || way === 'iphone-safari');

  const show = () => {
    markIconAsked();
    if (box.current && !box.current.open) box.current.showModal();
  };
  useEffect(() => {
    if (usable && phone && !iconAsked()) show();
  }, [usable, phone]);
  useEffect(() => {
    if (usable) void db.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? null));
  }, [db, usable]);

  if (!usable) return null;
  const close = () => box.current?.close();
  return (
    <>
      {state !== 'installed' && (
        <button type="button" className="ghost small howto-open" onClick={show}>
          {phone ? '+ Put the app on my phone' : '+ Put the app on this computer'}
        </button>
      )}
      <dialog
        ref={box}
        className="howto-dialog install-dialog"
        aria-label="Put the app on your phone"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="howto-dialog-in">
          <img src="/icons/icon-192.png" width={72} height={72} alt="ARMINO4 Solar app icon" />
          {state === 'installed' ? (
            <>
              <h2>The icon is on its way</h2>
              <p>Look for ARMINO4 Solar with your other apps. Tap it any time to come back.</p>
              <button type="button" className="primary" onClick={close}>
                Done
              </button>
            </>
          ) : (
            <>
              <h2>{phone ? 'Put the app on your phone' : 'Put the app on this computer'}</h2>
              <p>Next time, open it from its own icon. No need to look for the link.</p>
              {way === 'tap' ? (
                <button type="button" className="primary" onClick={() => void askInstall().catch(() => undefined)}>
                  Add the icon
                </button>
              ) : (
                <Steps way={way} ua={ua} email={email} />
              )}
              <button type="button" className="ghost" onClick={close}>
                {way === 'tap' ? 'Not now' : 'Close'}
              </button>
              <p className="small muted">You can find this again in the ☰ menu.</p>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
