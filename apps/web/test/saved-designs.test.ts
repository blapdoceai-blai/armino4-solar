import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingFunction, savedDesigns } from '../src/cloud/api';

/** Records which read was used and replays rows through eq/neq/order like PostgREST. */
function fakeDb(opts: { rpcError?: { code: string; message: string } | null; rows: Record<string, unknown>[] }) {
  const used: string[] = [];
  const builder = (rows: Record<string, unknown>[], error: unknown = null) => {
    const q: any = {
      select: () => q,
      eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), q),
      neq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] !== v)), q),
      order: () => q,
      then: (res: (x: unknown) => unknown) => res(error ? { data: null, error } : { data: rows, error: null }),
    };
    return q;
  };
  const db = {
    rpc: (fn: string) => (used.push(`rpc:${fn}`), builder(opts.rows, opts.rpcError ?? null)),
    from: (t: string) => (used.push(`from:${t}`), builder(opts.rows)),
  } as unknown as SupabaseClient;
  return { db, used };
}

const rows = [
  { id: 'd1', client_id: 'c1', site_id: 's1', status: 'draft', option_label: 'Better', assumptions: {}, results: { offset: 1 }, created_at: '2026-12-05' },
  { id: 'd2', client_id: 'c1', site_id: 's1', status: 'archived', option_label: 'Good', assumptions: {}, results: null, created_at: '2026-12-04' },
];

describe('saved designs are read through client_designs (crew get no pesos)', () => {
  it('uses the database function, not the designs table', async () => {
    const { db, used } = fakeDb({ rows });
    const out = await savedDesigns(db, 'c1', 's1');
    expect(out.map((d) => d.id)).toEqual(['d1']);
    expect(used).toEqual(['rpc:client_designs']);
  });
  it('falls back to the table while migration 66 is not on the database yet', async () => {
    const { db, used } = fakeDb({ rows, rpcError: { code: 'PGRST202', message: 'Could not find the function public.client_designs' } });
    expect((await savedDesigns(db, 'c1', 's1')).map((d) => d.id)).toEqual(['d1']);
    expect(used).toEqual(['rpc:client_designs', 'from:designs']);
  });
  it('any other error is shown, not hidden by the fallback', async () => {
    const { db } = fakeDb({ rows, rpcError: { code: '42501', message: 'permission denied' } });
    await expect(savedDesigns(db, 'c1', 's1')).rejects.toThrow('permission denied');
  });
  it('knows a missing function', () => {
    expect(isMissingFunction({ code: '42883', message: '' })).toBe(true);
    expect(isMissingFunction({ code: '42501', message: 'denied' })).toBe(false);
    expect(isMissingFunction(null)).toBe(false);
  });
});
