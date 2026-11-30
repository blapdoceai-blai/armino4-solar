import { describe, expect, it } from 'vitest';
import { draftChoice, inputsKey } from '../src/cloud/api';
import { referenceProject, type ProjectState } from '../src/state';

const withMax = (n: number): ProjectState => {
  const p = referenceProject();
  return { ...p, surfaces: [{ ...p.surfaces[0]!, maxPanels: n }] };
};
const link = (p: ProjectState) => ({ clientId: 'c', siteId: 's', designIds: {}, savedInputs: inputsKey(p) });

describe('opening a client with an unsaved draft on this device', () => {
  const saved4 = withMax(4);
  it('keeps this device\'s edits when nobody saved since', () => {
    const draft = { ...withMax(10), cloud: link(saved4) };
    expect(draftChoice(draft, inputsKey(saved4))).toEqual({ useDraft: true, dropped: false });
  });
  it('a newer save from another device wins over an old draft', () => {
    const draft = { ...withMax(4), surfaces: withMax(5).surfaces, cloud: link(saved4) }; // phone edits on top of the 4-panel save
    const pcSaved = withMax(24);
    expect(draftChoice(draft, inputsKey(pcSaved))).toEqual({ useDraft: false, dropped: true });
  });
  it('a draft without edits is just the saved version', () => {
    const draft = { ...saved4, cloud: link(saved4) };
    expect(draftChoice(draft, inputsKey(withMax(24)))).toEqual({ useDraft: false, dropped: false });
    expect(draftChoice(null, 'x')).toEqual({ useDraft: false, dropped: false });
  });
});
