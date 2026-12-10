import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { listQuotes } from './api';
import { listProposals } from './proposals';

/** Sent by the Quote screen after quotes or proposal links change. */
export const QUOTES_CHANGED = 'armino4:quotes-changed';

/** Whether a client has a quote PDF and a live proposal link, for the next-step guide. Re-read when `tick` changes. */
export function useClientProgress(db: SupabaseClient | null, clientId: string | null, tick: unknown): { quoteMade: boolean; linkSent: boolean } {
  const [state, setState] = useState({ quoteMade: false, linkSent: false });
  const [bump, setBump] = useState(0);
  useEffect(() => {
    const on = () => setBump((n) => n + 1);
    window.addEventListener(QUOTES_CHANGED, on);
    return () => window.removeEventListener(QUOTES_CHANGED, on);
  }, []);
  useEffect(() => {
    if (!db || !clientId) {
      setState({ quoteMade: false, linkSent: false });
      return;
    }
    let live = true;
    void Promise.all([listQuotes(db, clientId).catch(() => []), listProposals(db, clientId).catch(() => [])]).then(([quotes, links]) => {
      if (live) setState({ quoteMade: quotes.some((q) => !q.draft), linkSent: links.some((l) => l.status !== 'withdrawn') });
    });
    return () => {
      live = false;
    };
  }, [db, clientId, tick, bump]);
  return state;
}
