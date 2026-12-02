import { describe, expect, it } from 'vitest';
import { displayName, inviteMessage, logoProblem, roleName, TEAM_ROLES } from '../src/cloud/company';
import { companyTerms, ratesFromRow, ratesToRow, NO_RATES } from '../src/quote-terms';
import { defaultTerms } from '../src/state';

describe('company setup', () => {
  it('clients see the brand name, or the registered name when it is blank', () => {
    expect(displayName({ name: 'BLA Builders Inc.', brandName: '  ' })).toBe('BLA Builders Inc.');
    expect(displayName({ name: 'BLA Builders Inc.', brandName: 'Sunny Roofs' })).toBe('Sunny Roofs');
  });

  it('logos are PNG or JPG up to 1 MB', () => {
    expect(logoProblem({ type: 'image/png', size: 200_000 })).toBeNull();
    expect(logoProblem({ type: 'image/jpeg', size: 1024 * 1024 })).toBeNull();
    expect(logoProblem({ type: 'image/svg+xml', size: 2000 })).toMatch(/PNG or JPG/);
    expect(logoProblem({ type: 'image/png', size: 1024 * 1024 + 1 })).toMatch(/1 MB/);
  });

  it('invites offer the four team roles, never the client portal role', () => {
    expect(TEAM_ROLES.map((r) => r.id)).toEqual(['owner', 'engineer', 'sales', 'crew']);
    expect(roleName('client')).toBe('Client');
    const m = inviteMessage({ email: 'ana@gmail.com', role: 'engineer' }, 'Sunny Roofs', 'https://armino4-solar.pages.dev');
    expect(m).toContain('join Sunny Roofs');
    expect(m).toContain('as engineer');
    expect(m).toContain('sign up with ana@gmail.com');
    expect(m).toContain('https://armino4-solar.pages.dev');
  });

  it('quote defaults round-trip with the standard prices and start new quotes', () => {
    const r = { ...NO_RATES, laborPct: 0.1, markupPct: 0.25, contingencyPct: 0.03, validityDays: 30, workmanship: '2 years on installation', notes: '50% down' };
    const back = ratesFromRow(ratesToRow(r));
    expect(back).toMatchObject({ laborPct: 0.1, markupPct: 0.25, contingencyPct: 0.03, validityDays: 30, workmanship: '2 years on installation', notes: '50% down' });
    const t = companyTerms(back);
    expect(t).toMatchObject({ markupPct: 0.25, contingencyPct: 0.03, validityDays: 30, notes: '50% down' });
    expect(t.warranties).toEqual({ workmanship: '2 years on installation' });
  });

  it('without company defaults new quotes keep the app defaults; old rows still read', () => {
    expect(companyTerms(null)).toEqual(defaultTerms());
    expect(companyTerms(ratesFromRow({ labor_pct_of_equipment: 0.1 }))).toEqual(defaultTerms());
    expect(ratesToRow(ratesFromRow({ labor_pct_of_equipment: 0.1 }))).not.toHaveProperty('markup_pct');
    expect(ratesFromRow({ markup_pct: 9 }).markupPct).toBeUndefined(); // over 500 % is ignored
  });
});
