import { describe, expect, it } from 'vitest';
import { authPage } from './route';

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
