import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ProposalPage } from './proposal/ProposalPage';
import { proposalToken } from './proposal/view';
import { PortalPage } from './portal/PortalPage';
import { portalToken } from './portal/view';
import { LegalPage } from './legal/LegalPage';
import { legalPage } from './legal/content';
import './styles.css';

// /p/<token> is the client's proposal link and /c/<token> the client portal: no sign-in, no workspace.
const token = proposalToken(window.location.pathname, window.location.search);
const portal = token ? null : portalToken(window.location.pathname, window.location.search);
// /terms and /privacy are public pages, readable signed in or not.
const legal = token || portal ? null : legalPage(window.location.pathname);

// The web app manifest opens the installer workspace at /. A client who adds their proposal or portal
// link to the home screen should get that link back, so those pages drop the manifest.
if (token || portal) document.querySelector('link[rel="manifest"]')?.remove();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {token ? <ProposalPage token={token} /> : portal ? <PortalPage token={portal} /> : legal ? <LegalPage kind={legal} /> : <App />}
  </StrictMode>,
);
