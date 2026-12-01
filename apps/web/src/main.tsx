import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ProposalPage } from './proposal/ProposalPage';
import { proposalToken } from './proposal/view';
import { PortalPage } from './portal/PortalPage';
import { portalToken } from './portal/view';
import './styles.css';

// /p/<token> is the client's proposal link and /c/<token> the client portal: no sign-in, no workspace.
const token = proposalToken(window.location.pathname, window.location.search);
const portal = token ? null : portalToken(window.location.pathname, window.location.search);

createRoot(document.getElementById('root')!).render(
  <StrictMode>{token ? <ProposalPage token={token} /> : portal ? <PortalPage token={portal} /> : <App />}</StrictMode>,
);
