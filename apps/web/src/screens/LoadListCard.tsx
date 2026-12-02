import { useState } from 'react';
import { APPLIANCE_PRESETS, applianceFromPreset, applianceKwh, DEFAULT_LOAD_ALLOWANCE, loadListSummary, starterLoadList, type ApplianceLoad } from '@armino4/solar-engine';
import { num, peso, pct } from '../format';
import type { ProjectState } from '../state';

interface Props {
  p: ProjectState;
  set: (fn: (p: ProjectState) => ProjectState) => void;
}

const GROUPS = [...new Set(APPLIANCE_PRESETS.map((x) => x.group))];

/**
 * Load list builder (2026-12-02): for a new house with no bills, list the appliances. The list sets the
 * monthly kWh, the night share and the brownout loads (engine applyLoadList, run on every change).
 */
export function LoadListCard({ p, set }: Props) {
  const a = p.assumptions;
  const list = a.loadList ?? [];
  const s = loadListSummary(list, a);
  const [pick, setPick] = useState('');
  const setList = (fn: (xs: ApplianceLoad[]) => ApplianceLoad[]) =>
    set((st) => ({
      ...st,
      assumptions: {
        ...st.assumptions,
        loadList: fn(st.assumptions.loadList ?? []),
      },
    }));
  const edit = (id: string, patch: Partial<ApplianceLoad>) => setList((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const add = (key: string) => {
    const row = applianceFromPreset(key, crypto.randomUUID());
    if (row) setList((xs) => [...xs, row]);
  };
  const numIn = (v: number, on: (n: number) => void, label: string, step = 1, max?: number) => (
    <input
      type="number"
      inputMode="decimal"
      aria-label={label}
      min={0}
      max={max}
      step={step}
      value={Number.isFinite(v) ? v : ''}
      onChange={(e) => {
        const n = parseFloat(e.target.value);
        const x = Number.isFinite(n) && n >= 0 ? n : 0;
        on(max != null ? Math.min(max, x) : x);
      }}
    />
  );

  return (
    <section className="card">
      <div className="row-between">
        <h2>Appliance list</h2>
        <span className="muted small">
          {num(s.dailyKwh, 1)} kWh/day · {num(s.monthlyKwh, 0)} kWh/month · about {peso(s.monthlyPhp)}/month
        </span>
      </div>
      <p className="muted small">
        For a new house with no bills yet. List what the client will use and when: day is 6 am to 6 pm, night is 6 pm to 6 am. Watts and hours start at typical Philippine values;
        change them to the client's own (the nameplate or the store's spec sheet). Tick "Brownout" for what stays on during a brownout.
      </p>

      <div className="table-wrap">
        <table className="fit load-list">
          <thead>
            <tr>
              <th>Appliance</th>
              <th>Watts each</th>
              <th>Qty</th>
              <th title="Hours on between 6 am and 6 pm">Day h</th>
              <th title="Hours on between 6 pm and 6 am">Night h</th>
              <th title="Share of the on-time it draws its watts: compressors cycle, inverter aircons slow down once the room is cool">Use %</th>
              <th>kWh/day</th>
              <th>Brownout</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((l) => {
              const k = applianceKwh(l);
              return (
                <tr key={l.id}>
                  <td>
                    <input type="text" aria-label="Appliance name" value={l.name} onChange={(e) => edit(l.id, { name: e.target.value })} />
                  </td>
                  <td>{numIn(l.watts, (n) => edit(l.id, { watts: n }), `${l.name} watts`, 5)}</td>
                  <td>{numIn(l.qty, (n) => edit(l.id, { qty: Math.round(n) }), `${l.name} quantity`)}</td>
                  <td>{numIn(l.dayHours, (n) => edit(l.id, { dayHours: n }), `${l.name} day hours`, 0.5, 12)}</td>
                  <td>{numIn(l.nightHours, (n) => edit(l.id, { nightHours: n }), `${l.name} night hours`, 0.5, 12)}</td>
                  <td>{numIn(Math.round(l.useFactor * 100), (n) => edit(l.id, { useFactor: n / 100 }), `${l.name} use percent`, 5, 100)}</td>
                  <td title={`Day ${num(k.dayKwh, 2)} · night ${num(k.nightKwh, 2)}`}>{num(k.dayKwh + k.nightKwh, 2)}</td>
                  <td>
                    <input type="checkbox" aria-label={`Keep ${l.name} on in a brownout`} checked={!!l.backup} onChange={(e) => edit(l.id, { backup: e.target.checked })} />
                  </td>
                  <td>
                    <button className="link small" title="Remove this appliance" onClick={() => setList((xs) => xs.filter((x) => x.id !== l.id))}>
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}
            {list.length === 0 && (
              <tr>
                <td colSpan={9} className="muted">
                  No appliances yet. Add them below, or start from a typical house.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="row" style={{ marginTop: 8 }}>
        <select
          aria-label="Add an appliance"
          value={pick}
          onChange={(e) => {
            if (e.target.value) add(e.target.value);
            setPick('');
          }}
        >
          <option value="">Add an appliance…</option>
          {GROUPS.map((g) => (
            <optgroup key={g} label={g}>
              {APPLIANCE_PRESETS.filter((x) => x.group === g).map((x) => (
                <option key={x.key} value={x.key}>
                  {x.name} · {x.watts.toLocaleString('en-PH')} W
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          className="small"
          onClick={() =>
            setList((xs) => [
              ...xs,
              {
                id: crypto.randomUUID(),
                name: 'Other appliance',
                watts: 100,
                qty: 1,
                dayHours: 2,
                nightHours: 2,
                useFactor: 1,
              },
            ])
          }
        >
          Add your own
        </button>
        <button
          className="ghost small"
          onClick={() => {
            if (!list.length || window.confirm('Replace this list with the typical house?')) setList(() => starterLoadList());
          }}
        >
          Start from a typical house
        </button>
        <label className="row small">
          Unlisted loads and standby
          <span className="with-unit" style={{ width: 110 }}>
            {numIn(
              Math.round((a.loadAllowance ?? DEFAULT_LOAD_ALLOWANCE) * 100),
              (n) =>
                set((st) => ({
                  ...st,
                  assumptions: {
                    ...st.assumptions,
                    loadAllowance: Math.min(100, n) / 100,
                  },
                })),
              'Allowance for unlisted loads',
              5,
              100,
            )}
            <span>%</span>
          </span>
        </label>
      </div>

      {s.dailyKwh > 0 ? (
        <div className="facts" style={{ marginTop: 12 }}>
          <Fact label="Monthly use" value={`${num(s.monthlyKwh, 0)} kWh`} sub={`${peso(s.monthlyPhp)} at ₱${a.ratePhpPerKwh.toFixed(2)}/kWh`} />
          <Fact label="Per day" value={`${num(s.dailyKwh, 1)} kWh`} sub={`day ${num(s.dayKwh, 1)} · night ${num(s.nightKwh, 1)}`} />
          <Fact label="Night share (6 pm–6 am)" value={pct(s.nightShare)} sub="replaces the flat night share" />
          <Fact label="Connected load" value={`${num(s.connectedKw, 1)} kW`} sub="everything on at once" />
        </div>
      ) : (
        <p className="note warn">The list uses no energy yet, so the app keeps the monthly use typed above.</p>
      )}
      {s.biggest.length > 0 && <p className="small">Biggest users: {s.biggest.map((r) => `${r.name} ${pct(r.share)}`).join(', ')}.</p>}
      <small className="muted">
        kWh/day = watts × qty × (day + night hours) × use %. The total adds {pct(a.loadAllowance ?? DEFAULT_LOAD_ALLOWANCE)} for things not listed (standby, chargers, small
        appliances), then × {a.daysPerMonth} days. Use an average month: aircons run longer in April and May. This monthly kWh and night share drive the sizing; the ticked brownout
        appliances are the backup load checked against the inverter and batteries. Compare with the first bills after move-in.
      </small>
    </section>
  );
}

function Fact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="fact">
      <span className="muted">{label}</span>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </div>
  );
}
