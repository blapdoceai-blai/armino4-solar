// Doc 08 sections 2–11 on the client proposal page, from the option's frozen `story` (engine proposalStory).
// Every number here was computed on the server when the link was made; the page only lays it out.
import { useState } from 'react';
import type { ClientPricing, EquipmentCard, PublicOption, PublicProposal, Season, ServiceTerms, Story, StoryHour } from './view';
import { Select } from '../Select';

const peso = (x: number) => (x < 0 ? '−₱' : '₱') + Math.abs(Math.round(x)).toLocaleString('en-PH');
const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;
const short = (x: number) => (x >= 1e6 ? `₱${(x / 1e6).toFixed(x >= 1e7 ? 0 : 1)}M` : x >= 1e3 ? `₱${Math.round(x / 1e3)}k` : peso(x));
const hourLabel = (h: number) => (h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`);

/** The years as words: 4.6 → "about 4.6 years". */
const yearsText = (y: number | null) => (y == null ? 'not within 25 years' : `about ${y.toFixed(1)} years`);

// ---------------------------------------------------------------- 2. Rent vs own

export function RentVsOwn({ s }: { s: Story }) {
  const f = s.financing;
  return (
    <section className="card">
      <h2>Keep renting your power, or own it</h2>
      <div className="pp-vs">
        <div className="pp-vs-card rent">
          <div className="pp-vs-title">Keep paying {duOf(s)}</div>
          <div className="pp-big">{peso(s.meralco10yrPhp)}</div>
          <div className="small muted">over 10 years</div>
          <div className="pp-mid">{peso(s.meralco25yrPhp)}</div>
          <div className="small muted">over 25 years</div>
          <p className="small">What you own after: nothing.</p>
        </div>
        <div className="pp-vs-card own">
          <div className="pp-vs-title">Own your system</div>
          <div className="pp-big">{peso(s.pricePhp)}</div>
          <div className="small muted">{f ? `or ${peso(f.downPaymentPhp)} down, then ${peso(f.monthlyPaymentPhp)} × ${f.months} months` : 'one-time price'}</div>
          <div className="pp-mid">{s.payback.calendarYear ? `Pays for itself in ${s.payback.calendarYear}` : 'Payback beyond 25 years'}</div>
          <div className="small muted">
            {yearsText(s.payback.years)}
            {s.settings.netMetering ? ', counting the wait for net metering' : ''}
          </div>
          <p className="small">
            Net savings over 25 years: <strong>{peso(s.netSavingsPhp)}</strong>
          </p>
        </div>
      </div>
      <p className="small muted">
        {duOf(s)} totals assume the rate rises {pct(s.settings.escalation)} a year (an assumption, not a forecast). Net savings are 25 years of savings minus
        the price{f && f.interestPhp > 0 ? ', the financing interest' : ''} and any battery replacement listed in the assumptions.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- 3. Bill chart

export function BillChart({ s }: { s: Story }) {
  const W = 340;
  const H = 180;
  const pad = { l: 44, r: 6, t: 8, b: 22 };
  const top = Math.max(...s.bills.map((b) => b.paidBeforePhp + b.billPhp));
  // Round axis steps: 1, 2 or 5 × a power of ten.
  const raw = top / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const max = Math.ceil(top / step) * step;
  const bw = (W - pad.l - pad.r) / s.bills.length;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  return (
    <section className="card">
      <h2>What {duOf(s)} would cost you</h2>
      <svg className="pp-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Bills from ${s.bills[0]?.year} to ${s.bills[s.bills.length - 1]?.year}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 4} y={y(t) + 3} textAnchor="end" className="axis">
              {short(t)}
            </text>
          </g>
        ))}
        {s.bills.map((b, i) => {
          const x = pad.l + i * bw + bw * 0.15;
          const w = bw * 0.7;
          return (
            <g key={b.year}>
              <title>{`${b.year}: ${peso(b.billPhp)} that year, ${peso(b.paidBeforePhp)} already paid before`}</title>
              <rect x={x} y={y(b.paidBeforePhp)} width={w} height={y(0) - y(b.paidBeforePhp)} className="paid" />
              <rect x={x} y={y(b.paidBeforePhp + b.billPhp)} width={w} height={y(b.paidBeforePhp) - y(b.paidBeforePhp + b.billPhp)} className="year" rx={1} />
              {i % 2 === 0 && (
                <text x={x + w / 2} y={H - 6} textAnchor="middle" className="axis">
                  {b.year}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="pp-legend small">
        <span><i className="sw year" /> That year's bills</span>
        <span><i className="sw paid" /> Already paid in earlier years</span>
      </div>
      <p className="small muted">
        Your bill today: {peso(s.billTodayPhp)}/month ({s.monthlyUseKwh.toLocaleString('en-PH')} kWh at ₱{s.ratePhpPerKwh.toFixed(2)}/kWh
        {s.energyBillPhp != null && s.energyBillPhp !== s.billTodayPhp ? ` = ${peso(s.energyBillPhp)}, plus ${peso(s.savings.fixedChargesPhp)} fixed charges` : ''}). Assumption: the rate rises{' '}
        {pct(s.settings.escalation)} a year.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- 4. Savings in two stages, 5. cost per kWh

/** The month-by-month spread around the average. A range only reads true when the average sits inside it. */
function monthRangeText(v: Story['savings'], avg: number, nm: boolean): string {
  const lo = v.lowMonthPhp;
  const hi = v.highMonthPhp;
  if (lo == null || hi == null || hi - lo < 1) return '';
  const after = nm ? ' after approval' : '';
  if (avg >= hi - 1) return `; the rainiest months can save less, down to about ${peso(lo)}${after}`;
  if (avg <= lo + 1) return `; the sunniest months can save more, up to about ${peso(hi)}${after}`;
  return `: about ${peso(lo)} to ${peso(hi)} a month${after}`;
}

export function Savings({ s }: { s: Story }) {
  const v = s.savings;
  const nm = s.settings.netMetering;
  return (
    <section className="card">
      <h2>Your monthly bill</h2>
      <div className="pp-stages">
        <div>
          <div className="small muted">Today</div>
          <div className="pp-mid">{peso(s.billTodayPhp)}</div>
        </div>
        <div>
          <div className="small muted">{nm ? `With solar, first ${s.settings.netMeteringWaitMonths} months (before net metering)` : 'With solar'}</div>
          <div className="pp-mid">{peso(v.newBillBeforePhp)}</div>
          <div className="small pp-save">saves {peso(v.savingBeforePhp)}/month</div>
        </div>
        {nm && (
          <div>
            <div className="small muted">After net metering approval</div>
            <div className="pp-mid">{peso(v.newBillAfterPhp)}</div>
            <div className="small pp-save">saves {peso(v.savingAfterPhp)}/month</div>
          </div>
        )}
      </div>
      <p className="small">
        {v.matchesQuote ? 'The same monthly saving as your quotation, as a yearly average' : 'Averages over a year'} (sunny months save more, rainy months less
        {monthRangeText(v, nm ? v.savingAfterPhp : v.savingBeforePhp, nm)}
        ). Fixed charges of {peso(v.fixedChargesPhp)}/month stay on the bill
        {v.reachesFixedCharges ? '; in some months the bill comes down to just these' : ''}.
        {nm && ` Before approval, solar sent to the grid earns nothing. After, each exported kWh earns a credit of ₱${s.exportCreditPhpPerKwh.toFixed(2)}, not the full ₱${s.ratePhpPerKwh.toFixed(2)} rate.`}
        {nm && v.creditCarriedYearEndPhp > 0 && ` Credits you don't use carry over to the next bill (about ${peso(v.creditCarriedYearEndPhp)} at year end); they are not paid in cash.`}
      </p>
      <p className="small">
        First-year savings: <strong>{peso(s.year1SavingPhp)}</strong>
        {nm ? ` (${s.settings.netMeteringWaitMonths} months before approval, the rest after)` : ''}.
      </p>
      {s.financing && (
        <p className="small">
          Financing example: {peso(s.financing.monthlyPaymentPhp)}/month for {s.financing.months} months vs savings of about {peso(nm ? v.savingAfterPhp : v.savingBeforePhp)}/month
          {s.financing.netMonthlyPhp > 0 ? ` (you add about ${peso(s.financing.netMonthlyPhp)}/month while paying)` : ' (the savings cover the payment)'}.
          {s.paybackFinanced?.calendarYear ? ` With financing it pays for itself in ${s.paybackFinanced.calendarYear}.` : ''}
        </p>
      )}
      {s.lcoePhpPerKwh != null && (
        <>
          <h3>Cost per kWh</h3>
          <div className="pp-stages">
            <div>
              <div className="small muted">{duOf(s)} today</div>
              <div className="pp-mid">₱{s.ratePhpPerKwh.toFixed(2)}</div>
            </div>
            <div>
              <div className="small muted">Your solar over 25 years</div>
              <div className="pp-mid">₱{s.lcoePhpPerKwh.toFixed(2)}</div>
              {s.timesCheaper && s.timesCheaper > 1 && <div className="small pp-save">about {s.timesCheaper.toFixed(1)}× cheaper</div>}
            </div>
          </div>
          <p className="small muted">Solar cost per kWh = price and listed costs over 25 years ÷ the solar kWh you use{nm ? ' or export' : ''} in that time.</p>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- 6. A day with your system

/** The client's utility on the page; links made before 2026-12-07 are Meralco. */
const duOf = (s: Story) => s.utility || 'Meralco';

const SERIES: { key: keyof StoryHour; label: string; cls: string; below?: boolean }[] = [
  { key: 'direct', label: 'Solar used directly', cls: 'direct' },
  { key: 'battOut', label: 'From battery', cls: 'battout' },
  { key: 'grid', label: 'From Meralco', cls: 'grid' },
  { key: 'battIn', label: 'Solar charging the battery', cls: 'battin', below: true },
  { key: 'export', label: 'Solar sent to the grid', cls: 'export', below: true },
];

export function DayChart({ s, hasBattery }: { s: Story; hasBattery: boolean }) {
  const [season, setSeason] = useState<Season>('average');
  const d = s.days[season];
  const W = 340;
  const H = 210;
  const pad = { l: 30, r: 4, t: 6, b: 18 };
  const up = Math.max(1, ...d.hours.map((h) => h.direct + h.battOut + h.grid));
  const down = Math.max(0.0001, ...d.hours.map((h) => h.battIn + h.export));
  const span = up + down;
  const zero = pad.t + (H - pad.t - pad.b) * (up / span);
  const k = (H - pad.t - pad.b) / span;
  const bw = (W - pad.l - pad.r) / 24;
  const series = SERIES.map((x) => (x.key === 'grid' ? { ...x, label: `From ${duOf(s)}` } : x)).filter((x) => hasBattery || (x.key !== 'battIn' && x.key !== 'battOut'));
  const exportLabel = s.settings.netMetering ? 'Solar sent to the grid' : 'Solar not used (no export)';
  return (
    <section className="card">
      <div className="row-between">
        <h2>A day with your system</h2>
        <div className="pp-seg" role="radiogroup" aria-label="Season">
          {(['dry', 'average', 'rainy'] as const).map((x) => (
            <button key={x} role="radio" aria-checked={season === x} className={season === x ? 'on' : ''} onClick={() => setSeason(x)}>
              {x === 'dry' ? 'Dry season' : x === 'rainy' ? 'Rainy season' : 'Average'}
            </button>
          ))}
        </div>
      </div>
      <svg className="pp-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={d.caption}>
        <line x1={pad.l} x2={W - pad.r} y1={zero} y2={zero} className="zero" />
        <text x={pad.l - 3} y={pad.t + 8} textAnchor="end" className="axis">
          {up.toFixed(1)}
        </text>
        <text x={pad.l - 3} y={zero + 3} textAnchor="end" className="axis">
          0
        </text>
        <text x={pad.l - 3} y={H - pad.b} textAnchor="end" className="axis">
          {down >= 0.05 ? down.toFixed(1) : ''}
        </text>
        {d.hours.map((h) => {
          const x = pad.l + h.hour * bw + 0.5;
          let yUp = zero;
          let yDown = zero;
          return (
            <g key={h.hour}>
              <title>
                {`${hourLabel(h.hour)}: use ${h.load.toFixed(1)} kWh · solar direct ${h.direct.toFixed(1)} · battery ${h.battOut.toFixed(1)} · ${duOf(s)} ${h.grid.toFixed(1)}` +
                  (hasBattery ? ` · charging ${h.battIn.toFixed(1)} · battery ${h.soc}%` : '') +
                  ` · to grid ${h.export.toFixed(1)}`}
              </title>
              {series.map((sr) => {
                const v = h[sr.key] as number;
                if (v <= 0) return null;
                const hgt = v * k;
                if (sr.below) {
                  const r = <rect key={sr.key} x={x} y={yDown} width={bw - 1} height={hgt} className={`s-${sr.cls}`} />;
                  yDown += hgt;
                  return r;
                }
                yUp -= hgt;
                return <rect key={sr.key} x={x} y={yUp} width={bw - 1} height={hgt} className={`s-${sr.cls}`} />;
              })}
              {h.hour % 3 === 0 && (
                <text x={x + bw / 2} y={H - 5} textAnchor="middle" className="axis">
                  {hourLabel(h.hour)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="pp-legend small">
        {series.map((sr) => (
          <span key={sr.key}>
            <i className={`sw s-${sr.cls}`} /> {sr.key === 'export' ? exportLabel : sr.label}
          </span>
        ))}
      </div>
      <p className="small muted">kWh each hour. Above the line: where your power comes from. Below: where extra solar goes.</p>
      <p>
        <strong>{d.caption}</strong>
      </p>
      <p className="small muted">
        This day: solar {d.totals.solar.toFixed(1)} kWh, use {d.totals.load.toFixed(1)} kWh, from {duOf(s)} {d.totals.grid.toFixed(1)} kWh. A model of a typical day, not a
        measurement; weather and your habits change it.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- 8. Engineering

export function Engineering({ o }: { o: PublicOption }) {
  const checks = o.checks ?? [];
  if (!checks.length) return null;
  const fails = checks.filter((c) => c.status === 'fail').length;
  const icon = (s: string) => (s === 'pass' ? '✓' : s === 'warn' ? '!' : s === 'reviewed' ? '✓*' : '✗');
  return (
    <section className="card">
      <details>
        <summary>Engineering: {checks.length} safety checks{fails ? `, ${fails} not passed` : ', all passed or reviewed'}</summary>
        <p className="small muted">
          Each design is checked against the Philippine Electrical Code rules our engineers use: string voltages in hot and cold weather against the inverter's limits,
          current per input, panel-to-inverter ratio, single or three phase, and the battery type and compatibility.
        </p>
        <ul className="pp-checks small">
          {checks.map((c, i) => (
            <li key={i} className={`c-${c.status}`}>
              <span aria-hidden>{icon(c.status)}</span> {c.message}
            </li>
          ))}
        </ul>
        {checks.some((c) => c.status === 'reviewed') && <p className="small muted">✓* reviewed and accepted by the engineer, with a written reason.</p>}
        <p className="small muted">The permit drawings (E-1 to E-7) are prepared for review and must be signed and sealed by a licensed PEE before permit submission.</p>
      </details>
    </section>
  );
}

// ---------------------------------------------------------------- 7. Your system

/** Doc 08 §7: one card per main item. Badges only appear when dated data backs them (engine proposal-badges.ts). */
export function YourSystem({ cards }: { cards: EquipmentCard[] }) {
  if (!cards.length) return null;
  return (
    <section className="card">
      <h2>Your system</h2>
      <div className="pp-cards">
        {cards.map((c) => (
          <div key={c.item} className="pp-eqcard">
            <div className="small muted">{c.title}</div>
            <strong>
              {c.qty > 1 ? `${c.qty} × ` : ''}
              {c.name}
            </strong>
            {c.size && <div className="small">{c.size}</div>}
            <div className="small">Warranty: {c.warranty}</div>
            {c.badges.length > 0 && (
              <>
                <div className="pp-badges">
                  {c.badges.map((b) => (
                    <span key={b.key} className={`pill pp-badge pp-badge-${b.key}`}>
                      ✓ {b.label}
                    </span>
                  ))}
                </div>
                <ul className="small muted pp-badge-notes">
                  {c.badges.map((b) => (
                    <li key={b.key}>{b.detail}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 9. Net metering and permits

export function Timeline({ s }: { s: Story }) {
  const steps = [
    ['Plans signed and sealed by a licensed PEE', 'about 1 week'],
    ['Electrical permit from your city or municipality', 'about 3 working days (JMC 001 s. 2026)'],
    ['Installation', 'a few days, depending on the system'],
    ['Final electrical inspection (CFEI)', 'about 7 working days'],
    ...(s.settings.netMetering
      ? [
          [`Net metering application to ${duOf(s)}`, 'after the CFEI'],
          [`${duOf(s)} installs the two-way meter`, `we assume about ${s.settings.netMeteringWaitMonths} months from switch-on in the numbers above`],
        ]
      : []),
  ];
  return (
    <section className="card">
      <h2>{s.settings.netMetering ? 'Permits and net metering' : 'Permits'}</h2>
      <ol className="pp-steps">
        {steps.map(([what, when]) => (
          <li key={what}>
            <strong>{what}</strong>
            <span className="small muted">{when}</span>
          </li>
        ))}
      </ol>
      <p className="small muted">Typical times only. Approval is up to the city and {duOf(s)}, so dates are not promised.</p>
    </section>
  );
}

// ---------------------------------------------------------------- 10. Service, price breakdown, terms of payment, maintenance

export function Service({ t, o }: { t: ServiceTerms | null | undefined; o: PublicOption }) {
  const rows: [string, string][] = [];
  if (t?.workmanshipYears != null) rows.push(['Workmanship warranty', `${t.workmanshipYears} year${t.workmanshipYears === 1 ? '' : 's'}`]);
  if (t?.responseHours != null) rows.push(['We answer a service call within', `${t.responseHours} hours`]);
  if (t?.onsiteHours != null) rows.push(['On site within', `${t.onsiteHours} hours`]);
  if (t?.monitoring != null) rows.push(['Online monitoring', t.monitoring ? 'Included' : 'Not included']);
  if (t?.coverage) rows.push(['What is covered', t.coverage]);
  return (
    <section className="card">
      <h2>Service and warranty</h2>
      {rows.length > 0 && (
        <dl>
          {rows.map(([k, v]) => (
            <div key={k} className="pp-dl">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <h3>Equipment warranties</h3>
      <dl>
        {o.warranties.filter((r) => !(t?.workmanshipYears != null && /workmanship/i.test(r.label))).map((r) => (
          <div key={r.label} className="pp-dl">
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function PriceTerms({ p }: { p: ClientPricing }) {
  return (
    <section className="card">
      {p.categories.length > 0 ? (
        <>
          <h2>Full price breakdown</h2>
          <table className="pp-price">
            <tbody>
              {p.categories.map((c) => (
                <tr key={c.key}>
                  <td>{c.label}</td>
                  <td className="num">{peso(c.amountPhp)}</td>
                </tr>
              ))}
              {p.included.map((c) => (
                <tr key={c.label} className="muted">
                  <td>{c.label}</td>
                  <td className="num">{c.value}</td>
                </tr>
              ))}
              <tr className="pp-sum">
                <td>Total</td>
                <td className="num">{peso(p.sellingPricePhp)}</td>
              </tr>
            </tbody>
          </table>
        </>
      ) : (
        // Total only (6 Dec 2026): what the total includes is described in "your system" above.
        <>
          <h2>Price and terms of payment</h2>
          <table className="pp-price">
            <tbody>
              <tr className="pp-sum">
                <td>Total price</td>
                <td className="num">{peso(p.sellingPricePhp)}</td>
              </tr>
            </tbody>
          </table>
        </>
      )}
      {p.milestones.length > 0 && (
        <>
          {p.categories.length > 0 && <h3>Terms of payment</h3>}
          <table className="pp-price">
            <tbody>
              {p.milestones.map((m) => (
                <tr key={m.no}>
                  <td>
                    {m.no}. {m.label}
                    <div className="small muted">{m.due}</div>
                  </td>
                  <td className="num">{peso(m.amountPhp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {p.taxNote && <p className="small muted">{p.taxNote}</p>}
      {p.maintenance && (
        <>
          <h3>Maintenance plan</h3>
          <p className="small">{p.maintenance.text}</p>
        </>
      )}
      {p.guarantee && (
        <>
          <h3>Installation-time guarantee</h3>
          <p className="small">{p.guarantee.text}</p>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- 11. Assumptions

export function Assumptions({ s, o }: { s: Story; o: PublicOption }) {
  return (
    <section className="card">
      <details>
        <summary>What these numbers rest on</summary>
        <ul className="small">
          {s.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
          {o.assumptions
            .filter((a) => !/rate|sun hours|night/i.test(a))
            .map((a) => (
              <li key={a}>{a}</li>
            ))}
        </ul>
        <p className="small muted">Savings and production are estimates from these assumptions, not promises.</p>
      </details>
    </section>
  );
}

// ---------------------------------------------------------------- 12. Sticky bar with Save / Book / PDF

export function StickyBar({ s, o, onSave, onBook }: { s: Story; o: PublicOption; onSave: () => void; onBook: () => void }) {
  const monthly = s.settings.netMetering ? s.savings.savingAfterPhp : s.savings.savingBeforePhp;
  return (
    <div className="pp-sticky" role="region" aria-label="Summary">
      <div className="pp-sticky-in">
        <div className="pp-sticky-nums">
          <span>
            <strong>{peso(o.totalPhp)}</strong> {o.label}
          </span>
          <span>{s.payback.years != null ? `payback ~${s.payback.years.toFixed(1)} yrs` : 'payback > 25 yrs'}</span>
          <span>saves ~{peso(monthly)}/mo{s.settings.netMetering ? ' after net metering' : ''}</span>
        </div>
        <div className="pp-sticky-btns">
          <button onClick={onSave}>Save proposal</button>
          <button className="primary" onClick={onBook}>
            Book site visit
          </button>
        </div>
      </div>
    </div>
  );
}

/** All doc 08 money sections for one option, in the order of doc 08 §1. */
export function MoneyStory({ data, o }: { data: PublicProposal; o: PublicOption }) {
  const s = o.story;
  if (!s) return null;
  return (
    <>
      <RentVsOwn s={s} />
      <BillChart s={s} />
      <Savings s={s} />
      <DayChart s={s} hasBattery={o.headline.battery !== 'None'} />
      {o.cards && <YourSystem cards={o.cards} />}
      <Engineering o={o} />
      <Timeline s={s} />
      <Service t={data.content.service} o={o} />
      {o.pricing && <PriceTerms p={o.pricing} />}
      <Assumptions s={s} o={o} />
    </>
  );
}

// ---------------------------------------------------------------- Save / Book forms (doc 08 §7)

export function RequestForm({
  kind,
  company,
  onSend,
  onClose,
}: {
  kind: 'save' | 'book';
  company: string;
  onSend: (f: { name: string; mobile: string; email: string; date: string; time: string; note: string }) => Promise<void>;
  onClose: () => void;
}) {
  const [f, setF] = useState({ name: '', mobile: '', email: '', date: '', time: 'any', note: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const tomorrow = new Date(Date.now() + 8 * 3600e3 + 24 * 3600e3).toISOString().slice(0, 10);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onSend(f);
      setDone(true);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card pp-accept pp-request" id="pp-request">
      <div className="row-between">
        <h2>{kind === 'book' ? 'Book a site visit' : 'Save this proposal'}</h2>
        <button onClick={onClose} aria-label="Close">✕</button>
      </div>
      {done ? (
        <p>
          {kind === 'book'
            ? `Thank you. ${company} will confirm the visit with you.`
            : `Saved. ${company} has your contact details, and you can open this link any time until it expires.`}
        </p>
      ) : (
        <>
          <p className="small muted">
            {kind === 'book' ? 'An engineer checks your roof, panel board and meter. ' : ''}We only use your details to contact you about this proposal.
          </p>
          <label>
            Your name
            <input value={f.name} onChange={set('name')} autoComplete="name" maxLength={120} />
          </label>
          <label>
            Mobile number
            <input value={f.mobile} onChange={set('mobile')} autoComplete="tel" inputMode="tel" maxLength={20} />
          </label>
          <label>
            Email (optional if you gave a mobile number)
            <input type="email" value={f.email} onChange={set('email')} autoComplete="email" inputMode="email" />
          </label>
          {kind === 'book' && (
            <div className="row">
              <label>
                Preferred date
                <input type="date" min={tomorrow} value={f.date} onChange={set('date')} />
              </label>
              <label>
                Time
                <Select value={f.time} onChange={set('time')}>
                  <option value="any">Any time</option>
                  <option value="morning">Morning</option>
                  <option value="afternoon">Afternoon</option>
                </Select>
              </label>
            </div>
          )}
          <label>
            Note (optional)
            <input value={f.note} onChange={set('note')} maxLength={500} />
          </label>
          {err && <div className="banner fail">{err}</div>}
          <button className="primary pp-go" disabled={busy || (!f.mobile.trim() && !f.email.trim()) || (kind === 'book' && !f.date)} onClick={send}>
            {busy ? 'Sending…' : kind === 'book' ? 'Request the visit' : 'Save and send my details'}
          </button>
        </>
      )}
    </section>
  );
}
