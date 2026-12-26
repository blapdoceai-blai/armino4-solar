import { describe, expect, it } from 'vitest';
import { currentOption, moveActive, Opt, readOptions, searchOptions } from '../src/select-options';

describe('dropdown options', () => {
  it('reads plain options, splitting details off the name', () => {
    const o = readOptions([
      <option key="a" value="">
        Pick…
      </option>,
      <option key="b" value={12}>
        Q-0012 · {'Best'} · ₱450,000
      </option>,
      <option key="c">roof</option>,
    ]);
    expect(o.map((x) => [x.value, x.title, x.detail])).toEqual([
      ['', 'Pick…', undefined],
      ['12', 'Q-0012', 'Best · ₱450,000'],
      ['roof', 'roof', undefined],
    ]);
  });

  it('reads groups, fragments, Opt and skips empty children', () => {
    const o = readOptions(
      <>
        {false}
        {null}
        <optgroup label="Panels">
          {['x', 'y'].map((v) => (
            <Opt key={v} value={v} title={`Panel ${v}`} price="₱6,720" tags={[{ text: 'Tier 1', tone: 'good' }]} disabled={v === 'y'} />
          ))}
        </optgroup>
      </>,
    );
    expect(o.map((x) => [x.value, x.group, !!x.disabled, x.text])).toEqual([
      ['x', 'Panels', false, 'Panel x · ₱6,720 · Tier 1'],
      ['y', 'Panels', true, 'Panel y · ₱6,720 · Tier 1'],
    ]);
  });

  const opts = readOptions([
    <option key="1" value="1" disabled>
      Heading
    </option>,
    <option key="2" value="2">
      Jinko Solar 650 W
    </option>,
    <option key="3" value="3" disabled>
      Trina 610 W
    </option>,
    <option key="4" value="4">
      JA Solar 625 W
    </option>,
  ]);

  it('shows the first option that can be picked when the value is not listed', () => {
    expect(currentOption(opts, '4')?.value).toBe('4');
    expect(currentOption(opts, '1')?.value).toBe('1');
    expect(currentOption(opts, 'gone')?.value).toBe('2');
  });

  it('searches every word in any order', () => {
    expect(searchOptions(opts, '650 jinko').map((o) => o.value)).toEqual(['2']);
    expect(searchOptions(opts, ' ')).toHaveLength(4);
    expect(searchOptions(opts, 'zzz')).toEqual([]);
  });

  it('moves past options that cannot be picked and stops at the ends', () => {
    expect(moveActive(opts, -1, 1)).toBe(1);
    expect(moveActive(opts, 1, 1)).toBe(3);
    expect(moveActive(opts, 3, 1)).toBe(3);
    expect(moveActive(opts, 1, -1)).toBe(1);
  });
});
