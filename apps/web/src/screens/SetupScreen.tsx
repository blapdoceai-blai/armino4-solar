import { isMeralco, utilityShort, regionOf, batteryInputLabel, starterLoadList, batteryFill, batteryFit, catalog, panelLabel, inverterBatteryFit, specificYield, type BatteryFill, defaultOrientationFactor, suitableInverters, withCompatibility, type Assumptions, type BatterySpec, type PanelSpec, type Surface } from '@armino4/solar-engine';
import { applyBillsToSizing, billDrift, type BillSizing } from '../cloud/bills';
import { priceOf, unpricedMainItems, type Equipment } from '../equipment';
import type { Computed } from '../compute';
import { skippedLines } from '../skipped-text';
import { LoadListCard } from './LoadListCard';
import { BATTERIES, DIRECTIONS, INVERTERS, jobRegion, NEEDS_DATASHEET, newSurfaceId, PANELS, PRICES, SURFACE_TYPES, type ProjectState, type SurfaceInput } from '../state';
import { NumberField } from '../NumberField';
import { RegionSelect } from '../RegionSelect';
import { UtilityPicker } from '../UtilityPicker';
import { num, peso, peso2, wiringText } from '../format';
import { Fold, More } from '../More';
import { Opt, Select } from '../Select';
import type { SelectTag } from '../select-options';

interface Props {
  p: ProjectState;
  set: (fn: (p: ProjectState) => ProjectState) => void;
  /** The panel and battery in use and the recommendation. */
  eq: Equipment;
  compat: { inverterId: string; batteryId: string }[];
  /** Computed designs (null while there is no project). */
  c: Computed | null;
  /** The client's saved electric bills (cloud only), to flag a hand-typed monthly use that no longer matches them. */
  bills?: BillSizing | null;
  /** No quotes left and this client never opened (Billy 8 Dec 2026): no equipment models shown. */
  hideEquipment?: boolean;
}

type NumKey = { [K in keyof Assumptions]-?: Assumptions[K] extends number ? K : never }[keyof Assumptions];

const ASSUMPTION_FIELDS: { key: NumKey; label: string; step: number; unit?: string; pct?: boolean }[] = [
  { key: 'ratePhpPerKwh', label: 'Electric rate', step: 0.01, unit: '₱/kWh' },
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
  { key: 'cloudyFactor', label: 'Cloudy day: solar output', step: 0.05, pct: true },
  { key: 'rainyFactor', label: 'Rainy day: solar output', step: 0.05, pct: true },
  { key: 'backupLoadKw', label: 'Backup load if no brownout loads are ticked', step: 0.5, unit: 'kW' },
];

function NumberInput({ value, onChange, min = 0, label, disabled, integer }: { value: number; onChange: (v: number) => void; step?: number; min?: number; label: string; disabled?: boolean; integer?: boolean }) {
  return <NumberField aria-label={label} value={value} min={min} integer={integer} disabled={disabled} onChange={onChange} />;
}

function uniqueBy<T>(xs: T[], key: (x: T) => string): T[] {
  return xs.filter((x, i) => xs.findIndex((y) => key(y) === key(x)) === i);
}

function FillCell({ f }: { f: BatteryFill }) {
  if (f.hours === null) return <span className="warn">no charge</span>;
  if (!f.fills) return <span className="warn">not full ({pctText(f.reached)})</span>;
  return <>{num(f.hours, 1)} h</>;
}

const pctText = (x: number) => `${Math.round(x * 100)}%`;

