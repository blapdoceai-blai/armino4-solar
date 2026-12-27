import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { proposalToken } from './proposal/view';
import { portalToken } from './portal/view';
import { legalPage } from './legal/content';
import { isUnsubscribePage } from './legal/unsubscribe';
import { openedFromIcon } from './install';
import { Landing } from './landing/Landing';
import { showLandingFirst } from './landing/first-paint';
import './styles.css';

// Each page loads only its own code. The public landing page used to wait for the whole workspace
// (about 420 KB zipped) before showing anything, a blank screen for seconds on phone data from a Facebook ad.
const App = lazy(() => import('./App').then((m) => ({ default: m.App })));
const ProposalPage = lazy(() => import('./proposal/ProposalPage').then((m) => ({ default: m.ProposalPage })));
const PortalPage = lazy(() => import('./portal/PortalPage').then((m) => ({ default: m.PortalPage })));
const LegalPage = lazy(() => import('./legal/LegalPage').then((m) => ({ default: m.LegalPage })));
const UnsubscribePage = lazy(() => import('./legal/UnsubscribePage').then((m) => ({ default: m.UnsubscribePage })));

// /p/<token> is the client's proposal link and /c/<token> the client portal: no sign-in, no workspace.
const token = proposalToken(window.location.pathname, window.location.search);
const portal = token ? null : portalToken(window.location.pathname, window.location.search);
// /terms and /privacy are public pages, readable signed in or not.
const legal = token || portal ? null : legalPage(window.location.pathname);
const unsubscribe = isUnsubscribePage(window.location.pathname);

// The web app manifest opens the installer workspace at /. A client who adds their proposal or portal
// link to the home screen should get that link back, so those pages drop the manifest.
if (token || portal) document.querySelector('link[rel="manifest"]')?.remove();

// Opened from the app icon while signed out (an iPhone keeps the icon's sign-in apart from Safari's, so the
// first time is always signed out): go to Sign in, not the public page that sells the app.
if (
  openedFromIcon() &&
  showLandingFirst({
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
    storageKeys: storageKeys(),
  })
)
  window.history.replaceState(null, '', '/signin');

const loading = <div className="center muted">Loading…</div>;

/**
 * Signed-out visitor at /: show the landing page straight away, and fetch the workspace in the background
 * so Start free and Sign in open at once. Everyone else goes to the workspace (AuthGate decides as before).
 */
function Root() {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const landing = showLandingFirst({
    pathname: path,
    search: window.location.search,
    hash: window.location.hash,
    supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
    storageKeys: storageKeys(),
  });
  useEffect(() => {
    if (!landing) return;
    const t = window.setTimeout(() => void import('./App'), 1500);
    return () => window.clearTimeout(t);
  }, [landing]);
  if (landing) return <Landing />;
  return (
    <Suspense fallback={loading}>
      <App />
    </Suspense>
  );
}

function storageKeys(): string[] {
  try {
    return Object.keys(window.localStorage);
  } catch {
    return [];
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={loading}>
      {token ? <ProposalPage token={token} /> : portal ? <PortalPage token={portal} /> : legal ? <LegalPage kind={legal} /> : unsubscribe ? <UnsubscribePage /> : <Root />}
    </Suspense>
  </StrictMode>,
);
