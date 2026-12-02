import { atLeastHoursText, panelLabel, repeatedOptions } from '@armino4/solar-engine';
import type { Computed } from '../compute';
import { priceOf } from '../equipment';
import { clock12, num, peso, peso2, pct, wiringText } from '../format';
import { type ProjectState } from '../state';
import { BrownoutCard } from './BrownoutCard';

interface Props {
  p: ProjectState;
  c: Computed;
  set: (fn: (p: ProjectState) => ProjectState) => void;
  goto: (tab: 'setup' | 'checks' | 'bom') => void;
  /** Redo the design with the recommended equipment from today's catalog, and save. */
  redesign?: () => void;
  busy?: boolean;
}

export function SizingScreen({ p, c, set, goto, redesign, busy }: Props) {
  const a = p.assumptions;
  const cons = c.consumption;
  const { panel, battery } = c.eq;
  const repeats = repeatedOptions(
    c.options.map((v) => ({ label: v.option.label, v })),
    ({ v }) => [v.option.production.panels, v.option.inverter.id, v.option.batteryCount, Math.round(v.bom.totalPhp)].join('|'),
    p.selectedOption,
  );
  const roofSpace = p.surfaces.reduce((s, x) => s + (x.maxPanels ?? 0), 0);
  const roofFull = (o: (typeof c.options)[number]['option']) => roofSpace > 0 && o.production.panels >= roofSpace;
  return (
    <div className="stack">
      <section className="card">
        <h2>Household use</h2>
        <div className="facts">
          <Fact label="Monthly" value={`${num(cons.monthlyKwh, 0)} kWh`} sub={peso(cons.monthlyPhp)} />
          <Fact label="Daily" value={`${num(cons.dailyKwh)} kWh`} sub={`÷ ${a.daysPerMonth} days`} />
          <Fact label="Daytime" value={`${num(cons.dayKwh)} kWh`} sub={`${pct(1 - a.nightShare)} of daily`} />
          <Fact label="Night (6 pm–6 am)" value={`${num(cons.nightKwh)} kWh`} sub={`${pct(a.nightShare)} of daily`} />
        </div>
        <small>
          Rate {peso2(a.ratePhpPerKwh)}/kWh ({a.rateDate}) · yield {num(a.peakSunHours * a.derating, 2)} kWh/kWp/day.{' '}
          <button className="link" onClick={() => goto('setup')}>
            Change assumptions
          </button>
        </small>
      </section>

      {redesign && (
        <section className="card row-between">
          <p className="muted small">
            New datasheets and price lists change what the app recommends. Redesign picks the recommended panel, inverter and battery from
            today's catalog for every option, runs the sizing and safety checks again{p.cloud ? ', and saves' : ''}.
            {p.panelId || p.batteryId || p.inverterId ? ' Your own equipment picks are replaced.' : ''}
          </p>
          <button className="primary small" disabled={busy} onClick={redesign}>
            {busy ? 'Saving…' : 'Redesign with latest equipment'}
          </button>
        </section>
      )}

      {c.error && <div className="banner fail">Sizing failed: {c.error}</div>}
      {c.preliminary && (
        <div className="banner warn">
          Preliminary: no surfaces entered yet, so these options use the bill's recommended panel count on an ideal roof. Add the client's surfaces under Project &amp; assumptions.
        </div>
      )}

      {/* An option that comes out the same as another (e.g. Best = Better when the roof is full) shows once. */}
      <div className="options">
        {c.options.map((v) => {
          const o = v.option;
          const repeat = repeats.find((r) => r.label === o.label);
          if (repeat)
            return (
              <section key={o.label} className="card option">
                <h2>{o.label}</h2>
                <p className="muted">
                  Same as {repeat.sameAs}: same panels, inverter, battery and cost{roofFull(o) ? ', because the roof is full' : ''}. It is left off the quote PDF and the
                  client's proposal page.
                </p>
              </section>
            );
          const fails = v.checks.filter((x) => x.blocking).length;
          const warns = v.checks.filter((x) => x.status === 'warn').length;
          const selected = p.selectedOption === o.label;
          return (
            <section key={o.label} className={`card option${selected ? ' selected' : ''}`}>
              <div className="row-between">
                <h2>{o.label}</h2>
                <span className={`pill ${fails ? 'fail' : warns ? 'warn' : 'pass'}`}>
                  {fails ? `${fails} red` : warns ? `${warns} to review` : 'All checks pass'}
                </span>
              </div>
              <p className="muted">Target {pct(o.targetOffset)} of the bill{o.label === 'Best' ? ` + ${a.brownoutReserveKwh} kWh brownout reserve` : ''}</p>
              <dl>
                <dt>Panels</dt>
                <dd>
                  {o.production.panels} × {panelLabel(panel)} = {num(o.production.kWp, 2)} kWp
                  <RunnerUps
                    items={c.eq.panelRunnerUps.map((x) => ({
                      id: x.panel.id,
                      text: panelLabel(x.panel),
                      price: x.unitPricePhp != null ? `${peso(x.unitPricePhp)} each` : 'price TBD',
                    }))}
                    use={(id) => set((s) => ({ ...s, panelId: id }))}
                  />
                </dd>
                <dt>Where</dt>
                <dd>
                  {o.arrays
                    .filter((x) => x.panels > 0)
                    .map((x) => `${p.surfaces.find((s) => s.id === x.surfaceId)?.name ?? x.surfaceId} ${x.panels}`)
                    .join(' · ')}
                </dd>
                <dt>Production</dt>
                <dd>
                  {num(o.production.dailyKwh)} kWh/day · {num(o.production.monthlyKwh, 0)} kWh/month
                </dd>
                <dt>Offset</dt>
                <dd>{pct(o.offset)} of use</dd>
                <dt>Inverter</dt>
                <dd>
                  {o.inverter.model}
                  <RunnerUps
                    items={(o.inverterRunnerUps ?? []).map((x) => ({ id: x.id, text: x.model, price: priceText(x.id) }))}
                    use={(id) => set((s) => ({ ...s, inverterId: id }))}
                    note="for every option"
                  />
                </dd>
                <dt>Strings</dt>
                <dd>{o.strings.length ? wiringText(o.strings, p.surfaces, o.inverter.mppts?.map((x) => x.inputs) ?? o.inverter.inputsPerMppt).join('; ') : 'none'}</dd>
                <dt>Battery</dt>
                <dd>
                  {o.batteryCount} × {battery.model} = {num(o.batteryKwh, 1)} kWh{!o.batteryFillsOnAverageDay && o.batteryCount > 0 ? ' (won’t fill on an average day)' : ''}
                  <RunnerUps
                    items={c.eq.batteryRunnerUps.map((x) => ({ id: x.id, text: x.model, price: priceText(x.id) }))}
                    use={(id) => set((s) => ({ ...s, batteryId: id }))}
                  />
                </dd>
                <dt>Night</dt>
                <dd>
                  Covers {pct(o.night.nightShareCovered)} · {o.night.lastsNight ? 'lasts the night' : `runs out ≈ ${clock12(o.night.runsOutAt)}`}
                </dd>
                <dt>Brownout</dt>
                <dd>
                  {o.brownout
                    ? `${atLeastHoursText(o.brownout.hoursAllOn)} with the ticked loads (${num(o.brownout.runningKw, 1)} kW) all running`
                    : o.batteryCount > 0
                      ? 'no loads ticked'
                      : 'no battery'}
                  {o.brownout?.overInverter ? ` (over the ${o.inverter.acKw} kW backup output)` : ''}
                </dd>
                <dt>Equipment cost</dt>
                <dd>{peso(v.bom.totalPhp)}{v.bom.unpricedLines.length ? ` + ${v.bom.unpricedLines.length} items bought elsewhere` : ''}</dd>
                <dt>Saving</dt>
                <dd>
                  {peso(v.savings.monthlySavingPhp)}/month · covers {pct(v.savings.billCoverage)} of the bill
                </dd>
                <dt>Surplus</dt>
                <dd>
                  {v.savings.exportMode === 'net-metering'
                    ? v.savings.exportedKwhPerDay > 0
                      ? `${num(v.savings.exportedKwhPerDay)} kWh/day to Meralco · credit ${peso(v.savings.exportCreditMonthlyPhp)}/month${v.savings.exportCreditCapped ? ' (capped at the rest of the bill)' : ''}`
                      : 'none exported'
                    : v.savings.wastedKwhPerDay > 0.05
                      ? `${num(v.savings.wastedKwhPerDay)} kWh/day wasted (zero export)`
                      : 'none wasted'}
                </dd>
                <dt>Payback</dt>
                <dd>
                  {/* An unpriced panel, inverter or battery makes the cost (and payback) far too low: don't show it (2026-11-30). */}
                  {mainUnpriced(v.bom.lines).length
                    ? `Needs prices for ${mainUnpriced(v.bom.lines).join(', ')}`
                    : Number.isFinite(v.savings.paybackYears)
                      ? `${num(v.savings.paybackYears)} years on equipment`
                      : 'n/a'}
                </dd>
              </dl>
              {o.limitedBySite && <p className="note warn">The surfaces are full before the bill target: this option uses the panels that fit.</p>}
              {o.unstrung.some((u) => u.panels > 0) && <p className="note warn">Some panels could not be strung on this inverter and were left out.</p>}
              {(o.skippedSurfaces ?? []).map((sk) => (
                <p key={sk.surfaceId} className="note warn">
                  {p.surfaces.find((s) => s.id === sk.surfaceId)?.name ?? sk.surfaceId} is left out: its panels can't be wired to this inverter. The reason is under Project &amp; assumptions, below the wiring.
                </p>
              ))}
              <div className="row">
                <button className={selected ? 'primary' : ''} onClick={() => set((s) => ({ ...s, selectedOption: o.label }))}>
                  {selected ? 'Selected' : 'Select'}
                </button>
                <button className="ghost" onClick={() => { set((s) => ({ ...s, selectedOption: o.label })); goto('checks'); }}>
                  Checks
                </button>
                <button className="ghost" onClick={() => { set((s) => ({ ...s, selectedOption: o.label })); goto('bom'); }}>
                  Purchasing list
                </button>
              </div>
            </section>
          );
        })}
      </div>
      <BrownoutCard p={p} c={c} set={set} />

      <small className="muted">
        Saving = energy used straight from the panels plus what the battery shifts to the night, times the rate
        {p.assumptions.exportMode === 'net-metering'
          ? `, plus the net-metering credit for exported surplus at ₱${p.assumptions.exportCreditPhpPerKwh.toFixed(2)}/kWh (${p.assumptions.exportCreditDate})`
          : ' (zero export, no net metering)'}
        . Payback here is on
        equipment cost only; labour, permits and markup come in the quote.
      </small>
    </div>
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

const MAIN_SECTIONS = new Set(['panels', 'inverter', 'battery']);
/** Panels, inverter or battery without a price on this option's purchasing list. */
function mainUnpriced(lines: { section: string; qty: number; unitPricePhp: number | null; description: string }[]): string[] {
  return [...new Set(lines.filter((l) => MAIN_SECTIONS.has(l.section) && l.qty > 0 && l.unitPricePhp == null).map((l) => l.description))];
}

const priceText = (id: string) => {
  const x = priceOf(id);
  return x != null ? peso(x) : 'price TBD';
};

/**
 * The 2nd and 3rd recommendation under a line, by the same best-first rule (Billy 2026-12-01).
 * "Use" makes it the installer's choice; the safety checks run on it like any other pick.
 */
function RunnerUps({ items, use, note }: { items: { id: string; text: string; price: string }[]; use: (id: string) => void; note?: string }) {
  if (!items.length) return null;
  return (
    <ol className="runner-ups" start={2}>
      {items.map((x) => (
        <li key={x.id}>
          <span className="muted small">
            {x.text} · {x.price}
          </span>{' '}
          <button className="link small" title={note ? `Use this one ${note}` : 'Use this one'} onClick={() => use(x.id)}>
            Use
          </button>
        </li>
      ))}
    </ol>
  );
}
