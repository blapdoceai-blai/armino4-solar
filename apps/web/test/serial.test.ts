import { describe, expect, it } from 'vitest';
import { serialByKey } from '../src/cloud/serial';
import { sameUser } from '../src/cloud/AuthGate';

describe('serialByKey', () => {
  it('runs saves of the same row in the order asked, so the newer one lands last', async () => {
    const serial = serialByKey();
    const landed: string[] = [];
    const wait = (ms: number, v: string) => () => new Promise<void>((r) => setTimeout(() => (landed.push(v), r()), ms));
    await Promise.all([serial('row1', wait(30, 'old')), serial('row1', wait(1, 'new'))]);
    expect(landed).toEqual(['old', 'new']);
  });
  it('keeps going after a failed save', async () => {
    const serial = serialByKey();
    const a = serial('k', () => Promise.reject(new Error('net')));
    const b = serial('k', () => Promise.resolve(2));
    await expect(a).rejects.toThrow('net');
    await expect(b).resolves.toBe(2);
  });
});

describe('sameUser', () => {
  const s = (id: string) => ({ user: { id } }) as never;
  it('a refreshed token for the same user is not a new sign-in', () => {
    expect(sameUser(s('u1'), s('u1'))).toBe(true);
    expect(sameUser(s('u1'), s('u2'))).toBe(false);
    expect(sameUser(s('u1'), null)).toBe(false);
    expect(sameUser(undefined, s('u1'))).toBe(false);
  });
});
