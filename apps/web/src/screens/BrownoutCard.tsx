import { BACKUP_LOAD_PRESETS, backupDailyKwh, backupRunningKw, DEFAULT_BACKUP_EFFICIENCY, atLeastHoursText, hoursText, type BackupLoad } from '@armino4/solar-engine';
import type { Computed } from '../compute';
import { num, pct } from '../format';
import type { ProjectState } from '../state';

interface Props {
  p: ProjectState;
  c: Computed;
  set: (fn: (p: ProjectState) => ProjectState) => void;
}

/**
 * Brownout backup (2026-12-01): tick the loads to keep running in a brownout, edit watts and hours,
 * and see how long each option's battery carries them. The ticked total is also the backup load
 * the safety checks and drawings use.
 */
export function BrownoutCard({ p, c, set }: Props) {
  const a = p.assumptions;
  const loads = a.backupLoads ?? BACKUP_LOAD_PRESETS;
  // Usage from the appliance list (2026-12-02): the brownout loads come from that list; tick them there.
  const fromList = a.usageSource === 'appliances' && !!a.loadList?.length;
  const setLoads = (fn: (xs: BackupLoad[]) => BackupLoad[]) => set((s) => ({ ...s, assumptions: { ...s.assumptions, backupLoads: fn(s.assumptions.backupLoads ?? BACKUP_LOAD_PRESETS) } }));
  const edit = (id: string, patch: Partial<BackupLoad>) => setLoads((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const running = backupRunningKw(loads);
  const daily = backupDailyKwh(loads);
  const eff = a.backupEfficiency ?? DEFAULT_BACKUP_EFFICIENCY;
  const numIn = (v: number, on: (n: number) => void, label: string, step = 1) => (
    <input
      type="number"
      inputMode="decimal"
      aria-label={label}
      min={0}
      step={step}
      value={Number.isFinite(v) ? v : ''}
      onChange={(e) => {
        const n = parseFloat(e.target.value);
        on(Number.isFinite(n) && n >= 0 ? n : 0);
      }}
    />
  );

  return (
    <section className="card">
      <div className="row-between">
        <h2>Brownout backup</h2>
        <span className="muted small">
          Ticked: {num(running, 2)} kW all on · {num(daily, 1)} kWh/day
        </span>
      </div>
      {fromList ? (
        <p className="muted small">
          From the appliance list on Setup: {loads.filter((l) => l.on).map((l) => (l.qty > 1 ? `${l.qty} × ${l.name}` : l.name)).join(', ') || 'nothing ticked'}. Tick or
          untick "Brownout" there.
        </p>
      ) : (
        <p className="muted small">Tick what the client wants running during a brownout. Watts and hours are typical Philippine values; change them to the client's own.</p>
      )}

      {!fromList && (
        <>
          <div className="table-wrap">
            <table className="fit brownout-loads">
              <thead>
                <tr>
                  <th>Keep on</th>
                  <th>Load</th>
                  <th>Watts each</th>
                  <th>Qty</th>
                  <th>Hours/day</th>
                  <th>kWh/day</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {loads.map((l) => (
                  <tr key={l.id} className={l.on ? '' : 'muted'}>
                    <td>
                      <input type="checkbox" aria-label={`Keep ${l.name} on`} checked={l.on} onChange={(e) => edit(l.id, { on: e.target.checked })} />
                    </td>
                    <td>
                      <input type="text" aria-label="Load name" value={l.name} onChange={(e) => edit(l.id, { name: e.target.value })} />
                    </td>
                    <td>{numIn(l.watts, (n) => edit(l.id, { watts: n }), `${l.name} watts`, 5)}</td>
                    <td>{numIn(l.qty, (n) => edit(l.id, { qty: Math.round(n) }), `${l.name} quantity`)}</td>
                    <td>{numIn(l.hoursPerDay, (n) => edit(l.id, { hoursPerDay: Math.min(24, n) }), `${l.name} hours per day`, 0.5)}</td>
                    <td>{num((l.watts * l.qty * Math.min(24, l.hoursPerDay)) / 1000, 2)}</td>
                    <td>
                      <button className="link small" title="Remove this load" onClick={() => setLoads((xs) => xs.filter((x) => x.id !== l.id))}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button
              className="small"
              onClick={() => setLoads((xs) => [...xs, { id: crypto.randomUUID(), name: 'New load', watts: 100, qty: 1, hoursPerDay: 4, on: true }])}
            >
              Add a load
            </button>
            <button className="ghost small" onClick={() => setLoads(() => BACKUP_LOAD_PRESETS)}>
              Reset to the typical list
            </button>
          </div>
        </>
      )}
      <div className="row">
        <label className="row small">
          Battery-to-AC efficiency
          <span className="with-unit" style={{ width: 110 }}>
            {numIn(Math.round(eff * 100), (n) => set((s) => ({ ...s, assumptions: { ...s.assumptions, backupEfficiency: Math.min(100, n) / 100 } })), 'Battery-to-AC efficiency', 1)}
            <span>%</span>
          </span>
        </label>
      </div>

      {running > 0 ? (
        <table className="fit" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Option</th>
              <th>Battery</th>
              <th>All running (the client sees this)</th>
              <th>Typical use</th>
              <th>Typical, from 6 pm</th>
              <th>Inverter backup output</th>
            </tr>
          </thead>
          <tbody>
            {c.options.map(({ option: o }) => {
              const b = o.brownout;
              return (
                <tr key={o.label}>
                  <td>{o.label}</td>
                  <td>{num(o.batteryKwh, 1)} kWh</td>
                  {b ? (
                    <>
                      <td>
                        <strong>{atLeastHoursText(b.hoursAllOn)}</strong>
                      </td>
                      <td>{hoursText(b.hoursTypical)}</td>
                      <td>{hoursText(b.hoursFrom6pm)}</td>
                      <td className={b.overInverter ? 'warn' : ''}>
                        {num(b.runningKw, 2)} of {o.inverter.acKw} kW{b.overInverter ? ': over, not all can run together' : ''}
                      </td>
                    </>
                  ) : (
                    <td colSpan={4}>No battery</td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="note warn">No loads ticked. The backup checks use the flat backup load under Assumptions ({a.backupLoadKw} kW).</p>
      )}
      <small className="muted">
        From a full battery: battery kWh × {pct(a.batteryDoD)} usable × {pct(eff)} battery-to-AC, divided by the ticked loads. The quote, proposal and option cards
        show only "all running" (every ticked load on at once, rounded down), the worst case. Typical use (kWh/day ÷ 24) is for your own judgement. "From 6 pm" starts from the battery's charge at sunset on an average day. Only the battery is counted; daytime sun adds more. The ticked total is
        also the backup load checked against the inverter and batteries.
      </small>
    </section>
  );
}
