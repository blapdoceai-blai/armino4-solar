import { describe, expect, it } from 'vitest';
import { showLandingFirst } from './first-paint';

const base = { pathname: '/', search: '', hash: '', supabaseUrl: 'https://x.supabase.co', storageKeys: [] as string[] };

describe('showLandingFirst', () => {
  it('shows the landing page at once to a signed-out visitor at /', () => {
    expect(showLandingFirst(base)).toBe(true);
    expect(showLandingFirst({ ...base, storageKeys: ['armino4-theme', 'armino4-text'] })).toBe(true);
    expect(showLandingFirst({ ...base, search: '?fbclid=abc123' })).toBe(true);
  });
  it('loads the workspace for a saved sign-in', () => {
    expect(showLandingFirst({ ...base, storageKeys: ['sb-bokdjlmxujjpswlambqj-auth-token'] })).toBe(false);
  });
  it('loads the workspace for sign-in and email links coming back', () => {
    expect(showLandingFirst({ ...base, hash: '#access_token=a&refresh_token=b' })).toBe(false);
    expect(showLandingFirst({ ...base, search: '?code=abc' })).toBe(false);
    expect(showLandingFirst({ ...base, hash: '#error=access_denied&error_description=expired' })).toBe(false);
  });
  it('loads the workspace for other pages and the local preview', () => {
    expect(showLandingFirst({ ...base, pathname: '/signup' })).toBe(false);
    expect(showLandingFirst({ ...base, pathname: '/supplier/abc' })).toBe(false);
    expect(showLandingFirst({ ...base, supabaseUrl: undefined })).toBe(false);
  });
});
