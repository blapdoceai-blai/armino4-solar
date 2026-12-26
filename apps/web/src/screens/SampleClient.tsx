import { useEffect, useState } from 'react';
import { nextTour, SAMPLE_TOUR, type SampleTab } from '../sample-tour';
import { num, peso, peso2 } from '../format';
import type { Bill } from '../cloud/bills';

/** Get started and Clients: one tap to a finished design (Billy, 27 Dec 2026). */
export function SampleCard({ open }: { open: () => void }) {
  return (
    <section className="card sample-card">
      <h2>See a finished sample</h2>
      <p>Look around a ready-made client: electric bill, system size, safety checks, diagrams, purchasing list and quote. Nothing to type, and it does not use a quote.</p>
      <button type="button" className="primary" onClick={open}>
        Open the sample client →
      </button>
    </section>
  );
}

/** Top of every page while the sample is open. */
export function SampleBanner({ addOwn }: { addOwn: () => void }) {
  return (
    <div className="banner sample-banner">
      <span>
        <strong>Sample client.</strong> Example prices, not a supplier's. Try anything: nothing is saved and no quote is used.
      </span>
      <button type="button" className="primary small no-print" onClick={addOwn}>
        Add your own client
      </button>
    </div>
  );
}

/** The guided look around: one plain sentence per page and one big button to the next. */
export function SampleTour({ view, goto, addOwn }: { view: string; goto: (tab: SampleTab) => void; addOwn: () => void }) {
  const [open, setOpen] = useState(false);
  const at = SAMPLE_TOUR.findIndex((s) => s.tab === view);
  // Phones: the result (option card, diagram, price table) is below the page's settings, so go straight to it.
  useEffect(() => {
    if (at < 0) return;
    const t = window.setTimeout(() => {
      const show = SAMPLE_TOUR[at]!.show;
      const el = show ? document.querySelector(`main ${show}`) : null;
      if (el) el.scrollIntoView({ block: 'start' });
      else window.scrollTo({ top: 0 });
    }, 60);
    return () => window.clearTimeout(t);
  }, [at]);
  if (at < 0) return null;
  const step = SAMPLE_TOUR[at]!;
  const next = nextTour(view);
  return (
    <section className={`next-step sample-tour no-print${open ? ' open' : ''}`} aria-label="Tour of the sample client">
      <div className="ns-head">
        <button type="button" className="ns-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="ns-count">
            {step.title} · {at + 1} of {SAMPLE_TOUR.length}
          </span>
          <span className="ns-dots" aria-hidden="true">
            {SAMPLE_TOUR.map((s, i) => (
              <i key={s.tab} className={i < at ? 'done' : i === at ? 'now' : ''} />
            ))}
          </span>
          <span className="ns-more">{open ? 'Less ▾' : 'All pages ▴'}</span>
        </button>
      </div>
      {open && (
        <ol className="ns-list">
          {SAMPLE_TOUR.map((s, i) => (
            <li key={s.tab} className={i === at ? 'now' : ''}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  goto(s.tab);
                }}
              >
                <span className="ns-mark" aria-hidden="true">
                  {i + 1}
                </span>
                <span>{s.title}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <p className="ns-hint">{step.hint}</p>
      <button type="button" className="primary ns-go" onClick={() => (next ? goto(next.tab) : addOwn())}>
        {next ? `Next: ${next.title}` : 'Now add your own client'} →
      </button>
    </section>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The sample's electric bills, where a real client has the scan button. */
export function SampleBills({ bills }: { bills: Bill[] }) {
  return (
    <section className="card">
      <h2>Electric bills</h2>
      <p>For your own client, take a photo of the bill and the app reads the month, kWh and amount.</p>
      <table>
        <thead>
          <tr>
            <th>Month</th>
            <th>kWh</th>
            <th>Amount</th>
            <th>₱/kWh</th>
          </tr>
        </thead>
        <tbody>
          {bills.map((b) => (
            <tr key={b.id}>
              <td>
                {MONTHS[Number(b.period.slice(5, 7)) - 1]} {b.period.slice(0, 4)}
              </td>
              <td>{num(b.kwh!, 0)}</td>
              <td>{peso(b.amountPhp!)}</td>
              <td>{peso2(b.rate!)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
