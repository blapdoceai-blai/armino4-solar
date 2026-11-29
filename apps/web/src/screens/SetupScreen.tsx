import { defaultOrientationFactor, type Assumptions } from '@armino4/solar-engine';
import { BATTERIES, DIRECTIONS, newSurfaceId, PANELS, SURFACE_TYPES, type ProjectState, type SurfaceInput } from '../state';
import { num, peso, peso2 } from '../format';

interface Props {
  p: ProjectState;
  set: (fn: (p: ProjectState) => ProjectState) => void;
}

type NumKey = { [K in keyof Assumptions]: Assumptions[K] extends number ? K : never }[keyof Assumptions];

const ASSUMPTION_FIELDS: { key: NumKey; label: string; step: number; unit?: string; pct?: boolean }[] = [
  { key: 'ratePhpPerKwh', label: 'Meralco rate', step: 0.01, unit: '₱/kWh' },
  { key: 'peakSunHours', label: 'Peak sun hours', step: 0.1, unit: 'h/day' },
  { key: 'derating', label: 'System derating', step: 0.01, pct: true },
  { key: 'nightShare', label: 'Night share of usage (6 pm–6 am)', step: 0.01, pct: true },
  { key: 'batteryDoD', label: 'Battery usable depth', step: 0.01, pct: true },
  { key: 'chargeEfficiency', label: 'Charging efficiency', step: 0.01, pct: true },
  { key: 'coldVocFactor', label: 'Cold-weather Voc factor', step: 0.005, unit: '×' },
  { key: 'targetOffsetGood', label: 'Good: target offset', step: 0.05, pct: true },
  { key: 'targetOffsetBetter', label: 'Better: target offset', step: 0.05, pct: true },
  { key: 'targetOffsetBest', label: 'Best: target offset', step: 0.05, pct: true },
  { key: 'brownoutReserveKwh', label: 'Best: brownout reserve', step: 0.5, unit: 'kWh' },
  { key: 'mountingSparesPct', label: 'Mounting spares', step: 0.01, pct: true },
];

function NumberInput({ value, onChange, step = 1, min = 0, label }: { value: number; onChange: (v: number) => void; step?: number; min?: number; label: string }) {
  return (
    <input
      type="number"
      inputMode="decimal"
      aria-label={label}
      value={Number.isFinite(value) ? value : ''}
      step={step}
      min={min}
      onChange={(e) => {
        const v = parseFloat(e.target.value);
        if (Number.isFinite(v)) onChange(v);
      }}
    />
  );
}

