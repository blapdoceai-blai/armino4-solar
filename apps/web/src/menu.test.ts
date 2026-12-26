import { describe, expect, it } from 'vitest';
import { splitMenu } from './menu';

const tabs = ['start', 'clients', 'sales', 'survey', 'setup', 'sizing', 'checks', 'bom', 'quote', 'schematic', 'permits', 'company'].map((id) => ({ id }));
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe('short menu', () => {
  it('shows the six main pages with a client open, the rest under More', () => {
    const m = splitMenu(tabs, { clientOpen: true, crew: false });
    expect(ids(m.main)).toEqual(['clients', 'setup', 'sizing', 'checks', 'bom', 'quote']);
    expect(ids(m.more)).toEqual(['start', 'sales', 'survey', 'schematic', 'permits', 'company']);
  });
  it('loses no page', () => {
    for (const clientOpen of [true, false]) {
      const m = splitMenu(tabs, { clientOpen, crew: false });
      expect([...ids(m.main), ...ids(m.more)].sort()).toEqual(ids(tabs).sort());
    }
  });
  it('keeps Get started in view until a client is open', () => {
    expect(ids(splitMenu(tabs.slice(0, 3), { clientOpen: false, crew: false }).main)).toEqual(['start', 'clients']);
  });
  it('folds nothing for crew', () => {
    expect(splitMenu(tabs, { clientOpen: true, crew: true }).more).toEqual([]);
  });
});
