import { useEffect, useState } from 'react';
import { ThemeSwitch } from '../ThemeSwitch';
import { clientText } from '@armino4/solar-engine';
import { supabase } from '../cloud/supabase';
import { logoUrl } from '../cloud/company';
import { acceptProposal, payDeposit, sendProposalRequest, viewProposal } from '../cloud/proposals';
import { MoneyStory, RequestForm, StickyBar } from './MoneyStory';
import { SignaturePad } from './SignaturePad';
import { longDate, methodName, type Label, type PublicOption, type PublicProposal } from './view';

const peso = (x: number) => (x < 0 ? '−₱' : '₱') + Math.abs(Math.round(x)).toLocaleString('en-PH');
const peso2 = (x: number) => '₱' + x.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** The client's page behind the link: compare, accept and sign, pay the deposit. No sign-in. */
export function ProposalPage({ token }: { token: string }) {
  const [data, setData] = useState<PublicProposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<Label | null>(null);
  const [request, setRequest] = useState<'save' | 'book' | null>(null);
  const backFromPayment = new URLSearchParams(window.location.search).get('paid') === '1';

  useEffect(() => {
    // The PDF is the page printed: open every collapsed section first.
    const open = () => document.querySelectorAll<HTMLDetailsElement>('.pp details:not([hidden])').forEach((d) => (d.open = true));
    window.addEventListener('beforeprint', open);
    return () => window.removeEventListener('beforeprint', open);
  }, []);

  useEffect(() => {
    document.title = 'Solar proposal';
    if (!supabase) {
      setError('This page is not connected to the server.');
      return;
    }
    viewProposal(supabase, token)
      .then((d) => {
        setData(d);
        document.title = `Solar proposal · ${d.content.company.name}`;
        setPick(d.accepted?.option ?? (d.content.options.find((o) => o.label === d.content.recommended && o.available) ?? d.content.options.find((o) => o.available) ?? d.content.options[0])?.label ?? null);
      })
      .catch((e: Error) => setError(e.message));
  }, [token]);

  if (error) {
    return (
      <div className="pp">
        <div className="card">
          <h1>Proposal</h1>
          <p>{error}</p>
        </div>
      </div>
    );
  }
  if (!data) return <div className="pp muted">Opening your proposal…</div>;

  const c = data.content;
  const opt = c.options.find((o) => o.label === pick) ?? c.options[0]!;
  const locked = data.status !== 'open';

  const openRequest = (k: 'save' | 'book') => {
    setRequest(k);
    setTimeout(() => document.getElementById('pp-request')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  return (
    <div className={`pp${opt.story ? ' pp-v2' : ''}`}>
      <div className="pp-theme no-print">
        <ThemeSwitch />
      </div>
      <header className="pp-head">
        <div>
          {data.logoPath && supabase && <img className="pp-logo" src={logoUrl(supabase, data.logoPath) ?? ''} alt={c.company.name} />}
          <div className="pp-company">{c.company.name}</div>
          <h1>Solar proposal for {c.client.name}</h1>
          <p className="muted small">
            Proposal {c.quoteNo} · {longDate(c.issuedOn)} · valid until {longDate(c.validUntil)}
            {c.client.address ? ` · ${c.client.address}` : ''}
          </p>
        </div>
        {opt.story && (
          <button className="no-print" onClick={() => window.print()}>
            Download PDF
          </button>
        )}
      </header>

      <StatusBanner data={data} backFromPayment={backFromPayment} />

      <section>
        <h2>{locked ? 'The options' : 'Choose your option'}</h2>
        <div className="pp-options" role="radiogroup" aria-label="Options">
          {c.options.map((o) => (
            <button
              key={o.label}
              role="radio"
              aria-checked={o.label === opt.label}
              className={`pp-option${o.label === opt.label ? ' on' : ''}${o.available ? '' : ' off'}`}
              onClick={() => setPick(o.label)}
            >
              <span className="row-between">
                <strong>{o.label}</strong>
                {data.accepted?.option === o.label ? (
                  <span className="pill pass">Accepted</span>
                ) : o.label === c.recommended ? (
                  <span className="pill pp-rec">Recommended</span>
                ) : null}
              </span>
              <span className="pp-total">{peso(o.totalPhp)}</span>
              {o.story ? (
                // Doc 08: the same numbers as the sections below (two-stage savings, payback with the waiting months).
                <>
                  <span className="small">
                    Saves about {peso(o.story.settings.netMetering ? o.story.savings.savingAfterPhp : o.story.savings.savingBeforePhp)}/month
                    {o.story.settings.netMetering ? ' after net metering' : ''}
                  </span>
                  <span className="small">{o.story.payback.calendarYear ? `Pays for itself in ${o.story.payback.calendarYear}` : 'Payback beyond 25 years'}</span>
                </>
              ) : (
                <>
                  <span className="small">Saves about {peso(o.headline.monthlySavingPhp)}/month</span>
                  <span className="small">{o.headline.paybackYears != null ? `Pays back in about ${o.headline.paybackYears} years` : 'Payback: n/a'}</span>
                </>
              )}
              <span className="small">{clientText(o.headline.system)}</span>
              <span className="small">Battery: {clientText(o.headline.battery)}</span>
              <span className="small">Covers {pct(o.headline.offset)} of your use</span>
              {o.headline.billAfter && <span className="small"><strong>{o.headline.billAfter}</strong></span>}
              {!o.available && <span className="small pp-warn">Waiting for the engineer's review</span>}
            </button>
          ))}
        </div>
        {(c.sameAs ?? []).map((r) => (
          <p key={r.label} className="muted small">
            {r.label} is not shown: for your home it comes out the same as {r.sameAs} (same equipment and price).
          </p>
        ))}
      </section>

      <MoneyStory data={data} o={opt} />

      <OptionDetail o={opt} />

      {c.notes && (
        <section className="card">
          <h2>Notes from {c.company.name}</h2>
          <p className="pp-pre">{c.notes}</p>
        </section>
      )}

      {data.status === 'open' && <AcceptForm token={token} data={data} o={opt} onDone={setData} />}
      {(data.status === 'accepted' || data.status === 'paid') && <Deposit token={token} data={data} onDone={setData} />}

      {request && (
        <RequestForm
          key={request}
          kind={request}
          company={c.company.name}
          onClose={() => setRequest(null)}
          onSend={async (f) => {
            if (!supabase) throw new Error('This page is not connected to the server.');
            await sendProposalRequest(supabase, token, request, f);
          }}
        />
      )}

      <footer className="pp-foot muted small">
        {c.disclaimers.map((d) => (
          <p key={d}>{d}</p>
        ))}
        <p>
          {c.company.name}
          {c.company.address ? ` · ${c.company.address}` : ''}
          {c.company.contact ? ` · ${c.company.contact}` : ''}
        </p>
        <p className="legal-links">
          Prepared with ARMINO4 Solar Edition · <a href="/privacy">Privacy Policy</a>
        </p>
      </footer>
      {opt.story && data.status !== 'withdrawn' && data.status !== 'expired' && (
        <StickyBar s={opt.story} o={opt} onSave={() => openRequest('save')} onBook={() => openRequest('book')} />
      )}
    </div>
  );
}

function StatusBanner({ data, backFromPayment }: { data: PublicProposal; backFromPayment: boolean }) {
  const a = data.accepted;
  if (data.status === 'withdrawn' && data.replacedBy)
    return (
      <div className="banner warn">
        {data.content.company.name} sent you a revised proposal that replaces this one.{' '}
        <a href={data.replacedBy}>
          <strong>Open the revised proposal</strong>
        </a>
      </div>
    );
  if (data.status === 'withdrawn') return <div className="banner warn">{data.content.company.name} has withdrawn this proposal. Please contact them for a new one.</div>;
  if (data.status === 'expired') return <div className="banner warn">This proposal expired on {longDate(data.content.validUntil)}. Please ask {data.content.company.name} for an updated one.</div>;
  if (data.status === 'paid' && a && data.paid)
    return (
      <div className="banner pass">
        Thank you. You accepted the {a.option} option on {longDate(a.signedAt)} and your deposit of {peso2(data.paid.amountPhp)} was received ({methodName(data.paid.method)}). {data.content.company.name}{' '}
        will contact you to schedule the site survey.
      </div>
    );
  if (data.status === 'accepted' && a)
    return (
      <div className="banner pass">
        You accepted the {a.option} option ({peso2(a.totalPhp)}) on {longDate(a.signedAt)}, signed by {a.signerName}.
        {backFromPayment && a.depositPhp > 0 ? ' We have not received the payment confirmation yet. If you paid, refresh this page in a minute.' : ''}
      </div>
    );
  return null;
}

function Rows({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl>
      {rows.map((r) => (
        <div key={r.label} className="pp-dl">
          <dt>{r.label}</dt>
          <dd>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function OptionDetail({ o }: { o: PublicOption }) {
  return (
    <section className="card">
      <h2>{o.label}: your system</h2>
      {/* Proposals saved before the clean-up still carry supplier notes in the names. */}
      <Rows
        rows={o.system
          // Doc 08: night coverage comes from the hourly day above (the caption under the 24-hour chart).
          .filter((r) => !(o.story && /night coverage/i.test(r.label)))
          .map((r) => (/inverter|panel|battery/i.test(r.label) ? { ...r, value: clientText(r.value) } : r))}
      />

      {o.price.length === 0 && o.scope ? (
        // Total only (6 Dec 2026): every part of the work described, one total, no amount per line.
        <>
          <h3>What your total price includes</h3>
          <Rows rows={o.scope.map((x) => ({ label: x.title, value: x.detail }))} />
          <table className="pp-price">
            <tbody>
              <tr className="pp-sum">
                <td>Total price</td>
                <td className="num">{peso2(o.totalPhp)}</td>
              </tr>
            </tbody>
          </table>
          {o.taxLine && <p className="small muted">{o.taxLine}</p>}
        </>
      ) : (
        <>
          <h3 hidden={!!o.pricing}>Price</h3>
          <table className="pp-price" hidden={!!o.pricing}>
            <tbody>
              {o.price.map((p) => (
                <tr key={p.label}>
                  <td>{p.label}</td>
                  <td className="num">{peso2(p.amountPhp)}</td>
                </tr>
              ))}
              <tr className="pp-sum">
                <td>Total</td>
                <td className="num">{peso2(o.totalPhp)}</td>
              </tr>
            </tbody>
          </table>
        </>
      )}

      {!o.story && (
        <>
          <h3>Savings</h3>
          <Rows rows={o.savings} />
        </>
      )}

      {/* Doc 08 pages show financing next to the two-stage savings instead (these rows count savings from day one). */}
      {!o.story && o.financing && o.financing.length > 0 && (
        <>
          <h3>Monthly payment options</h3>
          <Rows rows={o.financing} />
        </>
      )}

      <details>
        <summary>Equipment list</summary>
        {o.equipment.map((s) => (
          <div key={s.section} className="pp-eq">
            <strong className="small">{s.section}</strong>
            <ul>
              {s.items.map((i, k) => (
                <li key={k}>
                  {Number.isInteger(i.qty) ? i.qty : i.qty.toFixed(2)} × {clientText(i.description)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </details>
      {!o.story && (
        <details>
          <summary>Warranties</summary>
          <Rows rows={o.warranties} />
        </details>
      )}
      <details hidden={!!o.story}>
        <summary>How these numbers were worked out</summary>
        <ul className="small">
          {o.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function AcceptForm({ token, data, o, onDone }: { token: string; data: PublicProposal; o: PublicOption; onDone: (d: PublicProposal) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sig, setSig] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const t = data.terms[o.label];
  useEffect(() => setAgree(false), [o.label]); // agreeing to one option is not agreeing to another

  if (!o.available || !t)
    return (
      <section className="card">
        <h2>Accept</h2>
        <p className="muted">The {o.label} option is waiting for the engineer's review and cannot be accepted yet. Choose another option or contact {data.content.company.name}.</p>
      </section>
    );

  const submit = async () => {
    if (!supabase || !sig) return;
    setBusy(true);
    setErr(null);
    try {
      const d = await acceptProposal(supabase, token, { option: o.label, name, email, signature: sig, consentText: t.consent });
      if (d.checkout_url) {
        window.location.assign(d.checkout_url);
        return;
      }
      onDone(d);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card pp-accept">
      <h2>Accept the {o.label} option</h2>
      <p>
        Total {peso2(o.totalPhp)}
        {t.depositPhp > 0 ? `. Deposit to start: ${peso2(t.depositPhp)}${t.fromSchedule ? ' (payment 1 of the terms above)' : ` (${pct(data.depositPct)})`}.` : '.'}
      </p>
      <label>
        Your full name
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} />
      </label>
      <label>
        Email for the receipt (optional)
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" />
      </label>
      <label>Signature</label>
      <SignaturePad onChange={setSig} disabled={busy} />
      <label className="pp-check">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>{t.consent}</span>
      </label>
      {err && <div className="banner fail">{err}</div>}
      <button className="primary pp-go" disabled={busy || !agree || !sig || name.trim().length < 2} onClick={submit}>
        {busy ? 'Saving your signature…' : t.depositPhp > 0 && data.payment.online ? 'Accept, sign and pay the deposit' : 'Accept and sign'}
      </button>
    </section>
  );
}

function Deposit({ token, data, onDone }: { token: string; data: PublicProposal; onDone: (d: PublicProposal) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(data.checkout_error ?? null);
  const a = data.accepted;
  if (!a || a.depositPhp <= 0 || data.status === 'paid') return null;

  const pay = async () => {
    if (!supabase) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await payDeposit(supabase, token);
      if (r.checkout_url) window.location.assign(r.checkout_url);
      else if (r.status) onDone(r as PublicProposal);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>Deposit: {peso2(a.depositPhp)}</h2>
      {data.payment.online && (
        <>
          <p>Pay securely with GCash, Maya, QR Ph or card through PayMongo. The money goes to {data.content.company.name}.</p>
          <button className="primary pp-go" disabled={busy} onClick={pay}>
            {busy ? 'Opening the payment page…' : `Pay ${peso2(a.depositPhp)}`}
          </button>
        </>
      )}
      {data.payment.instructions && (
        <>
          <p className="muted small">{data.payment.online ? 'Or pay directly:' : 'How to pay:'}</p>
          <p className="pp-pre">{data.payment.instructions}</p>
        </>
      )}
      {!data.payment.online && !data.payment.instructions && <p>{data.content.company.name} will contact you about the deposit.</p>}
      {err && <div className="banner fail">{err}</div>}
    </section>
  );
}