export function SetupScreen({ p, set }: Props) {
  const a = p.assumptions;
  const updSurface = (id: string, patch: Partial<SurfaceInput>) =>
    set((s) => ({ ...s, surfaces: s.surfaces.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));

  return (
    <div className="stack">
      <section className="card">
        <h2>Client</h2>
        <div className="grid2">
          <label>
            Name
            <input value={p.clientName} onChange={(e) => set((s) => ({ ...s, clientName: e.target.value }))} />
          </label>
          <label>
            Supply
            <select value={p.supplyPhase} onChange={(e) => set((s) => ({ ...s, supplyPhase: e.target.value as ProjectState['supplyPhase'] }))}>
              <option value="single">Single-phase 230 V</option>
              <option value="three">Three-phase</option>
            </select>
          </label>
          <label>
            Average monthly use (kWh)
            <NumberInput label="Average monthly use" value={p.monthlyKwh} step={1} onChange={(v) => set((s) => ({ ...s, monthlyKwh: v }))} />
            <small>Average of up to 12 bills. At {peso2(a.ratePhpPerKwh)} per kWh that is about {peso(p.monthlyKwh * a.ratePhpPerKwh)} a month.</small>
          </label>
          <label>
            Or monthly bill (₱)
            <NumberInput
              label="Monthly bill in pesos"
              value={Math.round(p.monthlyKwh * a.ratePhpPerKwh)}
              step={100}
              onChange={(v) => set((s) => ({ ...s, monthlyKwh: Math.round((v / s.assumptions.ratePhpPerKwh) * 10) / 10 }))}
            />
            <small>Converted at the rate below.</small>
          </label>
        </div>
      </section>

      <section className="card">
        <h2>Equipment</h2>
        <div className="grid2">
          <label>
            Panel
            <select value={p.panelId} onChange={(e) => set((s) => ({ ...s, panelId: e.target.value }))}>
              {PANELS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.brand} {x.watts} W{x.tier1 ? ' · Tier 1' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Battery unit
            <select value={p.batteryId} onChange={(e) => set((s) => ({ ...s, batteryId: e.target.value }))}>
              {BATTERIES.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.model}
                </option>
              ))}
            </select>
          </label>
        </div>
        <small>The inverter is picked per option from the catalog: smallest hybrid that matches the supply phase and battery voltage class.</small>
      </section>

      <section className="card">
        <div className="row-between">
          <h2>Roof, wall and carport surfaces</h2>
          <button
            className="ghost"
            onClick={() =>
              set((s) => ({
                ...s,
                surfaces: [...s.surfaces, { id: newSurfaceId(), name: `Surface ${s.surfaces.length + 1}`, type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 }],
              }))
            }
          >
            + Add surface
          </button>
        </div>
        <div className="surfaces">
          {p.surfaces.map((s) => (
            <div className="surface" key={s.id}>
              <input className="surface-name" aria-label="Surface name" value={s.name} onChange={(e) => updSurface(s.id, { name: e.target.value })} />
              <label>
                Type
                <select
                  value={s.type}
                  onChange={(e) => {
                    const type = e.target.value as SurfaceInput['type'];
                    updSurface(s.id, { type, orientationFactor: defaultOrientationFactor(type, s.direction) });
                  }}
                >
                  {SURFACE_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Faces
                <select
                  value={s.direction}
                  onChange={(e) => {
                    const direction = e.target.value as SurfaceInput['direction'];
                    updSurface(s.id, { direction, orientationFactor: defaultOrientationFactor(s.type, direction) });
                  }}
                >
                  {DIRECTIONS.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </label>
              <label>
                Output factor
                <NumberInput label="Output factor" value={s.orientationFactor} step={0.05} onChange={(v) => updSurface(s.id, { orientationFactor: v })} />
              </label>
              <label>
                Max panels
                <NumberInput label="Max panels" value={s.maxPanels} onChange={(v) => updSurface(s.id, { maxPanels: Math.floor(v) })} />
              </label>
              <label>
                Panels per row
                <NumberInput label="Panels per row" value={s.panelsPerRow} min={1} onChange={(v) => updSurface(s.id, { panelsPerRow: Math.max(1, Math.floor(v)) })} />
              </label>
              <button className="ghost danger" aria-label={`Remove ${s.name}`} onClick={() => set((x) => ({ ...x, surfaces: x.surfaces.filter((y) => y.id !== s.id) }))}>
                Remove
              </button>
            </div>
          ))}
        </div>
        <small>Phase 1 uses the panel count that fits each surface. Walls facing west or east produce about 50% of a roof panel; north walls about 30%.</small>
      </section>

      <section className="card">
        <h2>Assumptions</h2>
        <p className="muted">Every number in the app comes from these. Rate dated {a.rateDate}; look it up again each month.</p>
        <div className="grid3">
          {ASSUMPTION_FIELDS.map((f) => (
            <label key={f.key}>
              {f.label}
              <div className="with-unit">
                <NumberInput
                  label={f.label}
                  value={f.pct ? Math.round(a[f.key] * 1000) / 10 : a[f.key]}
                  step={f.pct ? 1 : f.step}
                  onChange={(v) => set((s) => ({ ...s, assumptions: { ...s.assumptions, [f.key]: f.pct ? v / 100 : v } }))}
                />
                <span>{f.pct ? '%' : f.unit}</span>
              </div>
            </label>
          ))}
          <label>
            Rate date
            <input value={a.rateDate} onChange={(e) => set((s) => ({ ...s, assumptions: { ...s.assumptions, rateDate: e.target.value } }))} />
          </label>
        </div>
        <small>
          Effective yield {num(a.peakSunHours * a.derating, 2)} kWh per kWp per day ({a.peakSunHours} h × {Math.round(a.derating * 100)}%).
        </small>
      </section>
    </div>
  );
}
