import { describe, expect, it } from 'vitest';
import { PRIVACY, TERMS, legalPage, missingOperatorDetails, placeholderParts, TERMS_VERSION } from './content';
import { signUpAgreement } from './agreement';

const allText = (d: typeof TERMS) =>
  [d.title, d.intro, ...d.sections.flatMap((s) => [s.title, ...s.body.flatMap((b) => (typeof b === 'string' ? [b] : b.list))])].join('\n');

describe('legalPage', () => {
  it('opens /terms and /privacy', () => {
    expect(legalPage('/terms')).toBe('terms');
    expect(legalPage('/Privacy/')).toBe('privacy');
    expect(legalPage('/privacy-policy')).toBe('privacy');
    expect(legalPage('/terms-of-service')).toBe('terms');
  });
  it('leaves other paths alone', () => {
    expect(legalPage('/')).toBeNull();
    expect(legalPage('/signup')).toBeNull();
    expect(legalPage('/p/terms')).toBeNull();
  });
});

describe('legal content', () => {
  it('keeps tool and personal names off public pages', () => {
    for (const d of [TERMS, PRIVACY]) {
      const t = allText(d).toLowerCase();
      for (const word of ['claude', 'anthropic', 'openai', 'billy', 'apdo', 'belarmino', 'supabase', 'cloudflare', 'resend']) expect(t).not.toContain(word);
    }
  });
  it('carries the Data Privacy Act essentials', () => {
    const t = allText(PRIVACY);
    expect(t).toContain('10173');
    expect(t).toContain('National Privacy Commission');
    expect(t).toMatch(/72 hours/);
    expect(t).toMatch(/portability/);
    expect(t).toMatch(/Data Protection Officer/);
  });
  it('keeps the PEE sign-and-seal note and plan prices in the terms', () => {
    const t = allText(TERMS);
    expect(t).toContain('must be signed and sealed by a licensed Professional Electrical Engineer (PEE) before permit submission');
    expect(t).toContain('₱250');
    expect(t).toContain('₱1,990');
    expect(t).toContain('30 days');
  });
  it('section ids are unique per page', () => {
    for (const d of [TERMS, PRIVACY]) expect(new Set(d.sections.map((s) => s.id)).size).toBe(d.sections.length);
  });
});

describe('placeholders', () => {
  it('splits out [placeholders] for highlighting', () => {
    expect(placeholderParts('Run by [Name], Manila')).toEqual([
      { text: 'Run by ', placeholder: false },
      { text: '[Name]', placeholder: true },
      { text: ', Manila', placeholder: false },
    ]);
  });
  it('lists the operator details still to fill in', () => {
    expect(Array.isArray(missingOperatorDetails())).toBe(true);
  });
});

describe('signUpAgreement', () => {
  it('records the versions and time agreed', () => {
    const a = signUpAgreement(new Date('2026-12-07T01:00:00Z'));
    expect(a).toEqual({ terms_version: TERMS_VERSION, privacy_version: expect.any(String), terms_accepted_at: '2026-12-07T01:00:00.000Z' });
  });
});
