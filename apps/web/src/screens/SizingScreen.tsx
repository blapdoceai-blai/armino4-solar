import { atLeastHoursText, nearZeroClientLine, utilityShort, panelLabel, quoteNearZeroFrom, repeatedOptions, type ExtraBatteryPayback, type OptionLabel } from '@armino4/solar-engine';
import type { Computed } from '../compute';
import { priceOf } from '../equipment';
import { clock12, num, peso, peso2, pct, wiringText } from '../format';
import { type OptionPick, type ProjectState } from '../state';
import { BrownoutCard } from './BrownoutCard';
import type { SupabaseClient } from '@supabase/supabase-js';
import { focusBomPrice } from '../bom-focus';
import { clientQuoteTerms, kindList, optionQuoteRows, unpricedMainLines, unpricedSmallCount, useCompanyQuoteRates, type OptionQuoteRow } from '../option-prices';
import { applyBillsToSizing, billDrift, monthsAgo, OLD_BILL_MONTHS, type BillSizing } from '../cloud/bills';
import { Fold, More } from '../More';
import { useHiddenPrices } from '../hide-prices';
import { OwnEquipmentCard } from './OwnEquipmentCard';

interface Props {
  p: ProjectState;
  c: Computed;
  set: (fn: (p: ProjectState) => ProjectState) => void;
  goto: (tab: 'setup' | 'checks' | 'bom') => void;
  /** Redo the design with the recommended equipment from today's catalog, and save. */
  redesign?: () => void;
  busy?: boolean;
  /** The client's saved electric bills (cloud only), so Sizing can show when it no longer matches them. */
  bills?: BillSizing | null;
  canEdit?: boolean;
  /** Signed-in owner/engineer/sales: show each option's quote price beside its name (crew never get here). */
  cloud?: { db: SupabaseClient; companyId: string };
  /** Local preview: show prices from the app's default rates. */
  showPrices?: boolean;
  /** Written inverter–battery confirmations, for "Check the client's own equipment". */
  compat?: { inverterId: string; batteryId: string }[];
  /** Loads prices and equipment again after equipment is added by typing. */
  reloadPrices?: () => Promise<void>;
}

