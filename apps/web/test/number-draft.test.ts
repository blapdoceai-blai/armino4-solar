import { describe, expect, it } from 'vitest';
import { formatDraft, parseDraft, shouldResync } from '../src/number-draft';

describe('number boxes can be cleared and retyped (Max panels on a phone)', () => {
  it('an emptied box is not a number, so nothing is saved and the text stays empty', () => {
    expect(parseDraft('')).toBeNull();
    expect(parseDraft('   ')).toBeNull();
  });

  it('clearing Max panels 4 and typing 8 saves 8, not 48', () => {
    // The text goes "4" -> "" -> "8"; only "8" is passed on.
    expect(parseDraft('', { integer: true, min: 0 })).toBeNull();
    expect(parseDraft('8', { integer: true, min: 0 })).toBe(8);
    expect(shouldResync('', 4, { integer: true, min: 0 })).toBe(true);
    expect(shouldResync('8', 8, { integer: true, min: 0 })).toBe(false);
  });

  it('panel counts take whole numbers only', () => {
    expect(parseDraft('12', { integer: true })).toBe(12);
    expect(parseDraft('4.5', { integer: true })).toBeNull();
  });

  it('Panels per row below 1 is held back until a real count is typed', () => {
    expect(parseDraft('0', { integer: true, min: 1 })).toBeNull();
    expect(parseDraft('6', { integer: true, min: 1 })).toBe(6);
  });

  it('half-typed decimals are left alone and not rewritten', () => {
    expect(parseDraft('0.')).toBe(0);
    expect(parseDraft('.5')).toBe(0.5);
    expect(parseDraft('0,75')).toBe(0.75); // comma keyboards
    expect(parseDraft('-')).toBeNull();
    expect(parseDraft('1e3')).toBeNull();
    expect(parseDraft('abc')).toBeNull();
    expect(shouldResync('0.50', 0.5)).toBe(false);
    expect(shouldResync('4.', 4)).toBe(false);
  });

  it('respects min and max', () => {
    expect(parseDraft('-3', { min: 0 })).toBeNull();
    expect(parseDraft('120', { max: 100 })).toBeNull();
    expect(parseDraft('100', { max: 100 })).toBe(100);
  });

  it('a value changed elsewhere (Reload, site survey) replaces the text', () => {
    expect(shouldResync('4', 10)).toBe(true);
    expect(formatDraft(10)).toBe('10');
    expect(formatDraft(Number.NaN)).toBe('');
  });
});
