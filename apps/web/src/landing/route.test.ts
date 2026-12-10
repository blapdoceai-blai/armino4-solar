import { describe, expect, it, vi } from 'vitest';
import { authPage, inPageLink } from './route';

describe('authPage', () => {
  it('opens the form on /signin and /signup', () => {
    expect(authPage('/signin')).toBe('signin');
    expect(authPage('/signup/')).toBe('signup');
    expect(authPage('/Login')).toBe('signin');
  });
  it('shows the landing page elsewhere', () => {
    expect(authPage('/')).toBeNull();
    expect(authPage('')).toBeNull();
    expect(authPage('/c/abc')).toBeNull();
    expect(authPage('/signup-now')).toBeNull();
  });
});

describe('inPageLink', () => {
  const ev = (over: Partial<Parameters<typeof inPageLink>[0]> = {}, href = '/signin') => {
    const e = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, prevented: false, preventDefault() { e.prevented = true; }, currentTarget: { getAttribute: () => href }, ...over };
    return e;
  };
  it('switches a plain tap in place', () => {
    const pushed: string[] = [];
    vi.stubGlobal('window', { location: { pathname: '/' }, history: { pushState: (_s: unknown, _t: string, p: string) => pushed.push(p) }, dispatchEvent: () => true, scrollTo: () => {} });
    vi.stubGlobal('PopStateEvent', class { constructor(public type: string) {} });
    const e = ev();
    inPageLink(e);
    expect(e.prevented).toBe(true);
    expect(pushed).toEqual(['/signin']);
    vi.unstubAllGlobals();
  });
  it('leaves Ctrl-click, middle-click and outside links to the browser', () => {
    for (const e of [ev({ ctrlKey: true }), ev({ button: 1 }), ev({}, 'https://example.com/')]) {
      inPageLink(e);
      expect(e.prevented).toBe(false);
    }
  });
});
