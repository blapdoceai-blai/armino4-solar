import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ISLAND_GROUPS, PH_REGIONS, type IslandGroup } from '@armino4/solar-engine';
import { setSupplierArea, type SupplierAreaInfo } from './cloud/suppliers';
import { Select } from './Select';

/**
 * Where a supplier delivers (supplier regions, 2026-12-04): island group, the regions it serves
 * (none ticked = the whole island group), cities as text, and nationwide delivery.
 */
export function SupplierAreaEditor({
  db,
  supplierId,
  area,
  onSaved,
}: {
  db: SupabaseClient;
  supplierId: string;
  area: SupplierAreaInfo | undefined;
  onSaved: () => void | Promise<void>;
}) {
  const [a, setA] = useState<SupplierAreaInfo>(area ?? { island: null, regions: [], cities: '', nationwide: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const toggle = (code: string) => setA({ ...a, regions: a.regions.includes(code) ? a.regions.filter((r) => r !== code) : [...a.regions, code] });
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await setSupplierArea(db, supplierId, a);
      setMsg({ ok: true, text: 'Saved. Quotes for jobs in these regions now use this supplier first.' });
      await onSaved();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack area-editor">
      <label>
        Island group (where the warehouse is)
        <Select value={a.island ?? ''} onChange={(e) => setA({ ...a, island: (e.target.value || null) as IslandGroup | null, regions: [] })}>
          <option value="">Choose…</option>
          {ISLAND_GROUPS.map((g) => (
            <option key={g.code} value={g.code}>
              {g.name}
            </option>
          ))}
        </Select>
      </label>
      {a.island && (
        <fieldset className="area-regions">
          <legend className="small">Regions you deliver to (none ticked = all of {ISLAND_GROUPS.find((g) => g.code === a.island)?.name})</legend>
          {ISLAND_GROUPS.map((g) => (
            <div key={g.code} className="row small wrap">
              <strong>{g.name}:</strong>
              {PH_REGIONS.filter((r) => r.island === g.code).map((r) => (
                <label key={r.code} className="check">
                  <input type="checkbox" checked={a.regions.includes(r.code)} onChange={() => toggle(r.code)} /> {r.name}
                </label>
              ))}
            </div>
          ))}
        </fieldset>
      )}
      <label>
        Cities or provinces (optional)
        <input value={a.cities} maxLength={300} placeholder="e.g. Cebu City, Mandaue, Lapu-Lapu" onChange={(e) => setA({ ...a, cities: e.target.value })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={a.nationwide} onChange={(e) => setA({ ...a, nationwide: e.target.checked })} /> Delivers nationwide (counts as local for every region)
      </label>
      <div className="row">
        <button className="primary small" disabled={busy || !a.island} onClick={save}>
          Save area
        </button>
      </div>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </div>
  );
}
