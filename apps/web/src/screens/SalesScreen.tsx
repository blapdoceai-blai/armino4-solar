import { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { listRealClients, loadSalesDashboard, setClientTest, type SalesDashboard, type SalesMonth, type Stage } from '../cloud/sales';
import { num, peso } from '../format';
import { JobMarginsCard } from './JobMarginsCard';
import { Select } from '../Select';

const STAGES: { id: Stage; name: string; help: string }[] = [
  { id: 'lead', name: 'Leads', help: 'No quote sent yet' },
  { id: 'quoted', name: 'Quoted', help: 'Quote sent, waiting for the client' },
  { id: 'signed', name: 'Signed', help: 'Signed online or marked Approved' },
  { id: 'permits', name: 'Permits', help: 'Permit or utility (net-metering) step under way' },
  { id: 'installing', name: 'Installing', help: 'Installation job open' },
  { id: 'commissioned', name: 'Commissioned', help: 'Commissioned or handed over' },
  { id: 'lost', name: 'Lost or expired', help: 'Rejected, or the quote ran past its valid-until date' },
];
const stageName = (s: Stage) => STAGES.find((x) => x.id === s)?.name ?? s;

type Metric = 'revenue_php' | 'kwp_sold' | 'deals_won' | 'quotes_sent';
const METRICS: { id: Metric; name: string; fmt: (x: number) => string }[] = [
  { id: 'revenue_php', name: 'Signed revenue', fmt: (x) => peso(x) },
  { id: 'kwp_sold', name: 'kWp sold', fmt: (x) => `${num(x, 1)} kWp` },
  { id: 'deals_won', name: 'Deals won', fmt: (x) => String(x) },
  { id: 'quotes_sent', name: 'Quotes sent', fmt: (x) => String(x) },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (ym: string, withYear = false) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return `${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
};
const shortPeso = (x: number) => (x >= 1e6 ? `₱${num(x / 1e6, 2)}M` : x >= 1e3 ? `₱${Math.round(x / 1e3)}k` : peso(x));
const pctOf = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–');

export function SalesScreen({ db, open }: { db: SupabaseClient; open: (clientId: string) => void }) {
  const [months, setMonths] = useState(12);
  const [includeTest, setIncludeTest] = useState(false);
  const [d, setD] = useState<SalesDashboard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [metric, setMetric] = useState<Metric>('revenue_php');
  const [stage, setStage] = useState<Stage | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    loadSalesDashboard(db, months, includeTest)
      .then((x) => live && (setD(x), setErr(null)))
      .catch((e: Error) => live && setErr(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [db, months, includeTest, tick]);

  const t = useMemo(() => {
    if (!d) return null;
    const sum = (k: keyof SalesMonth) => d.months.reduce((a, m) => a + (m[k] as number), 0);
    const revenue = sum('revenue_php');
    const kwp = sum('kwp_sold');
    const won = sum('deals_won');
    return {
      revenue,
      kwp,
      won,
      quotes: sum('quotes_sent'),
      proposals: sum('proposals_sent'),
      opened: sum('proposals_opened'),
      deposits: sum('deposits_php'),
      avgDeal: won > 0 ? revenue / won : null,
      perWp: kwp > 0 ? revenue / (kwp * 1000) : null,
    };
  }, [d]);

  const shown = d ? d.clients.filter((c) => (stage ? c.stage === stage : c.stage !== 'lead')) : [];
  const periodText = d ? `${monthName(d.months[0]!.month, true)} to ${monthName(d.months[d.months.length - 1]!.month, true)}` : '';

  return (
    <div className="stack sales">
      <section className="card">
        <div className="row-between">
          <div>
            <h2>Sales dashboard</h2>
            <span className="muted">{d ? `${periodText}, Philippine time` : 'Your company only'}</span>
          </div>
          <div className="row">
            <Select aria-label="Period" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
              <option value={3}>Last 3 months</option>
              <option value={6}>Last 6 months</option>
              <option value={12}>Last 12 months</option>
              <option value={24}>Last 24 months</option>
            </Select>
            <label className="row">
              <input type="checkbox" checked={includeTest} onChange={(e) => setIncludeTest(e.target.checked)} />
              Include test clients
            </label>
            <button className="ghost small" disabled={loading} onClick={() => setTick((x) => x + 1)}>
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
        </div>
        {err && <div className="banner fail">{err}</div>}
        {!d && !err && <p className="muted">Loading…</p>}
        {d && t && (
          <div className="kpis">
            <Kpi label="Signed revenue" value={peso(t.revenue)} note={t.avgDeal ? `${peso(t.avgDeal)} average deal` : 'No deals signed yet'} />
            <Kpi label="kWp sold" value={`${num(t.kwp, 1)} kWp`} note={t.perWp ? `${peso(t.perWp)} per Wp` : ' '} />
            <Kpi label="Deals won" value={String(t.won)} note={`${t.quotes} quote${t.quotes === 1 ? '' : 's'} sent`} />
            <Kpi
              label="Win rate"
              value={pctOf(d.win_rate.clients_won, d.win_rate.clients_quoted)}
              note={`${d.win_rate.clients_won} of ${d.win_rate.clients_quoted} clients quoted in the period`}
            />
            <Kpi label="Proposals opened" value={pctOf(t.opened, t.proposals)} note={`${t.opened} opened of ${t.proposals} links sent`} />
            <Kpi label="Deposits received" value={peso(t.deposits)} note="Paid online or marked received" />
          </div>
        )}
      </section>

      {d && (
        <section className="card">
          <div className="row-between">
            <h2>{METRICS.find((m) => m.id === metric)!.name} per month</h2>
            <div className="seg" role="group" aria-label="Measure">
              {METRICS.map((m) => (
                <button key={m.id} className={metric === m.id ? 'active' : ''} aria-pressed={metric === m.id} onClick={() => setMetric(m.id)}>
                  {m.name}
                </button>
              ))}
            </div>
          </div>
          <MonthChart months={d.months} metric={metric} />
          <details>
            <summary className="muted">Month by month table</summary>
            <div className="table-wrap">
              <table className="sales-table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="num">Quotes sent</th>
                    <th className="num">Proposals opened</th>
                    <th className="num">Deals won</th>
                    <th className="num">Signed revenue</th>
                    <th className="num">kWp sold</th>
                    <th className="num">Deposits</th>
                  </tr>
                </thead>
                <tbody>
                  {[...d.months].reverse().map((m) => (
                    <tr key={m.month}>
                      <td>{monthName(m.month, true)}</td>
                      <td className="num">{m.quotes_sent}</td>
                      <td className="num">
                        {m.proposals_opened} of {m.proposals_sent}
                      </td>
                      <td className="num">{m.deals_won}</td>
                      <td className="num">{peso(m.revenue_php)}</td>
                      <td className="num">{num(m.kwp_sold, 1)}</td>
                      <td className="num">{peso(m.deposits_php)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}

      {d && (
        <section className="card">
          <h2>Pipeline today</h2>
          <p className="muted">Every client, by how far they have got. Tap a stage to list its clients.</p>
          <div className="pipeline">
            {STAGES.map((s) => {
              const p = d.pipeline.find((x) => x.stage === s.id);
              return (
                <button
                  key={s.id}
                  className={`stage${stage === s.id ? ' active' : ''}${s.id === 'lost' ? ' lost' : ''}`}
                  aria-pressed={stage === s.id}
                  title={s.help}
                  onClick={() => setStage(stage === s.id ? null : s.id)}
                >
                  <span className="muted">{s.name}</span>
                  <strong>{p?.clients ?? 0}</strong>
                  <small>{s.id === 'lead' ? ' ' : `${shortPeso(p?.value_php ?? 0)} · ${num(p?.kwp ?? 0, 1)} kWp`}</small>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {d && (
        <section className="card">
          <h2>Good, Better, Best, Near-zero</h2>
          <p className="muted">Which option clients were quoted and which one they signed, in the period.</p>
          <div className="table-wrap">
            <table className="sales-table">
              <thead>
                <tr>
                  <th>Option</th>
                  <th className="num">Quoted</th>
                  <th className="num">Signed</th>
                  <th className="num">Share of deals</th>
                  <th className="num">Signed revenue</th>
                  <th className="num">kWp</th>
                </tr>
              </thead>
              <tbody>
                {d.mix.map((m) => {
                  const wonAll = d.mix.reduce((a, x) => a + x.won, 0);
                  return (
                    <tr key={m.option}>
                      <td>{m.option}</td>
                      <td className="num">{m.quoted}</td>
                      <td className="num">{m.won}</td>
                      <td className="num">
                        <span className="share">
                          <span className="share-bar" style={{ width: `${wonAll ? (m.won / wonAll) * 100 : 0}%` }} />
                        </span>
                        {pctOf(m.won, wonAll)}
                      </td>
                      <td className="num">{peso(m.revenue_php)}</td>
                      <td className="num">{num(m.kwp, 1)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {d && <JobMarginsCard db={db} months={months} includeTest={includeTest} tick={tick} open={open} />}

      {d && (
        <section className="card">
          <div className="row-between">
            <h2>{stage ? stageName(stage) : 'Clients with a quote'}</h2>
            {stage && (
              <button className="ghost small" onClick={() => setStage(null)}>
                Show all
              </button>
            )}
          </div>
          {shown.length === 0 ? (
            <p className="muted">No clients here.</p>
          ) : (
            <div className="table-wrap">
              <table className="sales-table clickable">
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Stage</th>
                    <th>Option</th>
                    <th className="num">Value</th>
                    <th className="num">kWp</th>
                    <th>Quote</th>
                    <th>Sent</th>
                    <th>Signed</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id} onClick={() => open(c.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open(c.id)} title="Open this client">
                      <td>
                        {c.name}
                        {c.is_test && <span className="tag">TEST</span>}
                      </td>
                      <td>{stageName(c.stage)}</td>
                      <td>{c.option ?? '–'}</td>
                      <td className="num">{c.value_php !== null ? peso(c.value_php) : '–'}</td>
                      <td className="num">{c.kwp !== null ? num(c.kwp, 2) : '–'}</td>
                      <td>{c.quote_no ?? '–'}</td>
                      <td>{c.sent_on ?? '–'}</td>
                      <td>{c.won_on ?? '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {d && <TestClients db={db} list={d.test_clients} changed={() => setTick((x) => x + 1)} />}

      <section className="card muted how">
        <h3>How the numbers are counted</h3>
        <ul>
          <li>A quote counts as sent once you press Mark sent, Approved or Rejected, or make a proposal link from it. DRAFT PDFs never count. Its month is the issue date.</li>
          <li>A deal is won when the client signs the online proposal, or when you press Approved on the quote. One deal per client: the latest one. Its value and kWp are the option the client signed.</li>
          <li>Win rate: of the clients who got their first quote in the period, how many have signed since.</li>
          <li>Months follow Philippine time. Test clients are left out unless you tick Include test clients.</li>
        </ul>
      </section>
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="kpi">
      <span className="muted">{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

/** One measure per month as thin bars on a single axis, with a hover/focus readout. */
function MonthChart({ months, metric }: { months: SalesMonth[]; metric: Metric }) {
  const [hover, setHover] = useState<number | null>(null);
  // Draw at the real width so labels stay 12px on a phone and on a wide screen.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(300, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fmt = METRICS.find((m) => m.id === metric)!.fmt;
  const vals = months.map((m) => m[metric] as number);
  const max = Math.max(...vals, 0);
  const top = niceTop(max);
  const H = W < 500 ? 180 : 240;
  const padL = 52;
  const padB = 24;
  const padT = 12;
  const plotW = W - padL - 8;
  const plotH = H - padB - padT;
  const slot = plotW / months.length;
  const barW = Math.max(4, Math.min(28, slot * 0.6));
  const y = (v: number) => padT + plotH - (top > 0 ? (v / top) * plotH : 0);
  const ticks = [0, top / 2, top];
  const tickFmt = (v: number) => (metric === 'revenue_php' ? shortPeso(v) : metric === 'kwp_sold' ? num(v, v < 10 ? 1 : 0) : String(Math.round(v)));
  const lastIdx = months.length - 1;
  // Month names need about 34px each; skip every other one when they would collide.
  const every = slot < 34 ? (slot < 17 ? 3 : 2) : 1;
  const maxIdx = vals.indexOf(max);
  const h = hover ?? null;

  return (
    <div className="chart-wrap" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${METRICS.find((m) => m.id === metric)!.name} per month`} onMouseLeave={() => setHover(null)}>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={padL} x2={W - 8} y1={y(v)} y2={y(v)} className={i === 0 ? 'axis' : 'grid'} />
            <text x={padL - 6} y={y(v) + 4} textAnchor="end" className="tick">
              {tickFmt(v)}
            </text>
          </g>
        ))}
        {months.map((m, i) => {
          const v = vals[i]!;
          const cx = padL + slot * i + slot / 2;
          const bh = Math.max(0, y(0) - y(v));
          const showLabel = v > 0 && (i === lastIdx || i === maxIdx);
          return (
            <g key={m.month} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${monthName(m.month, true)}: ${fmt(v)}`}>
              <rect x={padL + slot * i} y={padT} width={slot} height={plotH} className="hit" />
              {bh > 0 && <path d={barPath(cx - barW / 2, y(v), barW, bh)} className={`bar${h === i ? ' on' : ''}`} />}
              {showLabel && h === null && (
                <text x={cx} y={y(v) - 6} textAnchor="middle" className="val">
                  {tickFmt(v)}
                </text>
              )}
              {(lastIdx - i) % every === 0 && (
                <text x={cx} y={H - 6} textAnchor="middle" className="tick">
                  {monthName(m.month, m.month.endsWith('-01') || i === 0)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {h !== null && (
        <div className="chart-tip" style={{ left: `${((padL + slot * h + slot / 2) / W) * 100}%` }}>
          <strong>{monthName(months[h]!.month, true)}</strong>
          <span>{fmt(vals[h]!)}</span>
          {metric === 'revenue_php' && <span className="muted">{months[h]!.deals_won} deal{months[h]!.deals_won === 1 ? '' : 's'}</span>}
        </div>
      )}
    </div>
  );
}

/** Bar with 4px rounded top corners, square at the baseline. */
function barPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function niceTop(max: number) {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}

function TestClients({ db, list, changed }: { db: SupabaseClient; list: { id: string; name: string }[]; changed: () => void }) {
  const [others, setOthers] = useState<{ id: string; name: string }[] | null>(null);
  const [pick, setPick] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listRealClients(db).then(setOthers).catch(() => setOthers([]));
  }, [db, list]);
  const set = async (id: string, isTest: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      await setClientTest(db, id, isTest);
      setPick('');
      changed();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card">
      <h2>Test clients</h2>
      <p className="muted">These are left out of the numbers above unless you tick Include test clients.</p>
      {err && <div className="banner fail">{err}</div>}
      {list.length === 0 ? (
        <p className="muted">No test clients.</p>
      ) : (
        <ul className="test-list">
          {list.map((c) => (
            <li key={c.id} className="row-between">
              <span>{c.name}</span>
              <button className="ghost small" disabled={busy} onClick={() => set(c.id, false)}>
                Count in the numbers
              </button>
            </li>
          ))}
        </ul>
      )}
      {others && others.length > 0 && (
        <div className="row">
          <Select aria-label="Client to mark as a test" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Mark another client as a test…</option>
            {others.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <button className="small" disabled={!pick || busy} onClick={() => set(pick, true)}>
            Mark as test
          </button>
        </div>
      )}
    </section>
  );
}
