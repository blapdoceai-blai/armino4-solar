import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { getCompany, REGION_REQUIRED, saveCompany, saveRegion } from '../src/cloud/company';

type Row = Record<string, unknown>;
/** Companies table with one row; `regionError` fails only the region read. */
function fakeDb(row: Row, opts: { regionError?: boolean; blocked?: boolean } = {}) {
  const updates: Row[] = [];
  const from = () => ({
    select: (cols: string) => ({
      eq: () => ({
        maybeSingle: async () =>
          cols === 'region' && opts.regionError ? { data: null, error: { message: 'Failed to fetch' } } : { data: row, error: null },
      }),
    }),
    update: (u: Row) => ({
      eq: () => ({
        select: async () => {
          if (opts.blocked) return { data: [], error: null };
          updates.push(u);
          return { data: [{ id: 'c1' }], error: null };
        },
      }),
    }),
  });
  return { db: { from } as unknown as SupabaseClient, updates };
}

describe('every company needs a region', () => {
  it('asks only when the region was read and is empty', async () => {
    expect(await getCompany(fakeDb({ name: 'A', region: null }).db, 'c1')).toMatchObject({ region: '', needsRegion: true });
    expect(await getCompany(fakeDb({ name: 'A', region: 'VII' }).db, 'c1')).toMatchObject({ region: 'VII', needsRegion: false });
    // A weak signal must not lock out a company that already has one.
    expect(await getCompany(fakeDb({ name: 'A', region: 'VII' }, { regionError: true }).db, 'c1')).toMatchObject({ needsRegion: false });
  });

  it('company details cannot be saved without a region, and nothing is written', async () => {
    const { db, updates } = fakeDb({ name: 'Sunny Roofs', region: 'NCR' });
    const c = await getCompany(db, 'c1');
    await expect(saveCompany(db, { ...c, region: '' })).rejects.toThrow(REGION_REQUIRED);
    expect(updates).toEqual([]);
    await saveCompany(db, { ...c, region: 'VII' });
    expect(updates.at(-1)).toEqual({ region: 'VII' });
  });

  it('saving the region reports a refused save', async () => {
    await expect(saveRegion(fakeDb({}).db, 'c1', '')).rejects.toThrow(REGION_REQUIRED);
    await expect(saveRegion(fakeDb({}, { blocked: true }).db, 'c1', 'NCR')).rejects.toThrow(/owner/);
  });
});
