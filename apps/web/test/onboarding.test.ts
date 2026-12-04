import { describe, expect, it } from 'vitest';
import { allSettled, autoOpen, doneCount, firstOpen, NO_CHOICES, readChoices, setupSteps, showGuideTab, writeChoices, type SetupFacts } from '../src/onboarding';

const fresh: SetupFacts = {
  address: '',
  contact: '',
  region: '',
  logoPath: null,
  pricingSet: false,
  ownSuppliers: 0,
  supplierInvites: 0,
  sharedSuppliers: 4,
  members: 1,
  teamInvites: 0,
  clients: 0,
};

const memStore = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('setup guide for new installer companies', () => {
  it('a new company starts with nothing done, in the order details, logo, prices, suppliers, team, client', () => {
    const s = setupSteps(fresh);
    expect(s.map((x) => x.id)).toEqual(['details', 'logo', 'prices', 'suppliers', 'team', 'client']);
    expect(doneCount(s)).toBe(0);
    expect(firstOpen(s)).toBe('details');
    expect(s.filter((x) => x.optional).map((x) => x.id)).toEqual(['logo', 'suppliers', 'team']);
  });

  it('each step is done from the company data itself', () => {
    const s = setupSteps({
      ...fresh,
      address: 'Quezon City',
      contact: '0917 123 4567',
      region: 'NCR',
      logoPath: 'c1/logo-1.png',
      pricingSet: true,
      supplierInvites: 1,
      teamInvites: 1,
      clients: 1,
    });
    expect(s.every((x) => x.done)).toBe(true);
    expect(allSettled(s)).toBe(true);
  });

  it('details need address, contact and region; blanks do not count', () => {
    expect(setupSteps({ ...fresh, address: 'QC', contact: '  ', region: 'NCR' })[0]!.done).toBe(false);
    expect(setupSteps({ ...fresh, address: 'QC', contact: '0917', region: '' })[0]!.done).toBe(false);
    expect(setupSteps({ ...fresh, address: 'QC', contact: '0917', region: 'NCR' })[0]!.done).toBe(true);
  });

  it('prices are done once the quote pricing build-up is saved', () => {
    const prices = (f: Partial<SetupFacts>) => setupSteps({ ...fresh, ...f }).find((x) => x.id === 'prices')!;
    expect(prices({}).done).toBe(false);
    expect(prices({ pricingSet: true }).done).toBe(true);
    expect(prices({}).optional).toBe(false);
  });

  it('suppliers count when the company invited or typed in its own, not for the shared list alone', () => {
    const sup = (f: Partial<SetupFacts>) => setupSteps({ ...fresh, ...f }).find((x) => x.id === 'suppliers')!.done;
    expect(sup({ sharedSuppliers: 10 })).toBe(false);
    expect(sup({ ownSuppliers: 1 })).toBe(true);
    expect(sup({ supplierInvites: 1 })).toBe(true);
  });

  it('the team counts with a second member or an open invite', () => {
    const team = (f: Partial<SetupFacts>) => setupSteps({ ...fresh, ...f }).find((x) => x.id === 'team')!.done;
    expect(team({})).toBe(false);
    expect(team({ members: 2 })).toBe(true);
    expect(team({ teamInvites: 1 })).toBe(true);
  });

  it('skipped optional steps count as settled and the guide moves on', () => {
    const done = { ...fresh, address: 'QC', contact: '0917', region: 'NCR', pricingSet: true, clients: 1 };
    const s = setupSteps(done, { skipped: ['logo', 'suppliers', 'team'], hidden: false });
    expect(s.find((x) => x.id === 'logo')!.skipped).toBe(true);
    expect(allSettled(s)).toBe(true);
    // A step done after skipping shows as done, not skipped.
    expect(setupSteps({ ...done, logoPath: 'x.png' }, { skipped: ['logo'], hidden: false })[1]).toMatchObject({ done: true, skipped: false });
  });

  it('opens by itself only for an owner with no clients who has not closed it', () => {
    expect(autoOpen(true, { clients: 0 }, NO_CHOICES)).toBe(true);
    expect(autoOpen(false, { clients: 0 }, NO_CHOICES)).toBe(false);
    expect(autoOpen(true, { clients: 3 }, NO_CHOICES)).toBe(false);
    expect(autoOpen(true, { clients: 0 }, { skipped: [], hidden: true })).toBe(false);
  });

  it('the Get started tab shows for owners until everything is settled or the guide is closed', () => {
    const s = setupSteps(fresh);
    expect(showGuideTab(true, s, NO_CHOICES)).toBe(true);
    expect(showGuideTab(false, s, NO_CHOICES)).toBe(false);
    expect(showGuideTab(true, null, NO_CHOICES)).toBe(false);
    expect(showGuideTab(true, s, { skipped: [], hidden: true })).toBe(false);
  });

  it('skips and closing are kept per company on the device; bad data reads as nothing chosen', () => {
    const st = memStore();
    writeChoices('c1', { skipped: ['team'], hidden: true }, st);
    expect(readChoices('c1', st)).toEqual({ skipped: ['team'], hidden: true });
    expect(readChoices('c2', st)).toEqual(NO_CHOICES);
    st.setItem('armino4.setup.c3', '{not json');
    expect(readChoices('c3', st)).toEqual(NO_CHOICES);
    st.setItem('armino4.setup.c4', JSON.stringify({ skipped: ['team', 'bogus'], hidden: 'yes' }));
    expect(readChoices('c4', st)).toEqual({ skipped: ['team'], hidden: false });
    expect(readChoices('c1', null)).toEqual(NO_CHOICES);
  });
});