export function SizingScreen({ p, c, set, goto, redesign, busy, bills, canEdit = true, cloud, showPrices: canSeePrices = !!cloud, compat = [], reloadPrices }: Props) {
  // Billy 2026-12-10: hide the amounts when showing or sending this screen to a client (remembered per device).
  const [pricesHidden, setPricesHidden] = useHiddenPrices();
  const showPrices = canSeePrices && !pricesHidden;
  const a = p.assumptions;
  const du = utilityShort(a);
  // The full quote price per option, worked out the same way as the Quote tab and PDF (Billy 2026-12-06).
  const qr = useCompanyQuoteRates(cloud);
  const quoteRows = showPrices && qr.loaded ? optionQuoteRows(p, c, clientQuoteTerms(p, qr.rates, qr.companyPricing).terms) : [];
  const drift = billDrift(p, bills ?? null);
  // When Sizing uses the bills, show what the client actually pays (the bill amount), not kWh × the assumed rate.
  const billPhp = bills && a.usageSource !== 'appliances' && !drift.kwh ? bills.avg.php : null;
  const cons = c.consumption;
  // A Near-zero option the roof can't reach shows "roof too small" instead of a design (unless it is the selected one).
  const nearZeroOut = (o: (typeof c.options)[number]['option']) => o.label === 'Near-zero' && o.nearZero?.reached !== true && p.selectedOption !== o.label;
  const repeats = repeatedOptions(
    c.options.filter((v) => !nearZeroOut(v.option)).map((v) => ({ label: v.option.label, v })),
    ({ v }) => [v.option.production.panels, v.option.panel.id, v.option.inverter.id, v.option.battery.id, v.option.batteryCount, Math.round(v.bom.totalPhp)].join('|'),
    p.selectedOption,
  );
  const roofSpace = p.surfaces.reduce((s, x) => s + (x.maxPanels ?? 0), 0);
  const roofFull = (o: (typeof c.options)[number]['option']) => roofSpace > 0 && o.production.panels >= roofSpace;
  return (
    <div className="stack">
      <section className="card">
        <h2>Household use</h2>
        <div className="facts">
          <Fact
            label="Monthly"
            value={`${num(cons.monthlyKwh, 0)} kWh`}
            sub={billPhp != null ? `${peso(billPhp)} on the bill${bills!.avg.months > 1 ? 's' : ''}` : peso(cons.monthlyPhp)}
          />
          <Fact label="Daily" value={`${num(cons.dailyKwh)} kWh`} sub={`÷ ${a.daysPerMonth} days`} />
          <Fact label="Daytime" value={`${num(cons.dayKwh)} kWh`} sub={`${pct(1 - a.nightShare)} of daily`} />
          <Fact label="Night (6 pm–6 am)" value={`${num(cons.nightKwh)} kWh`} sub={`${pct(a.nightShare)} of daily`} />
        </div>
        {bills && a.usageSource !== 'appliances' && (
          <p className="small bill-source">
            Electric bills, {monthYear(bills.avg.from)}
            {bills.avg.to !== bills.avg.from ? ` to ${monthYear(bills.avg.to)}` : ''} ({bills.avg.months} month{bills.avg.months === 1 ? '' : 's'}): {num(bills.avg.kwh, 1)} kWh
            {bills.avg.php != null ? `, ${peso(bills.avg.php)}` : ''} a month on average.
            {bills.avg.unconfirmed > 0 && ` ${bills.avg.unconfirmed} not confirmed yet.`}
            {monthsAgo(bills.avg.to) > OLD_BILL_MONTHS && ` Old bill: savings use today's rate ${peso2(a.ratePhpPerKwh)}/kWh (${a.rateDate}), so ${peso(cons.monthlyPhp)} a month at today's prices.`}
          </p>
        )}
        {bills && (drift.kwh || drift.rate) && (
          <div className="banner warn row-between bill-drift">
            <span>
              {drift.kwh
                ? `Sizing uses ${num(p.monthlyKwh, 1)} kWh a month, but the bills now average ${num(bills.kwh, 1)} kWh.`
                : `Sizing uses ${peso2(a.ratePhpPerKwh)}/kWh, but the ${monthYear(bills.rate!.month)} bill works out to ${peso2(bills.rate!.rate)}/kWh.`}{' '}
              Check the bills under Project &amp; assumptions, then use them here.
            </span>
            {canEdit && (
              <button className="primary small" onClick={() => set((s) => applyBillsToSizing(s, bills))}>
                Use the bills
              </button>
            )}
          </div>
        )}
        <small>
          Rate {peso2(a.ratePhpPerKwh)}/kWh ({a.rateDate}) · yield {num(a.peakSunHours * a.derating, 2)} kWh/kWp/day.{' '}
          <button className="link" onClick={() => goto('setup')}>
            Change assumptions
          </button>
        </small>
      </section>

      {redesign && (
        <section className="card row-between">
          <More>
            New datasheets and price lists change what the app recommends. Redesign picks each option's equipment from today's catalog
            (Good the cheapest compatible, Better the 2nd pick, Best the top pick), runs the sizing and safety checks again{p.cloud ? ', and saves' : ''}.
            {p.panelId || p.batteryId || p.inverterId || hasPicks(p) ? ' Your own equipment picks are replaced.' : ''}
          </More>
          <button className="primary small" disabled={busy} onClick={redesign}>
            {busy ? 'Saving…' : 'Redesign with latest equipment'}
          </button>
        </section>
      )}

      {!c.error && !p.sample && c.options.length > 0 && <OwnEquipmentCard p={p} c={c} compat={compat} set={set} canEdit={canEdit} cloud={cloud} reloadPrices={reloadPrices} />}

      {c.error && <div className="banner fail">Sizing failed: {c.error}</div>}
      {c.preliminary && (
        <div className="banner warn">
          Preliminary: no surfaces entered yet, so these options use the bill's recommended panel count on an ideal roof. Add the client's surfaces under Project &amp; assumptions.
        </div>
      )}

      {canSeePrices && (
        <div className="price-switch">
          {pricesHidden && <span className="muted small">Prices hidden for showing to the client</span>}
          <button className="small" aria-pressed={pricesHidden} onClick={() => setPricesHidden(!pricesHidden)}>
            {pricesHidden ? 'Show prices' : 'Hide prices'}
          </button>
        </div>
      )}
      {/* An option that comes out the same as another (e.g. Best = Better when the roof is full) shows once. */}
      <div className="options">
        {c.options.map((v) => {
          const o = v.option;
          const repeat = repeats.find((r) => r.label === o.label);
          const nz = o.nearZero ? quoteNearZeroFrom(o.nearZero) : null;
          if (nearZeroOut(o))
            return (
              <section key={o.label} className="card option">
                <h2>Near-zero bill</h2>
                <p>
                  <strong>{nz ? nearZeroClientLine(nz, du) : 'Roof too small for near-zero.'}</strong>
                </p>
                <p className="muted">
                  {nz?.blockedBy === 'net-metering-cap'
                    ? 'The system it needs is over the 100 kW net-metering limit.'
                    : `Even with every panel that fits (${o.production.panels} panels, ${num(o.production.kWp, 2)} kWp) and the battery for the night, the bill keeps energy charges${
                        nz ? ` (up to ${peso(nz.highestBillPhp)} in the worst month)` : ''
                      }. ${a.exportMode === 'net-metering' ? '' : 'Net metering (Project & assumptions) can help: the sunny months then pay for the rainy ones. '}It is left off the quote PDF and the client's proposal page.`}
                </p>
              </section>
            );
          if (repeat)
            return (
              <section key={o.label} className="card option">
                <h2>{o.label}</h2>
                <p className="muted">
                  Same as {repeat.sameAs}: same panels, inverter, battery and cost{roofFull(o) ? ', because the roof is full' : ''}. It is left off the quote PDF and the
                  client's proposal page.
                </p>
                {nz?.reached && (
                  <p>
                    <strong>{repeat.sameAs} already gives a near-zero bill.</strong> {nearZeroClientLine(nz, du)} The quote and proposal say so on {repeat.sameAs}.
                  </p>
                )}
              </section>
            );
          const tier = c.eq.tiers[o.label];
          const pick = (patch: OptionPick) =>
            set((s) => ({ ...s, optionPicks: { ...s.optionPicks, [o.label]: { ...s.optionPicks?.[o.label], ...patch } } }));
          const ownPicks = hasPicks(p, o.label);
          const fails = v.checks.filter((x) => x.blocking).length;
          const warns = v.checks.filter((x) => x.status === 'warn').length;
          const selected = p.selectedOption === o.label;
          return (
            <section key={o.label} className={`card option${selected ? ' selected' : ''}`}>
              <div className="row-between">
                <h2>
                  {o.label === 'Near-zero' ? 'Near-zero bill' : o.label}
                  <QuotePrice row={quoteRows.find((r) => r.label === o.label)} />
                </h2>
                <span className={`pill ${fails ? 'fail' : warns ? 'warn' : 'pass'}`}>
                  {fails ? `${fails} red` : warns ? `${warns} to review` : 'All checks pass'}
                </span>
              </div>
              {showPrices && (
                <AddPriceNote
                  v={v}
                  canEdit={canEdit}
                  open={(itemId) => {
                    set((s) => ({ ...s, selectedOption: o.label }));
                    focusBomPrice(itemId);
                    goto('bom');
                  }}
                />
              )}
              <p className="tier-line">
                <strong>{tier.headline}</strong>
                {ownPicks && (
                  <>
                    {' '}
                    <button
                      className="link small"
                      onClick={() => set((s) => ({ ...s, optionPicks: { ...s.optionPicks, [o.label]: undefined } }))}
                    >
                      Back to {tier.headline.toLowerCase()}
                    </button>
                  </>
                )}
              </p>
              {nz && (
                <p className={`note ${nz.reached ? '' : 'warn'}`}>
                  <strong>Bill after solar:</strong> {nearZeroClientLine(nz, du)}
                  {!nz.reached && ` Worst month about ${peso(nz.highestBillPhp)}.`} Never promise the client ₱0.
                </p>
              )}
              <dl className="option-brief">
                <dt>Size</dt>
                <dd>
                  {num(o.production.kWp, 2)} kWp solar · {o.inverter.acKw} kW inverter ·{' '}
                  {o.batteryCount > 0 ? `${num(o.batteryKwh, 1)} kWh battery` : 'no battery'}
                  {!o.batteryFillsOnAverageDay && o.batteryCount > 0 && <span className="warn small"> (won’t fill on an average day)</span>}
                </dd>
                <dt>Saving</dt>
                <dd>
                  {peso(v.savings.monthlySavingPhp)}/month · covers {pct(v.savings.billCoverage)} of the bill
                </dd>
                <dt>Payback</dt>
                <dd>
                  {/* An unpriced panel, inverter or battery makes the cost (and payback) far too low: don't show it (2026-11-30). */}
                  {!canSeePrices
                    ? 'Shown once the purchasing list is opened'
                    : unpricedMainLines(v).length
                    ? `Needs the ${kindList(unpricedMainLines(v))} price`
                    : Number.isFinite(v.savings.paybackYears)
                      ? `${num(v.savings.paybackYears)} years on equipment`
                      : 'n/a'}
                </dd>
              </dl>
              {showPrices && (
                <SmallItemsNote
                  v={v}
                  open={() => {
                    set((s) => ({ ...s, selectedOption: o.label }));
                    goto('bom');
                  }}
                />
              )}
              {o.limitedBySite && <p className="note warn">The surfaces are full before the bill target: this option uses the panels that fit.</p>}
              {o.unstrung.some((u) => u.panels > 0) && <p className="note warn">Some panels could not be strung on this inverter and were left out.</p>}
              {(o.skippedSurfaces ?? []).map((sk) => (
                <p key={sk.surfaceId} className="note warn">
                  {p.surfaces.find((s) => s.id === sk.surfaceId)?.name ?? sk.surfaceId} is left out: its panels can't be wired to this inverter. The reason is under Project &amp; assumptions, below the wiring.
                </p>
              ))}
              <div className="option-details">
                <Fold title="Equipment and details" as="h3">
                  <p className="muted small">
                    {tier.headline}: {TIER_WHY[tier.kind]}
                    {tier.notes.length > 0 ? ` (${tier.notes.join('; ')})` : ''}.
                  </p>
              {o.label === 'Near-zero' ? (
                <More>
                  Target: only {du}'s fixed charges left ({peso2(nz?.fixedChargesPhp ?? 0)}/month, {nz?.fixedChargesDate}), with the battery for the night +{' '}
                  {a.brownoutReserveKwh} kWh brownout reserve.{' '}
                  {a.exportMode === 'net-metering'
                    ? 'Sized over the year: net-metering credits from the sunny months cover the rainy ones.'
                    : 'Sized on a rainy-season day (sun 20% lower), zero export.'}
                </More>
              ) : (
                <p className="muted">Target {pct(o.targetOffset)} of the bill{o.label === 'Best' ? ` + ${a.brownoutReserveKwh} kWh brownout reserve` : ''}</p>
              )}
              <dl>
                <dt>Panels</dt>
                <dd>
                  {o.production.panels} × {panelLabel(o.panel)} = {num(o.production.kWp, 2)} kWp
                  {showPrices && <LinePrice line={mainLine(v.bom.lines, 'panels', o.panel.id)} />}
                  <RunnerUps
                    items={tier.panelRunnerUps.map((x) => ({
                      id: x.panel.id,
                      text: panelLabel(x.panel),
                      price: !showPrices ? '' : x.unitPricePhp != null ? `${peso(x.unitPricePhp)} each` : 'no price',
                    }))}
                    use={(id) => pick({ panelId: id })}
                    note={`for ${o.label} only`}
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
                  {showPrices && <LinePrice line={mainLine(v.bom.lines, 'inverter', o.inverter.id)} />}
                  <RunnerUps
                    items={(o.inverterRunnerUps ?? []).map((x) => ({ id: x.id, text: x.model, price: showPrices ? priceText(x.id) : '' }))}
                    use={(id) => pick({ inverterId: id })}
                    note={`for ${o.label} only`}
                  />
                </dd>
                <dt>Strings</dt>
                <dd>{o.strings.length ? wiringText(o.strings, p.surfaces, o.inverter.mppts?.map((x) => x.inputs) ?? o.inverter.inputsPerMppt).join('; ') : 'none'}</dd>
                <dt>Battery</dt>
                <dd>
                  {o.batteryCount} × {o.battery.model} = {num(o.batteryKwh, 1)} kWh{!o.batteryFillsOnAverageDay && o.batteryCount > 0 ? ' (won’t fill on an average day)' : ''}
                  {showPrices && o.batteryCount > 0 && <LinePrice line={mainLine(v.bom.lines, 'battery', o.battery.id)} />}
                  <RunnerUps
                    items={tier.batteryRunnerUps.map((x) => ({ id: x.id, text: x.model, price: showPrices ? priceText(x.id, o.batteryCount > 1) : '' }))}
                    use={(id) => pick({ batteryId: id })}
                    note={`for ${o.label} only`}
                  />
                </dd>
                {canSeePrices && v.extraBattery && (
                  <>
                    <dt>{ordinal(v.extraBattery.count)} battery</dt>
                    <dd>{extraBatteryText(v.extraBattery, o.label)}</dd>
                  </>
                )}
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
                {showPrices && (
                  <>
                    <dt>Equipment cost</dt>
                    <dd>{peso(v.bom.totalPhp)}{v.bom.unpricedLines.length ? ` + ${v.bom.unpricedLines.length} items bought elsewhere` : ''}</dd>
                  </>
                )}
                <dt>Surplus</dt>
                <dd>
                  {v.savings.exportMode === 'net-metering'
                    ? v.savings.exportedKwhPerDay > 0
                      ? `${num(v.savings.exportedKwhPerDay)} kWh/day to ${du} · credit ${peso(v.savings.exportCreditMonthlyPhp)}/month${v.savings.exportCreditCapped ? ' (capped at the rest of the bill)' : ''}`
                      : 'none exported'
                    : v.savings.wastedKwhPerDay > 0.05
                      ? `${num(v.savings.wastedKwhPerDay)} kWh/day wasted (zero export)`
                      : 'none wasted'}
                </dd>
              </dl>
                </Fold>
              </div>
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

      <More>
        Saving = energy used straight from the panels plus what the battery shifts to the night, times the rate
        {p.assumptions.exportMode === 'net-metering'
          ? `, plus the net-metering credit for exported surplus at ₱${p.assumptions.exportCreditPhpPerKwh.toFixed(2)}/kWh (${p.assumptions.exportCreditDate})`
          : ' (zero export, no net metering)'}
        . Payback here is on
        equipment cost only; labour, permits and markup come in the quote.
      </More>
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

/**
 * "· ₱412,500 incl. VAT" beside the option name: the full quote price with 12% VAT always in (Billy 2026-12-06),
 * or "price incomplete" when the panels, inverter or battery have no price.
 */
function QuotePrice({ row }: { row?: OptionQuoteRow }) {
  if (!row) return null;
  if (row.unpricedMain.length)
    return (
      <span className="option-price incomplete" title={`No price yet for ${row.unpricedMain.join(', ')}`}>
        {' '}
        · price incomplete
      </span>
    );
  const differs = Math.round(row.totalWithVatPhp) !== Math.round(row.totalPhp);
  const title =
    `Full price: equipment, labour, permits, margin` +
    (row.vatPhp > 0 ? ` and VAT (${peso(row.vatPhp)})` : '') +
    (differs ? `. The quote PDF shows ${peso(row.totalPhp)} because the company is set to Non-VAT on the Company tab.` : ', as on the quote.');
  return (
    <span className="option-price" title={title}>
      {' '}
      · {peso(row.totalWithVatPhp)}
      {row.vatPhp > 0 && <small className="option-price-vat"> incl. VAT</small>}
    </span>
  );
}

/** Under the name of an option with "price incomplete": what has no price, in one line, and where to type it. */
function AddPriceNote({ v, canEdit, open }: { v: Computed['options'][number]; canEdit: boolean; open: (itemId: string) => void }) {
  const main = unpricedMainLines(v);
  if (!main.length) return null;
  return (
    <p className="note warn add-price">
      No {kindList(main)} price yet.{' '}
      {canEdit && (
        <button className="link" onClick={() => open(main[0]!.itemId)}>
          Add your price
        </button>
      )}
    </p>
  );
}

/** One line for all the brackets, lugs and cables with no price. Their names are on the Purchasing list only. */
function SmallItemsNote({ v, open }: { v: Computed['options'][number]; open: () => void }) {
  const n = unpricedSmallCount(v);
  if (!n || unpricedMainLines(v).length) return null;
  return (
    <p className="muted small small-items">
      {n} small item{n === 1 ? '' : 's'} not priced yet, not in this price.{' '}
      <button className="link" onClick={open}>
        See list
      </button>
    </p>
  );
}

/** Why each tier has the equipment it has (Billy 2026-12-02). */
const TIER_WHY: Record<'cheapest' | 'second' | 'top', string> = {
  cheapest: 'lowest-priced panel, battery and inverter that work together and pass every safety check',
  second: 'the 2nd-ranked panel, battery and inverter (best, not cheapest), other brands first',
  top: 'the #1 recommended panel, battery and inverter: durability, efficiency, function, safety, compatibility; price only breaks ties',
};

/** The installer picked equipment on an option card (for one option, or any). */
function hasPicks(p: ProjectState, label?: OptionLabel): boolean {
  const xs = label ? [p.optionPicks?.[label]] : Object.values(p.optionPicks ?? {});
  return xs.some((x) => !!(x && (x.panelId || x.batteryId || x.inverterId)));
}

const priceText = (id: string, each = false) => {
  const x = priceOf(id);
  return x != null ? `${peso(x)}${each ? ' each' : ''}` : 'no price';
};

type PriceLine = { itemId: string; section: string; qty: number; unitPricePhp: number | null; supplier: string | null; priceDate?: string };

/** The purchasing-list line for an option's panels, inverter or battery (the same price the quote uses). */
export function mainLine<L extends PriceLine>(lines: L[], section: 'panels' | 'inverter' | 'battery', id: string): L | undefined {
  const xs = lines.filter((l) => l.section === section && l.qty > 0);
  return xs.find((l) => l.itemId === id) ?? xs[0];
}

/** "₱6,050 each = ₱102,850" (or "₱85,000" for one), or "no price" (Billy 2026-12-10). */
export function linePriceText(line?: PriceLine): string {
  if (!line || line.unitPricePhp == null) return 'no price';
  if (line.qty === 1) return peso(line.unitPricePhp);
  return `${peso(line.unitPricePhp)} each = ${peso(line.unitPricePhp * line.qty)}`;
}

const shortDate = (d: string) =>
  new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** The ₱ amount after the panels, inverter or battery line on an option card, with supplier and price date. */
function LinePrice({ line }: { line?: PriceLine }) {
  const priced = line?.unitPricePhp != null;
  const from = priced && (line!.supplier || line!.priceDate) ? [line!.supplier, line!.priceDate ? shortDate(line!.priceDate) : null].filter(Boolean).join(', ') : '';
  return (
    <div className={`line-price${priced ? '' : ' incomplete'}`}>
      <strong>{linePriceText(line)}</strong>
      {from && <span className="muted small"> · {from}</span>}
    </div>
  );
}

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
            {x.text}{x.price ? ` · ${x.price}` : ''}
          </span>{' '}
          <button className="link small" title={note ? `Use this one ${note}` : 'Use this one'} onClick={() => use(x.id)}>
            Use
          </button>
        </li>
      ))}
    </ol>
  );
}

const monthYear = (ym: string) =>
  new Date(`${ym.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', year: 'numeric', timeZone: 'UTC' });

const ordinal = (n: number) => (n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

/**
 * Doc 02 §6 payback of the option's last battery. Best keeps it for the full night and brownouts
 * even when it is "not worth it" on savings alone (Billy, Dec 5, 2026), so say so next to it.
 */
export function extraBatteryText(x: ExtraBatteryPayback, label: string): string {
  const shifts = `shifts ${num(x.extraShiftedKwhPerDay, 1)} kWh/day more to the night`;
  if (x.paybackYears == null) return `${shifts} · needs a battery price for its payback`;
  if (!Number.isFinite(x.paybackYears)) return `${shifts}: no saving of its own (the surplus is already used)${label === 'Best' ? ', kept for brownout backup' : ''}`;
  const pays = `${shifts} (${peso(x.monthlySavingPhp)}/month) · pays back in ${num(x.paybackYears, 1)} years`;
  return `${pays}, ${x.verdict}${label === 'Best' && x.verdict !== 'worth it' ? ' on savings alone: kept for the full night and brownout backup' : ''}`;
}
