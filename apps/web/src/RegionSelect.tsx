import { ISLAND_GROUPS, PH_REGIONS } from '@armino4/solar-engine';
import { Select } from './Select';

/** One PH region (supplier regions, 2026-12-04), grouped by island group. `blank` labels the empty choice. */
export function RegionSelect({ value, onChange, blank, disabled }: { value: string; onChange: (v: string) => void; blank: string; disabled?: boolean }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      <option value="">{blank}</option>
      {ISLAND_GROUPS.map((g) => (
        <optgroup key={g.code} label={g.name}>
          {PH_REGIONS.filter((r) => r.island === g.code).map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}
