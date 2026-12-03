import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { listBills, type Bill } from './bills';

/** One copy of a client's bills, shared by the bills card and Sizing so the two cannot disagree. */
export interface BillsState {
  bills: Bill[];
  /** True once the first load finished (Sizing shows nothing about bills before then). */
  loaded: boolean;
  error: string | null;
  reload: () => void;
  /** Months in the average: 12, 6 or 3. */
  months: number;
  setMonths: (n: number) => void;
}

export function useBills(db: SupabaseClient | null, clientId: string | null): BillsState {
  const [bills, setBills] = useState<Bill[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [months, setMonths] = useState(12);
  const reload = useCallback(() => {
    if (!db || !clientId) return;
    listBills(db, clientId)
      .then((b) => {
        setBills(b);
        setError(null);
        setLoaded(true);
      })
      .catch((e: Error) => setError(e.message));
  }, [db, clientId]);
  useEffect(() => {
    setBills([]);
    setLoaded(false);
    setMonths(12);
    reload();
  }, [reload]);
  return { bills, loaded, error, reload, months, setMonths };
}
