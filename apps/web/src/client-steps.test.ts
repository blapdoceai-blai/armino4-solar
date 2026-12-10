import { describe, expect, it } from 'vitest';
import { clientSteps, nextStep, type ClientFacts } from './client-steps';

const fresh: ClientFacts = {
  hasUsage: false,
  hasSurfaces: false,
  saved: false,
  everSaved: false,
  blocked: false,
  selectedOption: 'Best',
  listOpen: false,
  quotesSpent: false,
  quoteMade: false,
  linkSent: false,
};

const next = (f: Partial<ClientFacts>, seen = {}) => nextStep(clientSteps({ ...fresh, ...f }, seen));

describe('client next-step guide', () => {
  it('starts with the bill, then the roof (Billy: after Add this bill, what is next?)', () => {
    expect(next({})?.id).toBe('usage');
    expect(next({ hasUsage: true })?.id).toBe('roof');
    expect(next({ hasUsage: true })?.action).toEqual({ kind: 'go', tab: 'setup', anchor: 'step-roof' });
  });

  it('asks to save once the roof is in, and again after changes', () => {
    const s = next({ hasUsage: true, hasSurfaces: true });
    expect(s?.id).toBe('save');
    expect(s?.button).toBe('Save the design');
    expect(next({ hasUsage: true, hasSurfaces: true, everSaved: true })?.button).toBe('Save the changes');
  });

  it('then option, checks, list, quote and link', () => {
    const base = { hasUsage: true, hasSurfaces: true, saved: true, everSaved: true };
    expect(next(base)?.id).toBe('option');
    expect(next(base, { option: true })?.id).toBe('checks');
    expect(next(base, { option: true, checks: true })?.id).toBe('list');
    expect(next({ ...base, listOpen: true }, { option: true, checks: true })?.id).toBe('quote');
    expect(next({ ...base, listOpen: true, quoteMade: true })?.id).toBe('send');
    expect(next({ ...base, listOpen: true, quoteMade: true, linkSent: true })).toBeNull();
  });

  it('red checks stop the guide at the checks step with a plain reason', () => {
    const s = next({ hasUsage: true, hasSurfaces: true, saved: true, blocked: true }, { option: true, checks: true });
    expect(s?.id).toBe('checks');
    expect(s?.stuck).toMatch(/Best has red checks/);
    expect(s?.button).toBe('See the red checks');
  });

  it('no quotes left sends the user to Plan & billing', () => {
    const s = next({ hasUsage: true, hasSurfaces: true, saved: true, quotesSpent: true }, { option: true, checks: true });
    expect(s?.id).toBe('list');
    expect(s?.action).toEqual({ kind: 'go', tab: 'billing' });
  });

  it('a client quoted on another device counts the earlier steps as done', () => {
    const steps = clientSteps({ ...fresh, hasUsage: true, hasSurfaces: true, saved: true, listOpen: true, quoteMade: true }, {});
    expect(steps.filter((s) => s.done).map((s) => s.id)).toEqual(['usage', 'roof', 'save', 'option', 'checks', 'list', 'quote']);
  });
});
