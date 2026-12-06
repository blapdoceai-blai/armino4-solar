import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { STORE_BUSY_MESSAGE, isPassingStorageFault, uploadFile } from './cloud/storageUpload';

/** A storage client whose upload answers from a script, one answer per call. */
function fakeDb(answers: ({ message: string; status?: number } | null)[]) {
  const calls: string[] = [];
  const db = {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string) => {
          calls.push(`${bucket}/${path}`);
          const a = answers.shift();
          return a ? { data: null, error: a } : { data: { path }, error: null };
        },
      }),
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}
const noWait = { waitMs: () => 0 };

describe('uploadFile', () => {
  it('uploads once when the store answers', async () => {
    const { db, calls } = fakeDb([null]);
    expect(await uploadFile(db, 'supplier-files', 'a/b.pdf', new Blob(['x']), 'application/pdf', noWait)).toEqual({ error: null });
    expect(calls).toHaveLength(1);
  });

  it('tries again after an HTTP 520 from the gateway', async () => {
    const { db, calls } = fakeDb([{ message: 'HTTP 520 error', status: 520 }, null]);
    expect((await uploadFile(db, 'supplier-files', 'a/b.pdf', new Blob(['x']), 'application/pdf', noWait)).error).toBeNull();
    expect(calls).toHaveLength(2);
  });

  it('counts "already exists" on a retry as uploaded (the first try landed)', async () => {
    const { db } = fakeDb([{ message: 'HTTP 524 error', status: 524 }, { message: 'The resource already exists', status: 409 }]);
    expect((await uploadFile(db, 'b', 'p', new Blob(['x']), 'application/pdf', noWait)).error).toBeNull();
  });

  it('gives a plain message after 3 failed tries', async () => {
    const fault = { message: 'HTTP 520 error', status: 520 };
    const { db, calls } = fakeDb([fault, fault, fault, null]);
    const r = await uploadFile(db, 'b', 'p', new Blob(['x']), 'application/pdf', noWait);
    expect(r.error?.message).toBe(STORE_BUSY_MESSAGE);
    expect(calls).toHaveLength(3);
  });

  it('does not retry a refusal (permission, missing bucket)', async () => {
    const { db, calls } = fakeDb([{ message: 'new row violates row-level security policy', status: 403 }]);
    const r = await uploadFile(db, 'b', 'p', new Blob(['x']), 'application/pdf', noWait);
    expect(r.error?.message).toMatch(/row-level security/);
    expect(calls).toHaveLength(1);
  });

  it('does not treat "already exists" on the first try as uploaded', async () => {
    const { db } = fakeDb([{ message: 'The resource already exists', status: 409 }]);
    expect((await uploadFile(db, 'b', 'p', new Blob(['x']), 'application/pdf', noWait)).error?.status).toBe(409);
  });
});

describe('isPassingStorageFault', () => {
  it('covers gateway and Cloudflare origin errors only', () => {
    for (const s of [502, 503, 504, 520, 521, 522, 523, 524]) expect(isPassingStorageFault(s)).toBe(true);
    for (const s of [400, 401, 403, 404, 409, 413, undefined]) expect(isPassingStorageFault(s)).toBe(false);
  });
});
