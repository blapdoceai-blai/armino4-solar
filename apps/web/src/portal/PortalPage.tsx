import { useEffect, useMemo, useRef, useState } from 'react';
import { ThemeSwitch } from '../ThemeSwitch';
import { supabase } from '../cloud/supabase';
import { logoUrl } from '../cloud/company';
import { reportProblem, sendPhoto, viewPortal } from '../cloud/portal';
import { CATEGORIES, COVER_LABEL, DUE_LABEL, afterSalesRecordHtml, categoryLabel, isOpen, type TaskView, type WarrantyView } from '../aftersales';
import { printHtml } from '../print';
import { longDate } from '../proposal/view';
import { CLIENT_STATUS, portalViews, type PortalData, type PortalTicket } from './view';
import { Select } from '../Select';

const pillOf = (st: string) =>
  st === 'active' || st === 'ok' || st === 'resolved' || st === 'closed' ? 'pass' : st === 'expired' || st === 'overdue' ? 'fail' : st === 'no_start' || st === 'no_years' ? '' : 'warn';
const fmt = (iso: string | null) => (iso ? longDate(iso) : '—');

/** The client's page behind /c/<token>: their system, warranties, maintenance and service reports. No sign-in. */
export function PortalPage({ token }: { token: string }) {
  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!supabase) throw new Error('This page is not connected to the server.');
    const d = await viewPortal(supabase, token);
    setData(d);
    document.title = `My solar system · ${d.company.name}`;
  };
  useEffect(() => {
    document.title = 'My solar system';
    load().catch((e: Error) => setError(e.message));
  }, [token]);

  if (error)
    return (
      <div className="pp">
        <div className="card">
          <h1>My solar system</h1>
          <p>{error}</p>
        </div>
      </div>
    );
  if (!data) return <div className="pp muted">Opening your solar system page…</div>;
  return <Portal token={token} d={data} reload={load} />;
}

