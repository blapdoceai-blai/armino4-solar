import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readBill, READ_STUCK_MESSAGE, UPLOAD_STUCK_MESSAGE, withTimeout, type ReadStep } from '../src/cloud/bills';
import { inAppBrowser, openInChromeHref } from '../src/in-app-browser';

const MESSENGER =
  'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/486.0.0.53.109;]';
const FACEBOOK =
  'Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.63.82;]';
const CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
const IPHONE_FB = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0]';

describe('in-app browser', () => {
  it('names Messenger, Facebook and passes plain Chrome', () => {
    expect(inAppBrowser(MESSENGER)).toBe('Messenger');
    expect(inAppBrowser(FACEBOOK)).toBe('Facebook');
    expect(inAppBrowser(IPHONE_FB)).toBe('Facebook');
    expect(inAppBrowser(CHROME)).toBeNull();
  });
  it('builds a Chrome link on Android only', () => {
    expect(openInChromeHref(MESSENGER, 'https://armino4solar.com/')).toBe('intent://armino4solar.com/#Intent;scheme=https;package=com.android.chrome;end');
    expect(openInChromeHref(IPHONE_FB, 'https://armino4solar.com/')).toBeNull();
  });
});

const file = () => new File([new Uint8Array(2048)], 'bill.jpg', { type: 'image/jpeg' });
/** A client whose upload and function call can be made to hang or answer. */
const fakeDb = (o: { uploadHangs?: boolean; invokeHangs?: boolean }) =>
  ({
    storage: { from: () => ({ upload: () => (o.uploadHangs ? new Promise(() => {}) : Promise.resolve({ data: {}, error: null })) }) },
    functions: {
      invoke: () =>
        o.invokeHangs
          ? new Promise(() => {})
          : Promise.resolve({ data: { bills: [{ period: '2026-11-01' }], warnings: [], extraction: null }, error: null }),
    },
  }) as unknown as SupabaseClient;

describe('readBill never hangs silently', () => {
  it('reports each step and reads', async () => {
    const steps: ReadStep[] = [];
    const r = await readBill(fakeDb({}), 'co', 'cl', [file()], { onStep: (s) => steps.push(s) });
    expect(steps).toEqual([{ kind: 'upload', index: 1, count: 1, kb: 2 }, { kind: 'read' }]);
    expect(r.saved).toBe(1);
  });
  it('gives up on a stuck upload with a plain message', async () => {
    await expect(readBill(fakeDb({ uploadHangs: true }), 'co', 'cl', [file()], { uploadTimeoutMs: 20 })).rejects.toThrow(UPLOAD_STUCK_MESSAGE);
  });
  it('gives up on a reader that never answers', async () => {
    await expect(readBill(fakeDb({ invokeHangs: true }), 'co', 'cl', [file()], { readTimeoutMs: 1 })).rejects.toThrow(READ_STUCK_MESSAGE);
  });
  it('withTimeout passes a fast answer through', async () => {
    await expect(withTimeout(Promise.resolve(5), 50, 'late')).resolves.toBe(5);
  });
});