/** Step 3: the bill's panel count against what fits on the surfaces; the smaller one goes to sizing. */
function FitSummary({ c, surfaces }: { c: Computed; surfaces: Surface[] }) {
  if (c.preliminary) {
    return <div className="banner warn">No surfaces yet. Sizing shows the bill's recommendation on an ideal roof until you add the client's surfaces; it cannot be saved or quoted.</div>;
  }
  return (
    <div className="stack">
      <Fold title="Panels each option needs vs what fits">
      <table className="fit">
        <thead>
          <tr>
            <th>Option</th>
            <th>Bill needs</th>
            <th>Fits and used</th>
            <th>Bill covered</th>
          </tr>
        </thead>
        <tbody>
          {c.options.map((v) => {
            const need = c.rec.find((r) => r.label === v.option.label)?.panels ?? 0;
            const used = v.option.production.panels;
            return (
              <tr key={v.option.label} className={used < need ? 'short' : ''}>
                <td>{v.option.label}</td>
                <td>{need}</td>
                <td>{used}</td>
                <td>{pctText(v.option.offset)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </Fold>
      <Fold title="Hours of sun to fill the battery to 100%">
      <table className="fit">
        <thead>
          <tr>
            <th>Option</th>
            <th>Battery</th>
            <th>Sunny ({pctText(1)})</th>
            <th>Cloudy ({pctText(c.options[0]?.option.assumptions.cloudyFactor ?? 0.5)})</th>
            <th>Rainy ({pctText(c.options[0]?.option.assumptions.rainyFactor ?? 0.2)})</th>
          </tr>
        </thead>
        <tbody>
          {c.options.map((v) => {
            const o = v.option;
            const a = o.assumptions;
            const fill = (weather: number) =>
              batteryFill({ kWp: o.production.kWp, dailyKwh: o.production.dailyKwh, batteryKwh: o.batteryKwh, dayKwh: c.consumption.dayKwh, inverterKw: o.inverter.acKw, weather, assumptions: a });
            return (
              <tr key={o.label}>
                <td>{o.label}</td>
                <td>{num(o.batteryKwh, 1)} kWh</td>
                {[1, a.cloudyFactor, a.rainyFactor].map((w, i) => (
                  <td key={i}>
                    <FillCell f={fill(w)} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <More>
        From the battery's low cutoff to full, after the house's daytime use. A full-sun day gives about {num(c.options[0]?.option.assumptions.peakSunHours ?? 4.5, 1)} sun
        hours; "not full" shows how far it gets by sunset. Cloudy and rainy outputs are typical values, editable under Assumptions.
      </More>
      </Fold>

      <h3>How the panels are grouped and wired</h3>
      {uniqueBy(c.options, (v) => JSON.stringify(v.option.strings)).map((v) => (
        <div key={v.option.label}>
          <strong>{c.options.filter((x) => JSON.stringify(x.option.strings) === JSON.stringify(v.option.strings)).map((x) => x.option.label).join(' / ')}</strong>
          {' · '}
          {v.option.inverter.model}
          <ul className="wiring">
            {wiringText(v.option.strings, surfaces, v.option.inverter.mppts?.map((x) => x.inputs) ?? v.option.inverter.inputsPerMppt).map((t) => (
              <li key={t}>{t}</li>
            ))}
            {v.option.unstrung.map((u) => (
              <li key={u.surfaceId} className="warn">
                {surfaces.find((x) => x.id === u.surfaceId)?.name ?? u.surfaceId}: {u.panels} panels cannot be grouped on the inverter's inputs
              </li>
            ))}
          </ul>
        </div>
      ))}
      <More>One group (string) per inverter input, equal lengths on each MPPT, and only panels facing the same way share an MPPT.</More>
      {skippedLines(c.options.map((v) => v.option), surfaces).map((t) => (
        <p key={t} className="note warn">
          {t}
        </p>
      ))}
      {c.options.some((v) => v.option.limitedBySite) ? (
        <small className="warn">
          The surfaces are full before the bill's target. Sizing uses the panels that fit. To get closer to the target, add more roof, wall or carport area, or raise the panels that fit on each.
        </small>
      ) : (
        <small>The surfaces hold every panel the bill needs, so sizing uses the bill's count.</small>
      )}
    </div>
  );
}

const FACINGS: { name: string; factor: number }[] = [
  { name: 'Roof or carport', factor: 1 },
  { name: 'Wall E / W / S', factor: 0.5 },
  { name: 'Wall N / NE / NW', factor: 0.3 },
];

/**
 * Where the recommended panels work: for each kind of surface, how much of the bill the
 * recommended counts cover there, and how many panels that surface would need for 100%.
 */
function FacingGuide({ c, p, panelW, maxPvKwp }: { c: Computed; p: ProjectState; panelW: number; maxPvKwp?: number }) {
  const invMax = maxPvKwp ? Math.floor((maxPvKwp * 1000) / panelW) : Infinity;
  const perPanelDaily = (panelW / 1000) * specificYield(p.assumptions);
  const daily = c.consumption.dailyKwh;
  const shown = c.rec.filter((r, i, all) => all.findIndex((x) => x.panels === r.panels) === i);
  if (!(daily > 0)) {
    return (
      <>
        <h3>Where these panels work best</h3>
        <p className="muted small">Enter the client's monthly use (kWh) first: the share each surface covers is worked out from it.</p>
      </>
    );
  }
  return (
    <Fold title="Where these panels work best">
      <table className="fit">
        <thead>
          <tr>
            <th>Surface</th>
            <th>Output per panel</th>
            {shown.map((r) => (
              <th key={r.label}>
                {r.panels} panels cover
              </th>
            ))}
            <th>Panels for 100%</th>
          </tr>
        </thead>
        <tbody>
          {FACINGS.map((f) => (
            <tr key={f.name}>
              <td>{f.name}</td>
              <td>{pctText(f.factor)}</td>
              {shown.map((r) => (
                <td key={r.label}>{pctText(Math.min(9.99, (r.panels * perPanelDaily * f.factor) / daily))}</td>
              ))}
              <td>
                {Math.ceil(daily / (perPanelDaily * f.factor) - 1e-9)}
                {Math.ceil(daily / (perPanelDaily * f.factor) - 1e-9) > invMax ? '*' : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <More>
        Put the panels on a roof or carport for the full harvest. The same panel on a west or east wall makes about half, and on a north wall about a third, so the bill
        needs more panels there. These output factors are editable on each surface below. Step 2 shows what the client's actual surfaces can produce.
        {Number.isFinite(invMax) ? ` * More than the ${invMax} panels one inverter can take: it would need a second inverter.` : ''}
      </More>
    </Fold>
  );
}

const FIT_TAG: Record<'pass' | 'warn' | 'fail', SelectTag[]> = {
  pass: [],
  warn: [{ text: 'Confirm with inverter maker', tone: 'warn' }],
  fail: [{ text: 'Not on inverter list', tone: 'warn' }],
};
const panelName = (x: PanelSpec) => `${panelLabel(x)}${x.tier1 ? ' · Tier 1' : ''}`;
/** Price for this job's quantity, and ₱/W (falls back to the list price). */
const jobPrice = (eq: Equipment, x: PanelSpec): { price: string; unitPrice?: string } => {
  const c = eq.panelRanking.find((r) => r.panel.id === x.id);
  if (!c) return { price: priceText(x.id), unitPrice: perUnit(x.id, x.watts, 'W', 2) };
  if (c.unitPricePhp == null) return { price: 'Price TBD' };
  return { price: peso(c.unitPricePhp), unitPrice: `₱${c.phpPerW!.toFixed(2)}/W` };
};
const panelTags = (eq: Equipment, x: PanelSpec): SelectTag[] => {
  const c = eq.panelRanking.find((r) => r.panel.id === x.id);
  const w = c?.phWarranty ?? 'unknown';
  const tags: SelectTag[] = [];
  if (x.tier1) tags.push({ text: 'Tier 1', tone: 'good' });
  tags.push(w === 'yes' ? { text: 'PH warranty', tone: 'good' } : { text: w === 'no' ? 'No PH warranty' : 'PH warranty not confirmed', tone: 'warn' });
  if (c?.shortOfMinQty) tags.push({ text: `Needs ${c.shortOfMinQty}+ pcs`, tone: 'warn' });
  if (c && !c.fitsRoof) tags.push({ text: 'Less power on this roof', tone: 'warn' });
  return tags;
};
const RECOMMENDED: SelectTag[] = [{ text: 'Recommended', tone: 'info' }];
const priceText = (id: string) => {
  const v = priceOf(id);
  return v == null ? 'Price TBD' : peso(v);
};
const perUnit = (id: string, size: number, unit: string, digits: number) => {
  const v = priceOf(id);
  return v == null || !size ? undefined : `₱${(v / size).toLocaleString('en-PH', { maximumFractionDigits: digits, minimumFractionDigits: digits })}/${unit}`;
};
/** Priced first, cheapest first; unpriced keep their order. */
function byPrice<T extends { id: string }>(xs: T[]): T[] {
  return [...xs].sort((a, b) => (priceOf(a.id) ?? Infinity) - (priceOf(b.id) ?? Infinity));
}
function waiting(type: keyof typeof NEEDS_DATASHEET) {
  if (!NEEDS_DATASHEET[type].length) return null;
  return (
    <optgroup label="Needs its datasheet first">
      {NEEDS_DATASHEET[type].map((id) => (
        <Opt key={id} value={id} disabled title={PRICES.find((x) => x.itemId === id)?.description ?? id} price={priceText(id)} />
      ))}
    </optgroup>
  );
}

const FIT_TEXT = ['is confirmed in writing to work with', 'is named by the maker of', 'takes the same battery voltage as'] as const;

/** The inverter each option got and why, for the Recommended line (each option has its own tier and battery). */
export function inverterSummary(c: Computed | null | undefined, _battery?: Equipment['battery']): { short: string; reason: string } | null {
  const opts = c?.options ?? [];
  if (opts.length === 0) return null;
  const invs = opts.map((v) => v.option.inverter);
  const same = invs.every((x) => x.id === invs[0]!.id);
  const short = same ? invs[0]!.model : opts.map((v) => `${v.option.label} ${v.option.inverter.acKw} kW`).join(', ');
  const each = opts
    .map((v) => {
      const o = v.option;
      const tier = o.label === 'Good' ? 'the cheapest' : o.label === 'Better' ? 'the 2nd pick' : 'the top pick';
      return `${o.label}: ${o.inverter.model} for ${o.production.panels} panels, ${tier} that takes them all and ${FIT_TEXT[inverterBatteryFit(o.inverter, o.battery)]} the ${o.battery.model}`;
    })
    .join('; ');
  return { short, reason: `${each}. Top pick = the smallest that fits; between two of the same size the better one: datasheet-checked, more grid-to-load pass-through, more battery current, more MPPTs; price only after that.` };
}

export function SetupScreen({ p, set, eq, compat, c, bills, hideEquipment = false }: Props) {
  const a = p.assumptions;
  const du = utilityShort(a);
  const drift = billDrift(p, bills ?? null);
  const fromAppliances = a.usageSource === 'appliances';
  const invWithCompat = withCompatibility(INVERTERS, compat);
  const suitable = suitableInverters(invWithCompat, p.supplyPhase, eq.battery);
  const chosenInv = INVERTERS.find((x) => x.id === p.inverterId);
  const invSummary = inverterSummary(c);
  const invChoices = INVERTERS;
  const cheapestBattery = byPrice(BATTERIES).find((x) => priceOf(x.id) != null);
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
            <Select value={p.supplyPhase} onChange={(e) => set((s) => ({ ...s, supplyPhase: e.target.value as ProjectState['supplyPhase'] }))}>
              <option value="single">Single-phase 230 V</option>
              <option value="three">Three-phase</option>
            </Select>
          </label>
          {p.cloud && (
            <label>
              Job site region
              <RegionSelect
                value={p.region ?? ''}
                onChange={(v) => set((s) => ({ ...s, region: v }))}
                blank={p.companyRegion ? `Same as the company (${regionOf(p.companyRegion)?.name ?? p.companyRegion})` : 'Not set (every supplier counts)'}
              />
              <More>Prices come from suppliers that deliver here. Another region's price is used only when no local supplier has the item, and it is marked "add shipping".</More>
            </label>
          )}
          <UtilityPicker a={a} region={jobRegion(p)} onChange={(patch) => set((s) => ({ ...s, assumptions: { ...s.assumptions, ...patch } }))} />
          <div className="full">
            <span>Monthly use from</span>
            <div className="seg" role="group" aria-label="Monthly use from">
              <button type="button" aria-pressed={!fromAppliances} onClick={() => set((s) => ({ ...s, assumptions: { ...s.assumptions, usageSource: 'bill' } }))}>
                Bills
              </button>
              <button
                type="button"
                aria-pressed={fromAppliances}
                onClick={() =>
                  set((s) => ({
                    ...s,
                    assumptions: { ...s.assumptions, usageSource: 'appliances', loadList: s.assumptions.loadList?.length ? s.assumptions.loadList : starterLoadList() },
                  }))
                }
              >
                Appliance list (no bills yet)
              </button>
            </div>
          </div>
          <label>
            Average monthly use (kWh)
            <NumberInput label="Average monthly use" value={p.monthlyKwh} step={1} disabled={fromAppliances} onChange={(v) => set((s) => ({ ...s, monthlyKwh: v }))} />
            <small>
              {fromAppliances ? 'From the appliance list below.' : 'Average of up to 12 bills.'} At {peso2(a.ratePhpPerKwh)} per kWh that is about{' '}
              {peso(p.monthlyKwh * a.ratePhpPerKwh)} a month.
            </small>
            {bills && drift.kwh && (
              <small className="warn-text bill-typed">
                {p.monthlyKwh > 0 ? 'Typed by hand' : 'Not set yet'}: the bills average {num(bills.kwh, 1)} kWh{bills.avg.php != null ? ` (${peso(bills.avg.php)})` : ''}.{' '}
                <button type="button" className="link" onClick={() => set((s) => applyBillsToSizing(s, bills))}>
                  Use the bills
                </button>
              </small>
            )}
          </label>
          <label>
            Or monthly bill (₱)
            <NumberInput
              label="Monthly bill in pesos"
              value={Math.round(p.monthlyKwh * a.ratePhpPerKwh)}
              step={100}
              disabled={fromAppliances}
              onChange={(v) => set((s) => ({ ...s, monthlyKwh: Math.round((v / s.assumptions.ratePhpPerKwh) * 10) / 10 }))}
            />
            <small>{fromAppliances ? 'Estimated: the client has no bills yet.' : 'Converted at the rate below.'}</small>
          </label>
        </div>
      </section>

      {fromAppliances && <LoadListCard p={p} set={set} />}

      {hideEquipment ? (
        <section className="card">
          <h2>Equipment</h2>
          <p>The equipment for each option shows once this client is opened with a plan or a prepaid quote (Plan &amp; billing).</p>
        </section>
      ) : (
      <section className="card">
        <div className="row-between">
          <h2>Equipment</h2>
          {/* Billy 2026-11-30: one tap back to the app's recommendation after trying other models. */}
          {(!eq.panelAuto || !eq.batteryAuto || p.inverterId || Object.values(p.optionPicks ?? {}).some((x) => x && (x.panelId || x.batteryId || x.inverterId))) && (
            <button
              type="button"
              className="ghost small"
              onClick={() => set((s) => ({ ...s, panelId: '', batteryId: '', inverterId: undefined, optionPicks: undefined }))}
            >
              Use recommended equipment
            </button>
          )}
        </div>
        <div className="grid2">
          <label>
            Panel
            <Select value={p.panelId} onChange={(e) => set((s) => ({ ...s, panelId: e.target.value, optionPicks: dropPick(s.optionPicks, 'panelId') }))}>
              <Opt value="" title="Best panel for each option" detail={`Top pick: ${panelLabel(eq.recPanel)}`} {...jobPrice(eq, eq.recPanel)} tags={RECOMMENDED} />
              <optgroup label="Use one panel for every option">
                {(eq.panelRanking.length ? eq.panelRanking.map((x) => x.panel) : byPrice(PANELS)).map((x) => (
                  <Opt key={x.id} value={x.id} title={panelLabel(x)} {...jobPrice(eq, x)} tags={panelTags(eq, x)} />
                ))}
              </optgroup>
              {waiting('panel')}
            </Select>
            {eq.panelReason ? <More label="Why this one?" className="reason">{eq.panelReason}</More> : null}
          </label>
          <label>
            Battery unit
            <Select value={p.batteryId} onChange={(e) => set((s) => ({ ...s, batteryId: e.target.value, optionPicks: dropPick(s.optionPicks, 'batteryId') }))}>
              <Opt
                value=""
                title="Best battery for each option"
                detail={`Top pick: ${eq.recBattery.model}`}
                price={priceText(eq.recBattery.id)}
                unitPrice={perUnit(eq.recBattery.id, eq.recBattery.kwh, 'kWh', 0)}
                tags={RECOMMENDED}
              />
              <optgroup label="Use one battery for every option">
                {byPrice(BATTERIES).map((x) => (
                  <Opt
                    key={x.id}
                    value={x.id}
                    title={x.model}
                    detail={x.model.includes('kWh') ? undefined : `${x.kwh} kWh`}
                    price={priceText(x.id)}
                    unitPrice={perUnit(x.id, x.kwh, 'kWh', 0)}
                    tags={[...(x.id === cheapestBattery?.id ? [{ text: 'Cheapest', tone: 'good' } as const] : []), ...FIT_TAG[batteryFit(x, invWithCompat, p.supplyPhase)]]}
                  />
                ))}
              </optgroup>
              {waiting('battery')}
            </Select>
            {eq.batteryAuto ? <More label="Why this one?" className="reason">{batteryWhy(eq.recBattery, batteryFit(eq.recBattery, invWithCompat, p.supplyPhase))}</More> : null}
          </label>
          <label>
            Inverter
            <Select value={p.inverterId ?? ''} onChange={(e) => set((s) => ({ ...s, inverterId: e.target.value || undefined, optionPicks: dropPick(s.optionPicks, 'inverterId') }))}>
              <Opt value="" title="Best inverter for each option" detail={invSummary?.short} tags={RECOMMENDED} />
              <optgroup label="Use one inverter for every option">
                {byPrice(invChoices).map((x) => (
                  <Opt
                    key={x.id}
                    value={x.id}
                    title={x.model}
                    detail={`${x.model.includes(`${x.acKw} kW`) ? '' : `${x.acKw} kW · `}${x.phase}-phase · ${x.batteryClass ? batteryInputLabel(x) : 'grid-tie, no battery'}`}
                    price={priceText(x.id)}
                    tags={suitable.includes(x) ? [] : [{ text: 'Does not suit this supply or battery', tone: 'warn' }]}
                  />
                ))}
              </optgroup>
              {waiting('inverter')}
            </Select>
            {!chosenInv && invSummary ? <More label="Why this one?" className="reason">{invSummary.reason}</More> : null}
          </label>
        </div>
        {unpricedBatteries(c).length > 0 && (
          <div className="banner warn">
            {unpricedBatteries(c).join(' and ')} {unpricedBatteries(c).length > 1 ? 'have' : 'has'} no price yet. Type its price on the BOM screen before making the quote, or send the supplier's price so it can be
            added for every client.
          </div>
        )}
        {p.inverterId && chosenInv && !suitable.includes(chosenInv) ? (
          <div className="banner fail">
            {chosenInv.model} is {chosenInv.phase}-phase with {chosenInv.batteryClass ? `a ${batteryInputLabel(chosenInv)}` : 'no'} battery input; this client has a{' '}
            {p.supplyPhase}-phase supply and a {eq.battery.nominalV} V battery. The safety checks will fail until you change it.
          </div>
        ) : null}
        <More>
          The app recommends the best equipment, not the cheapest; price only decides between equals. Panels: Tier 1 brands with PH warranty support,
          that fit the roof, then the most power on this roof, then the least power lost in the heat. Batteries: the best fit with the inverter, a model a
          supplier sells, a known brand, then the longest life (cycles × depth of discharge), the longest warranty, and outdoor-rated (IP65). Inverters:
          the smallest that takes all the panels, from a brand the battery maker names; between two of the same size, datasheet-checked specs, more
          pass-through and battery current, more MPPTs. Each option gets its own tier of equipment: Best the top pick, Better the 2nd pick, Good
          the cheapest that works together and passes every safety check (see the Sizing cards). A model picked here goes into every option;
          pick another model only to override it, for example when the client wants the cheapest. The safety checks run on whatever is chosen.
          {eq.panelAuto ? '' : ` Panel: you chose ${panelName(eq.panel)} instead of the recommended ${panelName(eq.recPanel)}.`}
          {eq.batteryAuto ? '' : ` Battery: you chose ${eq.battery.model} instead of the recommended ${eq.recBattery.model}.`}
          {p.inverterId && chosenInv ? ` Inverter: every option uses ${chosenInv.model}.` : ''}
          {' '}Greyed-out models are on the supplier's price list but need their datasheet values before the app can check them.
        </More>
      </section>
      )}

      {c && c.rec.length > 0 && (
        <section className="card">
          <h2>Step 1 · Panels the bill needs</h2>
          <Fold title="Panels per option" as="div">
          <table className="fit">
            <thead>
              <tr>
                <th>Option</th>
                <th>Panels</th>
                {!hideEquipment && <th>Panel model</th>}
                <th>kWp</th>
                <th>Batteries</th>
              </tr>
            </thead>
            <tbody>
              {c.rec.map((r) => (
                <tr key={r.label}>
                  <td>
                    {r.label} ({pctText(r.targetOffset)})
                  </td>
                  <td>{r.panels}</td>
                  {!hideEquipment && <td>{panelLabel(eq.tiers[r.label].panel)}</td>}
                  <td>{r.kWp.toFixed(2)}</td>
                  <td>{r.batteryCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <More>
            From {Math.round(p.monthlyKwh).toLocaleString('en-PH')} kWh a month with each option's own panel, assuming a south-facing or flat roof with room for
            every panel. Next, enter the roof, walls or carport the client really has: the final panel count is what fits there, and that count is used in sizing.
            {c.rec.some((r) => r.cappedByInverter) ? ' Some options hit the inverter’s PV limit before reaching the target.' : ''}
          </More>
          </Fold>
          <FacingGuide c={c} p={p} panelW={eq.panel.watts} maxPvKwp={suitable[0]?.maxPvKwp} />
        </section>
      )}

      <section className="card" id="step-roof">
        <div className="row-between">
          <h2>Step 2 · Roof, wall and carport surfaces</h2>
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
                <Select
                  value={s.type}
                  onChange={(e) => {
                    const type = e.target.value as SurfaceInput['type'];
                    updSurface(s.id, { type, orientationFactor: defaultOrientationFactor(type, s.direction) });
                  }}
                >
                  {SURFACE_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </Select>
              </label>
              <label>
                Faces
                <Select
                  value={s.direction}
                  onChange={(e) => {
                    const direction = e.target.value as SurfaceInput['direction'];
                    updSurface(s.id, { direction, orientationFactor: defaultOrientationFactor(s.type, direction) });
                  }}
                >
                  {DIRECTIONS.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </Select>
              </label>
              <label>
                Output factor
                <NumberInput label="Output factor" value={s.orientationFactor} step={0.05} onChange={(v) => updSurface(s.id, { orientationFactor: v })} />
              </label>
              <label>
                Max panels
                <NumberInput label="Max panels" integer value={s.maxPanels} onChange={(v) => updSurface(s.id, { maxPanels: Math.floor(v) })} />
              </label>
              <label>
                Panels per row
                <NumberInput label="Panels per row" integer value={s.panelsPerRow} min={1} onChange={(v) => updSurface(s.id, { panelsPerRow: Math.max(1, Math.floor(v)) })} />
              </label>
              <button className="ghost danger" aria-label={`Remove ${s.name}`} onClick={() => set((x) => ({ ...x, surfaces: x.surfaces.filter((y) => y.id !== s.id) }))}>
                Remove
              </button>
            </div>
          ))}
        </div>
        <More>Phase 1 uses the panel count that fits each surface. Walls facing west or east produce about 50% of a roof panel; north walls about 30%.</More>
        {c && c.rec.length > 0 && <FitSummary c={c} surfaces={p.surfaces} />}
      </section>

      <section className="card">
        <h2>Assumptions</h2>
        <Fold title="Rate, sun hours, derating and the other inputs" as="div">
        <More>
          Every number in the app comes from these. Rate dated {a.rateDate}; look it up again each month.
          {fromAppliances ? ' The night share comes from the appliance list while usage is from appliances.' : ''}
        </More>
        <div className="grid3">
          {ASSUMPTION_FIELDS.map((f) => (
            <label key={f.key}>
              {f.label}
              <div className="with-unit">
                <NumberInput
                  label={f.label}
                  disabled={fromAppliances && f.key === 'nightShare'}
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
        </Fold>
        <h3>Surplus solar</h3>
        <div className="grid3">
          <label>
            What happens to surplus
            <Select
              aria-label="What happens to surplus"
              value={a.exportMode}
              onChange={(e) => set((s) => ({ ...s, assumptions: { ...s.assumptions, exportMode: e.target.value === 'net-metering' ? 'net-metering' : 'zero' } }))}
            >
              <option value="zero">Zero export (no credit)</option>
              <option value="net-metering">Net metering ({du} credits exports)</option>
            </Select>
          </label>
          {a.exportMode === 'net-metering' && (
            <>
              <label>
                Export credit
                <div className="with-unit">
                  <NumberInput
                    label="Export credit"
                    value={a.exportCreditPhpPerKwh}
                    step={0.01}
                    onChange={(v) => set((s) => ({ ...s, assumptions: { ...s.assumptions, exportCreditPhpPerKwh: v } }))}
                  />
                  <span>₱/kWh</span>
                </div>
              </label>
              <label>
                Credit date
                <input
                  value={a.exportCreditDate}
                  onChange={(e) => set((s) => ({ ...s, assumptions: { ...s.assumptions, exportCreditDate: e.target.value } }))}
                />
              </label>
            </>
          )}
          <label>
            Fixed charges
            <div className="with-unit">
              <NumberInput
                label="Fixed charges"
                value={a.fixedChargesPhpPerMonth ?? 25.76}
                step={0.01}
                onChange={(v) => set((s) => ({ ...s, assumptions: { ...s.assumptions, fixedChargesPhpPerMonth: v } }))}
              />
              <span>₱/month</span>
            </div>
          </label>
          <label>
            Fixed charges date
            <input
              value={a.fixedChargesDate ?? '2026-11'}
              onChange={(e) => set((s) => ({ ...s, assumptions: { ...s.assumptions, fixedChargesDate: e.target.value } }))}
            />
          </label>
        </div>
        <More>
          {isMeralco(a)
            ? 'Meralco fixed charges stay on every bill while the house is connected (Nov 2026: metering ₱6.00 + supply ₱17.00 per month, plus VAT).'
            : `${du} fixed charges (metering, supply or customer charge) stay on every bill while the house is connected. Until you read them off the client's bill, Meralco's Nov 2026 figure is used as an estimate.`}{' '}
          The Near-zero bill option is sized so only these remain; check the amount against the client's own bill.
        </More>
        <More>
          {a.exportMode === 'net-metering'
            ? `Net metering: what the house and battery can't use goes to ${du} and is credited at ₱${a.exportCreditPhpPerKwh.toFixed(2)}/kWh (${du}'s generation charge, dated ${a.exportCreditDate}), not the full ₱${a.ratePhpPerKwh.toFixed(2)} rate. Credits only reduce the bill. The client needs ${du}'s net-metering approval and a bidirectional meter (systems up to 100 kW, ERC rules for every utility and cooperative).`
            : `Zero export: the surplus the battery can’t store is wasted and earns nothing. Switch to net metering if the client will apply for it with ${du}.`}
        </More>
        <small>
          Effective yield {num(a.peakSunHours * a.derating, 2)} kWh per kWp per day ({a.peakSunHours} h × {Math.round(a.derating * 100)}%).
        </small>
      </section>
    </div>
  );
}

/** One line on why the recommended battery was picked (Billy 2026-12-01: the best, not the cheapest). */
function batteryWhy(b: BatterySpec, fit: 'pass' | 'warn' | 'fail'): string {
  const parts = [
    fit === 'pass' ? 'confirmed on the inverter maker\'s list' : fit === 'warn' ? `${b.brand}'s datasheet names the inverter brand (confirm in writing)` : 'no inverter here confirms it',
  ];
  if (b.cycleLife != null && b.dodPct != null) parts.push(`${b.cycleLife.toLocaleString('en-PH')} cycles at ${b.dodPct}% depth of discharge`);
  else parts.push('cycle life not on file');
  if (b.warrantyYears != null) parts.push(`${b.warrantyYears}-year warranty`);
  if (b.ip) parts.push(b.ip === 'IP65' || b.ip === 'IP66' ? `${b.ip}, can go outdoors` : `${b.ip}, indoors only`);
  return parts.join(', ') + '. Price only decides between equals.';
}

/** A pick here goes into every option, so it replaces that item's per-option picks (Use buttons on the Sizing cards). */
function dropPick(picks: ProjectState['optionPicks'], key: 'panelId' | 'batteryId' | 'inverterId'): ProjectState['optionPicks'] {
  if (!picks) return picks;
  return Object.fromEntries(Object.entries(picks).map(([label, x]) => [label, x ? { ...x, [key]: undefined } : x]));
}

/** Batteries some option uses that have no price yet. */
function unpricedBatteries(c: Computed | null | undefined): string[] {
  return [...new Set((c?.options ?? []).flatMap((v) => unpricedMainItems(v.bom.lines, [v.option.battery.id]).length > 0 ? [v.option.battery.model] : []))];
}