function Portal({ token, d, reload }: { token: string; d: PortalData; reload: () => Promise<void> }) {
  const v = useMemo(() => portalViews(d), [d]);
  const s = d.summary;
  const contact = d.supportContact || d.company.contact;
  const reportRef = useRef<HTMLElement>(null);

  const print = () =>
    printHtml(
      afterSalesRecordHtml({
        clientName: d.client.name,
        siteAddress: d.client.address ?? '',
        companyName: d.company.name,
        systemText: s.systemText ?? '—',
        commissionedOn: d.commissionedOn,
        warranties: v.warranties,
        tasks: v.tasks,
        tickets: d.tickets.map((t) => ({ ...t, reportedBy: null, assignedTo: null, warrantyCode: null, costPhp: null, chargeable: false })),
        printedOn: d.today,
        photos: [],
      }),
    );

  return (
    <div className="pp portal">
      <div className="pp-theme no-print">
        <ThemeSwitch />
      </div>
      <header className="pp-head">
        {d.company.logoPath && supabase && <img className="pp-logo" src={logoUrl(supabase, d.company.logoPath) ?? ''} alt={d.company.name} />}
        <div className="pp-company">{d.company.name}</div>
        <h1>{d.client.name}'s solar system</h1>
        {d.client.address && <p className="muted small">{d.client.address}</p>}
      </header>

      {d.welcomeNote && (
        <div className="card">
          <p className="pp-pre">{d.welcomeNote}</p>
        </div>
      )}

      {v.notices.length > 0 && (
        <ul className="aftersales-alerts">
          {v.notices.map((n) => (
            <li key={n} className="warn">
              {n}
            </li>
          ))}
        </ul>
      )}

      <section className="card">
        <div className="facts">
          <div className="fact">
            <strong>{d.commissionedOn ? fmt(d.commissionedOn) : 'Not yet'}</strong>
            <span className="muted">switched on</span>
          </div>
          <div className="fact">
            <strong>
              {v.warranties.filter((w) => w.status === 'active' || w.status === 'ending').length} of {v.warranties.length}
            </strong>
            <span className="muted">warranties running</span>
          </div>
          <div className="fact">
            <strong>{v.nextTask ? fmt(v.nextTask.nextDue) : '—'}</strong>
            <span className="muted">{v.nextTask ? `next: ${v.nextTask.def.title}` : 'next maintenance'}</span>
          </div>
          <div className="fact">
            <strong>{v.openTickets}</strong>
            <span className="muted">open reports</span>
          </div>
        </div>
      </section>

      <section className="card">
        <h2>Your system</h2>
        <dl>
          <div className="pp-dl">
            <dt>Equipment</dt>
            <dd>{s.systemText ?? 'Your installer will add this.'}</dd>
          </div>
          {s.kWp != null && (
            <div className="pp-dl">
              <dt>Solar size</dt>
              <dd>{s.kWp.toFixed(2)} kWp</dd>
            </div>
          )}
          {s.backup && (
            <div className="pp-dl">
              <dt>Brownout backup</dt>
              <dd>{s.backup}</dd>
            </div>
          )}
          {s.monthlySavingPhp != null && (
            <div className="pp-dl">
              <dt>Expected saving</dt>
              <dd>about ₱{Math.round(s.monthlySavingPhp).toLocaleString('en-PH')} a month (from your quotation)</dd>
            </div>
          )}
        </dl>
        {d.monitoring ? (
          <p>
            <a className="portal-link" href={d.monitoring.url} target="_blank" rel="noopener noreferrer">
              See today's production{d.monitoring.app ? ` in ${d.monitoring.app}` : ''}
            </a>
          </p>
        ) : (
          <p className="muted small">Ask {d.company.name} to add the link to your inverter's monitoring app.</p>
        )}
      </section>

      <section className="card">
        <h2>Warranties</h2>
        {!d.commissionedOn && <p className="muted small">Warranties start on the day the system is switched on.</p>}
        <div className="aftersales-list">
          {v.warranties.map((w) => (
            <Warranty key={w.w.code} v={w} />
          ))}
        </div>
        <p className="muted small">The maker's warranty card sets the terms. Keep the cards and this page together.</p>
      </section>

      <section className="card">
        <h2>Maintenance</h2>
        {v.tasks.length === 0 ? (
          <p className="muted small">Your maintenance plan starts on the day the system is switched on.</p>
        ) : (
          <div className="aftersales-list">
            {v.tasks.map((t) => (
              <Task key={t.def.code} t={t} />
            ))}
          </div>
        )}
        <p className="muted small">{d.company.name} schedules these visits. Planned for Philippine conditions: dust, hot roofs and the June to November typhoon season.</p>
      </section>

      <section className="card" ref={reportRef}>
        <h2>Problems and service</h2>
        <div className="banner warn">
          Smoke, sparks or a burning smell? Switch off the main AC breaker and the solar breakers, keep away from the inverter and battery, and call{' '}
          {contact ? <strong>{contact}</strong> : d.company.name} now. Do not open the inverter, battery or DC boxes.
        </div>
        {d.allowTickets ? (
          <ReportForm token={token} clientName={d.client.name} onDone={reload} />
        ) : (
          <p>To report a problem, contact {d.company.name}{contact ? ` (${contact})` : ''}.</p>
        )}
        {d.tickets.length > 0 && <h3>Your reports</h3>}
        <div className="aftersales-list">
          {d.tickets.map((t) => (
            <Ticket key={t.id} t={t} d={d} token={token} onChange={reload} />
          ))}
        </div>
      </section>

      {d.proposals.length > 0 && (
        <section className="card">
          <h2>Proposals</h2>
          <ul>
            {d.proposals.map((p) => (
              <li key={p.path}>
                <a href={p.path}>
                  Quotation {p.quoteNo ?? ''} · {fmt(p.createdAt)}
                </a>
                {p.acceptedOption ? ` · you accepted ${p.acceptedOption}` : ''}
                {p.status === 'paid' ? ', deposit paid' : ''}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p>
        <button className="ghost" onClick={print}>
          Print my after-sales record (A4)
        </button>
      </p>

      <footer className="pp-foot muted small">
        <p>
          {d.company.name}
          {d.company.address ? ` · ${d.company.address}` : ''}
          {contact ? ` · ${contact}` : ''}
        </p>
        <p>This page is private to you. Anyone with the link can see it, so share it only with your household.</p>
        <p className="legal-links">
          Prepared with ARMINO4 Solar Edition · <a href="/privacy">Privacy Policy</a>
        </p>
      </footer>
    </div>
  );
}

function Warranty({ v }: { v: WarrantyView }) {
  const w = v.w;
  const serials = (w.serials ?? '').split('\n').filter((x) => x.trim());
  return (
    <div className={`aftersales-item ${pillOf(v.status)}`}>
      <div className="row-between">
        <strong>{w.label}</strong>
        <span className={`pill ${pillOf(v.status)}`}>{COVER_LABEL[v.status]}</span>
      </div>
      <small>{w.product ?? '—'}</small>
      <small>
        {w.productYears ? `${w.productYears}-year product warranty` : 'Years to be confirmed by your installer'}
        {v.productEnd ? `, until ${fmt(v.productEnd)}` : ''}
        {w.performanceYears ? ` · ${w.performanceYears}-year power output warranty${v.performanceEnd ? `, until ${fmt(v.performanceEnd)}` : ''}` : ''}
      </small>
      {serials.length > 0 && (
        <details>
          <summary className="small">Serial numbers ({serials.length})</summary>
          <pre className="pp-pre small">{serials.join('\n')}</pre>
        </details>
      )}
    </div>
  );
}

function Task({ t }: { t: TaskView }) {
  return (
    <div className={`aftersales-item ${pillOf(t.status)}`}>
      <div className="row-between">
        <strong>{t.def.title}</strong>
        <span className={`pill ${pillOf(t.status)}`}>{t.status === 'overdue' ? 'Due' : DUE_LABEL[t.status]}</span>
      </div>
      <small>
        Every {t.record.everyMonths} months · last done {t.lastDone ? fmt(t.lastDone.doneOn) : 'not yet'} · next {fmt(t.nextDue)}
      </small>
      <details>
        <summary className="small">What is done</summary>
        <ul className="small">
          {t.def.steps.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function ReportForm({ token, clientName, onDone }: { token: string; clientName: string; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ category: '', title: '', description: '', name: clientName, contact: '', urgent: false });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!open)
    return (
      <div className="stack">
        {done && <div className="banner pass">{done}</div>}
        <p>
        <button className="primary pp-go" onClick={() => (setOpen(true), setDone(null))}>
          Report a problem
        </button>
        </p>
      </div>
    );

  const submit = async () => {
    if (!supabase) return;
    setErr(null);
    setBusy('Sending…');
    try {
      const { ticket } = await reportProblem(supabase, token, f);
      let failed = 0;
      for (let i = 0; i < files.length; i++) {
        setBusy(`Sending photo ${i + 1} of ${files.length}…`);
        try {
          await sendPhoto(supabase, token, ticket.id, files[i]!, '');
        } catch {
          failed++;
        }
      }
      setDone(`Thank you. Your report "${ticket.title}" was sent${failed ? `, but ${failed} photo${failed === 1 ? '' : 's'} could not be sent; add them below` : ''}.`);
      setF({ category: '', title: '', description: '', name: f.name, contact: f.contact, urgent: false });
      setFiles([]);
      setOpen(false);
      await onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="pp-accept">
      <h3>Report a problem</h3>
      <label>
        What is the problem?
        <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value, title: f.title || (CATEGORIES.find((c) => c.code === e.target.value)?.label ?? '') })}>
          <option value="">Choose…</option>
          {CATEGORIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.label}
            </option>
          ))}
        </Select>
      </label>
      <label>
        Short title
        <input value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Inverter shows error F23" />
      </label>
      <label>
        What happened? (when it started, any error on the inverter screen)
        <textarea rows={4} maxLength={4000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </label>
      <label>
        Photos (inverter screen, the problem area), up to 6
        <input type="file" accept="image/*" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 6))} />
      </label>
      <label>
        Your name
        <input value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </label>
      <label>
        Mobile number to call you back
        <input value={f.contact} maxLength={120} inputMode="tel" onChange={(e) => setF({ ...f, contact: e.target.value })} />
      </label>
      <label className="pp-check">
        <input type="checkbox" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} />
        <span>Urgent: the whole system is off, or there is a leak or damage right now</span>
      </label>
      {err && <div className="banner fail">{err}</div>}
      <div className="row">
        <button className="primary pp-go" disabled={!!busy || !f.category || f.title.trim().length < 2 || f.name.trim().length < 2} onClick={submit}>
          {busy ?? 'Send report'}
        </button>
        <button className="ghost" disabled={!!busy} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function Ticket({ t, d, token, onChange }: { t: PortalTicket; d: PortalData; token: string; onChange: () => Promise<void> }) {
  const photos = d.photos.filter((p) => p.ticketId === t.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const add = async (files: File[]) => {
    if (!supabase || !files.length) return;
    setErr(null);
    try {
      for (let i = 0; i < files.length; i++) {
        setBusy(`Sending photo ${i + 1} of ${files.length}…`);
        await sendPhoto(supabase, token, t.id, files[i]!, '');
      }
      await onChange();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const st = isOpen(t) ? 'warn' : 'pass';
  return (
    <div className={`aftersales-item ${st}`}>
      <div className="row-between">
        <strong>{t.title}</strong>
        <span className={`pill ${st}`}>{CLIENT_STATUS[t.status]}</span>
      </div>
      <small>
        {categoryLabel(t.category)} · reported {fmt(t.reportedOn)}
        {t.priority === 'urgent' ? ' · urgent' : ''}
        {!t.fromClient ? ` · opened by ${d.company.name}` : ''}
      </small>
      {t.visitOn && isOpen(t) && <small>Visit: {fmt(t.visitOn)}</small>}
      {t.description && <p className="pp-pre small">{t.description}</p>}
      {t.resolution && (
        <small>
          <strong>What was done{t.resolvedOn ? ` (${fmt(t.resolvedOn)})` : ''}:</strong> {t.resolution}
        </small>
      )}
      {photos.length > 0 && (
        <div className="install-photos">
          {photos.map((p) => (
            <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer">
              <img src={p.url} alt={p.caption ?? 'Photo'} loading="lazy" />
            </a>
          ))}
        </div>
      )}
      {isOpen(t) && d.allowTickets && (
        <label className="small">
          {busy ?? 'Add photos'}
          <input type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => void add(Array.from(e.target.files ?? []).slice(0, 6))} />
        </label>
      )}
      {err && <div className="banner fail">{err}</div>}
    </div>
  );
}
