import { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { atLeastHoursText, clientText, panelLabel } from '@armino4/solar-engine';
import type { Computed, OptionView } from '../compute';
import type { ProjectState } from '../state';
import { drawingInfo } from './DrawingsScreen';
import {
  CATEGORIES,
  COVER_LABEL,
  DUE_LABEL,
  PRIORITY_LABEL,
  TICKET_STATUSES,
  TICKET_STATUS_LABEL,
  WARRANTY_ORDER,
  WARRANTY_SOURCES_CHECKED,
  afterSalesRecordHtml,
  alerts,
  categoryLabel,
  isOpen,
  isoDate,
  mergeWarranties,
  named,
  nextTicket,
  suggestedWarranties,
  taskViews,
  ticketAge,
  warrantyView,
  type TaskRecord,
  type TaskView,
  type TicketPriority,
  type TicketRecord,
  type TicketStatus,
  type VisitRecord,
  type WarrantyRecord,
  type WarrantyView,
} from '../aftersales';
import {
  createTicket,
  loadAfterSales,
  logVisit,
  removeServicePhoto,
  removeTicket,
  removeVisit,
  removeWarranty,
  saveTask,
  saveTicket,
  saveWarranty,
  uploadServicePhoto,
  type ServicePhoto,
} from '../cloud/aftersales';
import { photoDataUrl, photoUrls } from '../cloud/installation';
import { printHtml } from '../print';
import { serialByKey } from '../cloud/serial';
import type { PortalSummary } from '../portal/view';
import { PortalCard } from './PortalCard';
import { ClaimsCard } from './ClaimsCard';
import { More } from '../More';
import { Select } from '../Select';

interface Props {
  p: ProjectState;
  c: Computed;
  v: OptionView;
  goto: (tab: 'install') => void;
  companyName?: string;
  cloud: {
    db: SupabaseClient;
    companyId: string;
    clientId: string;
    /** Owner, engineer, sales and crew record visits, tickets and photos. */
    canWork: boolean;
    /** Owner, engineer, sales: delete warranties and tickets. */
    canEdit: boolean;
    userId: string;
    userName: string | null;
  };
}

const today = () => isoDate(new Date());
const pillOf = (st: string) =>
  st === 'active' || st === 'ok' || st === 'resolved' || st === 'closed' ? 'pass' : st === 'expired' || st === 'overdue' || st === 'urgent' ? 'fail' : st === 'no_start' || st === 'off' ? '' : 'warn';
const numOrNull = (s: string) => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s));

/**
 * Phase 3 (doc 01 module 11): after-sales for one client. Warranties start on the commissioning date
 * from the Installation tab; maintenance tasks repeat from the last visit; service tickets carry the
 * issue, photos, the warranty claimed and the fix. One A4 record to hand to the client.
 */
export function AfterSalesScreen({ p, c, v, goto, companyName, cloud }: Props) {
  const { db, companyId, clientId, canWork, canEdit } = cloud;
  const [saved, setSaved] = useState<WarrantyRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [photos, setPhotos] = useState<ServicePhoto[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [commissionedOn, setCommissionedOn] = useState<string | null>(null);
  const [installedOption, setInstalledOption] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [claimFrom, setClaimFrom] = useState<TicketRecord | null>(null);
  // Saves of the same row run in order, so a quick second change is never overwritten by the first.
  const serial = useRef(serialByKey());
  const now = today();

  // The option that was installed, else the one picked at the top.
  const ov = (installedOption && c.options.find((o) => o.option.label === installedOption)) || v;
  const o = ov.option;
  const hasBattery = o.batteryCount > 0;
  const suggested = useMemo(
    () =>
      suggestedWarranties({
        panel: o.panel,
        panels: o.production.panels,
        inverter: o.inverter,
        battery: hasBattery ? o.battery : null,
        batteryCount: o.batteryCount,
        quote: p.quoteTerms?.warranties,
      }),
    [o, hasBattery, p.quoteTerms?.warranties],
  );
  const warranties = useMemo(() => mergeWarranties(saved, suggested).map((w) => warrantyView(w, commissionedOn, now)), [saved, suggested, commissionedOn, now]);
  const tv = useMemo(() => taskViews(tasks, visits, hasBattery, commissionedOn, now), [tasks, visits, hasBattery, commissionedOn, now]);
  const al = alerts(warranties, tv, tickets, now);
  const open = tickets.filter(isOpen);
  const nextTask = tv.filter((t) => t.nextDue && t.record.enabled).sort((a, b) => a.nextDue!.localeCompare(b.nextDue!))[0];

  const refresh = async () => {
    const r = await loadAfterSales(db, clientId);
    setSaved(r.warranties);
    setTasks(r.tasks);
    setVisits(r.visits);
    setTickets(r.tickets);
    setPhotos(r.photos);
    setCommissionedOn(r.commissionedOn);
    setInstalledOption(r.installedOption);
    setUrls(await photoUrls(db, r.photos));
  };

  useEffect(() => {
    let live = true;
    setLoaded(false);
    setErr(null);
    refresh()
      .catch((e) => live && setErr((e as Error).message))
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [clientId]);

  const run = async (k: string, fn: () => Promise<void>, reload = true) => {
    setBusy(k);
    setErr(null);
    try {
      await serial.current(k, fn);
      if (reload) await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const updateWarranty = (w: WarrantyRecord, patch: Partial<WarrantyRecord>) => {
    const next = { ...w, ...patch, unsaved: false };
    setSaved((ws) => [...ws.filter((x) => x.code !== next.code), next]);
    void run(`w:${w.code}`, () => saveWarranty(db, clientId, next), false);
  };
  const confirmAll = () =>
    run('w:all', async () => {
      for (const w of warranties.filter((x) => x.w.unsaved)) await saveWarranty(db, clientId, w.w);
    });
  const addWarranty = () => {
    const n = Math.max(0, ...saved.map((w) => Number(/^other_(\d+)$/.exec(w.code)?.[1] ?? 0))) + 1;
    updateWarranty({ code: `other_${n}`, label: 'Other item', product: null, serials: null, startOn: null, productYears: null, performanceYears: null, registeredOn: null, notes: null }, {});
  };

  const updateTask = (t: TaskView, patch: Partial<TaskRecord>) => {
    const next = { ...t.record, ...patch, unsaved: false };
    setTasks((ts) => [...ts.filter((x) => x.code !== next.code), next]);
    void run(`t:${t.def.code}`, () => saveTask(db, clientId, next), false);
  };

  const updateTicket = (t: TicketRecord, patch: Partial<TicketRecord>) => {
    const next = nextTicket(t, patch, now);
    setTickets((ks) => ks.map((x) => (x.id === t.id ? next : x)));
    void run(`k:${t.id}`, () => saveTicket(db, next), false);
  };

  // The client sees this on the portal: no supplier notes or "(specs unverified)" flags.
  const systemText = [
    `${o.production.panels} × ${clientText(panelLabel(o.panel))} (${o.production.kWp.toFixed(2)} kWp)`,
    clientText(named(o.inverter.brand, o.inverter.model)),
    hasBattery ? `${o.batteryCount} × ${clientText(named(o.battery.brand, o.battery.model))}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // What the client's portal page shows about the system (kept in step by the Client portal card).
  const portalSummary = useMemo<PortalSummary>(
    () => ({
      systemText,
      kWp: Math.round(o.production.kWp * 100) / 100,
      hasBattery,
      installedOption: installedOption ?? o.label,
      backup: hasBattery && o.brownout ? `${atLeastHoursText(o.brownout.hoursAllOn)} with the chosen loads running (from a full battery)` : null,
      monthlySavingPhp: Math.round(ov.savings.monthlySavingPhp),
      warranties: suggested.map((w) => ({
        code: w.code,
        label: w.label,
        product: w.product ? clientText(w.product) : w.product,
        serials: null,
        startOn: null,
        productYears: w.productYears,
        performanceYears: w.performanceYears,
        registeredOn: null,
        notes: null,
      })),
    }),
    [systemText, o, hasBattery, installedOption, ov.savings.monthlySavingPhp, suggested],
  );

  const d = drawingInfo(p);
  const printRecord = () =>
    run(
      'print',
      async () => {
        const picked = photos.slice(0, 12);
        const srcs = await Promise.all(picked.map((x) => photoDataUrl(db, x)));
        printHtml(
          afterSalesRecordHtml({
            clientName: p.clientName,
            siteAddress: d.siteAddress,
            companyName,
            systemText,
            commissionedOn,
            warranties,
            tasks: tv,
            tickets,
            printedOn: now,
            photos: picked
              .map((x, i) => ({ ticket: tickets.find((k) => k.id === x.ticketId)?.title ?? 'Ticket', caption: x.caption ?? '', src: srcs[i] }))
              .filter((x): x is { ticket: string; caption: string; src: string } => !!x.src),
          }),
        );
      },
      false,
    );

  if (!loaded) return <p className="muted">Loading after-sales…</p>;

  return (
    <div className="stack">
      {err && <div className="banner fail">{err}</div>}

      <section className="card">
        <div className="row-between">
          <h2>After-sales</h2>
          <button className="ghost small" disabled={!!busy} onClick={printRecord} title="A4 record of warranties, maintenance and service, to hand to the client">
            {busy === 'print' ? 'Preparing…' : 'Print after-sales record'}
          </button>
        </div>
        <div className="facts">
          <div className="fact">
            <strong>{commissionedOn ?? 'Not yet'}</strong>
            <span className="muted">commissioned</span>
          </div>
          <div className="fact">
            <strong>
              {warranties.filter((w) => w.status === 'active' || w.status === 'ending').length} of {warranties.length}
            </strong>
            <span className="muted">warranties running</span>
          </div>
          <div className="fact">
            <strong>{nextTask?.nextDue ?? '—'}</strong>
            <span className="muted">{nextTask ? `next: ${nextTask.def.title}` : 'next maintenance'}</span>
          </div>
          <div className="fact">
            <strong className={open.some((t) => t.priority === 'urgent') ? 'danger' : ''}>{open.length}</strong>
            <span className="muted">open tickets</span>
          </div>
        </div>
        {!commissionedOn && (
          <div className="banner warn" style={{ marginTop: 8 }}>
            Warranties and the maintenance plan start on the commissioning date. Set it on the Installation tab (status Commissioned).{' '}
            <button className="link" onClick={() => goto('install')}>
              Open Installation
            </button>
          </div>
        )}
        {al.length > 0 && (
          <ul className="aftersales-alerts">
            {al.map((a, i) => (
              <li key={i} className={a.level}>
                {a.text}
              </li>
            ))}
          </ul>
        )}
        {!!installedOption && installedOption !== v.option.label && <small>Installed: {installedOption}. The option picked at the top is not used here.</small>}
      </section>

      <PortalCard db={db} clientId={clientId} clientName={p.clientName} canEdit={canEdit} summary={portalSummary} />

      <section className="card">
        <div className="row-between">
          <h3>Warranties</h3>
          <div className="row">
            {canWork && warranties.some((w) => w.w.unsaved) && (
              <button className="small" disabled={!!busy} onClick={confirmAll} title="Saves the suggested warranties as they are">
                Save suggested
              </button>
            )}
            {canWork && (
              <button className="ghost small" disabled={!!busy} onClick={addWarranty}>
                Add item
              </button>
            )}
          </div>
        </div>
        <More>
          Suggested from the quote’s warranty text, else the datasheets (checked {WARRANTY_SOURCES_CHECKED}). Check them against the warranty cards and add the serial
          numbers from the delivery.
        </More>
        <div className="aftersales-list">
          {warranties.map((w) => (
            <WarrantyCard
              key={w.w.code}
              v={w}
              commissionedOn={commissionedOn}
              canWork={canWork}
              canRemove={canEdit && !w.w.unsaved && !WARRANTY_ORDER.includes(w.w.code)}
              update={(patch) => updateWarranty(w.w, patch)}
              remove={() => {
                if (window.confirm(`Remove the ${w.w.label} warranty?`)) void run(`w:${w.w.code}`, () => removeWarranty(db, clientId, w.w.code));
              }}
            />
          ))}
        </div>
      </section>

      <section className="card">
        <h3>Maintenance plan</h3>
        <More>Next due = last visit (or commissioning) plus the interval. Change how often a task repeats for dusty sites, coastal sites or the client’s budget.</More>
        <div className="aftersales-list">
          {tv.map((t) => (
            <TaskCard
              key={t.def.code}
              t={t}
              canWork={canWork}
              canEdit={canEdit}
              userId={cloud.userId}
              userName={cloud.userName}
              busy={busy === `v:${t.def.code}`}
              update={(patch) => updateTask(t, patch)}
              log={(x) => run(`v:${t.def.code}`, () => logVisit(db, clientId, { taskCode: t.def.code, ...x }))}
              removeVisit={(x) => {
                if (window.confirm(`Remove the visit on ${x.doneOn}?`)) void run(`v:${t.def.code}`, () => removeVisit(db, x.id));
              }}
            />
          ))}
        </div>
      </section>

      <section className="card">
        <h3>Service tickets</h3>
        {canWork && (
          <NewTicket
            busy={busy === 'k:new'}
            create={(t) =>
              run('k:new', async () => {
                await createTicket(db, clientId, t);
              })
            }
            warrantyOf={(cat) => {
              const code = CATEGORIES.find((x) => x.code === cat)?.warranty;
              return code && warranties.some((w) => w.w.code === code && (w.status === 'active' || w.status === 'ending')) ? code : null;
            }}
            clientName={p.clientName}
          />
        )}
        {tickets.length === 0 && <p className="muted">No service tickets.</p>}
        <div className="aftersales-list">
          {tickets.map((t) => (
            <TicketCard
              key={t.id}
              t={t}
              warranties={warranties}
              photos={photos.filter((x) => x.ticketId === t.id)}
              urls={urls}
              today={now}
              canWork={canWork}
              canEdit={canEdit}
              userId={cloud.userId}
              busy={busy}
              update={(patch) => updateTicket(t, patch)}
              upload={(file, caption) => run(`up:${t.id}`, () => uploadServicePhoto(db, { companyId, clientId }, t.id, file, caption))}
              removePhoto={(ph) => {
                if (window.confirm(`Remove photo ${ph.name}?`)) void run(`rm:${ph.id}`, () => removeServicePhoto(db, ph));
              }}
              remove={() => {
                if (window.confirm(`Delete the ticket "${t.title}" and its photos?`)) void run(`k:${t.id}`, () => removeTicket(db, t, photos));
              }}
              fileClaim={canWork ? () => setClaimFrom(t) : undefined}
            />
          ))}
        </div>
      </section>

      <ClaimsCard
        db={db}
        companyId={companyId}
        clientId={clientId}
        canWork={canWork}
        canEdit={canEdit}
        userId={cloud.userId}
        companyName={companyName}
        siteAddress={d.siteAddress}
        warranties={warranties}
        tickets={tickets}
        commissionedOn={commissionedOn}
        fromTicket={claimFrom}
        clearFromTicket={() => setClaimFrom(null)}
      />
      <More>
        Maintenance plan for Philippine conditions (dust, typhoon season June to November, hot roofs). Warranty terms are the maker’s warranty card; the years here are
        reminders, not a guarantee.
      </More>
    </div>
  );
}

// ---------------------------------------------------------------- warranties

function WarrantyCard({
  v,
  commissionedOn,
  canWork,
  canRemove,
  update,
  remove,
}: {
  v: WarrantyView;
  commissionedOn: string | null;
  canWork: boolean;
  canRemove: boolean;
  update: (p: Partial<WarrantyRecord>) => void;
  remove: () => void;
}) {
  const w = v.w;
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ label: w.label, product: w.product ?? '', serials: w.serials ?? '', py: w.productYears?.toString() ?? '', fy: w.performanceYears?.toString() ?? '', notes: w.notes ?? '' });
  useEffect(
    () => setF({ label: w.label, product: w.product ?? '', serials: w.serials ?? '', py: w.productYears?.toString() ?? '', fy: w.performanceYears?.toString() ?? '', notes: w.notes ?? '' }),
    [w.label, w.product, w.serials, w.productYears, w.performanceYears, w.notes],
  );
  const serialCount = (w.serials ?? '').split('\n').filter((x) => x.trim()).length;
  const blur = (patch: Partial<WarrantyRecord>, same: boolean) => !same && update(patch);
  return (
    <div className={`aftersales-item ${pillOf(v.status)}`}>
      <div className="row-between">
        <button className="link permit-title" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
          {w.label}
        </button>
        <span className="row">
          {w.unsaved && <span className="muted small">suggested</span>}
          <span className={`pill ${pillOf(v.status)}`}>{COVER_LABEL[v.status]}</span>
        </span>
      </div>
      <small>
        {w.product ?? '—'} · product {w.productYears ? `${w.productYears} yrs` : '?'}
        {v.productEnd ? ` to ${v.productEnd}` : ''}
        {w.performanceYears ? ` · power output ${w.performanceYears} yrs${v.performanceEnd ? ` to ${v.performanceEnd}` : ''}` : ''}
        {serialCount ? ` · ${serialCount} serial${serialCount > 1 ? 's' : ''}` : ' · no serials yet'}
      </small>
      {open && (
        <div className="grid3" style={{ marginTop: 8 }}>
          {!WARRANTY_ORDER.includes(w.code) && (
            <label>
              Item
              <input value={f.label} maxLength={120} disabled={!canWork} onChange={(e) => setF({ ...f, label: e.target.value })} onBlur={() => blur({ label: f.label }, f.label === w.label)} />
            </label>
          )}
          <label>
            Brand and model
            <input value={f.product} maxLength={300} disabled={!canWork} onChange={(e) => setF({ ...f, product: e.target.value })} onBlur={() => blur({ product: f.product }, f.product === (w.product ?? ''))} />
          </label>
          <label>
            Starts
            <input type="date" value={w.startOn ?? ''} disabled={!canWork} onChange={(e) => update({ startOn: e.target.value || null })} />
            <small>{w.startOn ? '' : commissionedOn ? `commissioning date, ${commissionedOn}` : 'blank = commissioning date'}</small>
          </label>
          <label>
            Product warranty, years
            <input type="number" min={0} max={50} step={0.5} value={f.py} disabled={!canWork} onChange={(e) => setF({ ...f, py: e.target.value })} onBlur={() => blur({ productYears: numOrNull(f.py) }, numOrNull(f.py) === w.productYears)} />
          </label>
          {w.code === 'panels' && (
            <label>
              Power output warranty, years
              <input type="number" min={0} max={50} step={0.5} value={f.fy} disabled={!canWork} onChange={(e) => setF({ ...f, fy: e.target.value })} onBlur={() => blur({ performanceYears: numOrNull(f.fy) }, numOrNull(f.fy) === w.performanceYears)} />
            </label>
          )}
          <label>
            Registered with the maker on
            <input type="date" value={w.registeredOn ?? ''} disabled={!canWork} onChange={(e) => update({ registeredOn: e.target.value || null })} />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            Serial numbers (one per line)
            <textarea rows={3} maxLength={4000} value={f.serials} disabled={!canWork} onChange={(e) => setF({ ...f, serials: e.target.value })} onBlur={() => blur({ serials: f.serials }, f.serials === (w.serials ?? ''))} />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            Notes
            <textarea rows={2} maxLength={2000} value={f.notes} disabled={!canWork} onChange={(e) => setF({ ...f, notes: e.target.value })} onBlur={() => blur({ notes: f.notes }, f.notes === (w.notes ?? ''))} />
          </label>
          {canRemove && (
            <div>
              <button className="link danger" onClick={remove}>
                Remove this warranty
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- maintenance

function TaskCard({
  t,
  canWork,
  canEdit,
  userId,
  userName,
  busy,
  update,
  log,
  removeVisit,
}: {
  t: TaskView;
  canWork: boolean;
  canEdit: boolean;
  userId: string;
  userName: string | null;
  busy: boolean;
  update: (p: Partial<TaskRecord>) => void;
  log: (v: Omit<VisitRecord, 'id' | 'taskCode'>) => void;
  removeVisit: (v: VisitRecord) => void;
}) {
  const [open, setOpen] = useState(t.status === 'overdue' || t.status === 'due_soon');
  const [every, setEvery] = useState(String(t.record.everyMonths));
  const [doneOn, setDoneOn] = useState(today());
  const [by, setBy] = useState(userName ?? '');
  const [notes, setNotes] = useState('');
  useEffect(() => setEvery(String(t.record.everyMonths)), [t.record.everyMonths]);
  return (
    <div className={`aftersales-item ${pillOf(t.status)}`}>
      <div className="row-between">
        <button className="link permit-title" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
          {t.def.title}
        </button>
        <span className={`pill ${pillOf(t.status)}`}>{DUE_LABEL[t.status]}</span>
      </div>
      <small>
        {t.record.enabled ? `Every ${t.record.everyMonths} month${t.record.everyMonths > 1 ? 's' : ''}` : 'Switched off'} · last done {t.lastDone?.doneOn ?? 'never'}
        {t.record.enabled && t.nextDue ? ` · next due ${t.nextDue}` : ''}
      </small>
      {open && (
        <>
          <ul className="install-checks">
            {t.def.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <div className="grid3" style={{ marginTop: 8 }}>
            <label>
              Every (months)
              <input
                type="number"
                min={1}
                max={60}
                value={every}
                disabled={!canWork}
                onChange={(e) => setEvery(e.target.value)}
                onBlur={() => {
                  const n = numOrNull(every);
                  if (n && n >= 1 && n <= 60 && n !== t.record.everyMonths) update({ everyMonths: Math.round(n) });
                  else setEvery(String(t.record.everyMonths));
                }}
              />
            </label>
            <label className="row" style={{ alignSelf: 'end' }}>
              <input type="checkbox" checked={t.record.enabled} disabled={!canWork} onChange={(e) => update({ enabled: e.target.checked })} /> In this client’s plan
            </label>
          </div>
          {canWork && (
            <div className="aftersales-log">
              <strong>Log a visit</strong>
              <div className="grid3">
                <label>
                  Done on
                  <input type="date" value={doneOn} max={today()} onChange={(e) => setDoneOn(e.target.value)} />
                </label>
                <label>
                  By
                  <input value={by} maxLength={120} onChange={(e) => setBy(e.target.value)} />
                </label>
                <label>
                  Notes
                  <input value={notes} maxLength={2000} placeholder="What was found and done" onChange={(e) => setNotes(e.target.value)} />
                </label>
              </div>
              <button
                className="small"
                disabled={busy || !doneOn}
                onClick={() => {
                  log({ doneOn, doneBy: by || null, notes: notes || null });
                  setNotes('');
                }}
              >
                {busy ? 'Saving…' : 'Mark done'}
              </button>
            </div>
          )}
          {t.visits.length > 0 && (
            <ul className="aftersales-visits">
              {t.visits.map((x) => (
                <li key={x.id}>
                  <span>
                    <strong>{x.doneOn}</strong> {x.doneBy ? `· ${x.doneBy}` : ''} {x.notes ? `· ${x.notes}` : ''}
                  </span>
                  {(canEdit || x.createdBy === userId) && (
                    <button className="link danger" onClick={() => removeVisit(x)}>
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- tickets

function NewTicket({
  busy,
  create,
  warrantyOf,
  clientName,
}: {
  busy: boolean;
  create: (t: Omit<TicketRecord, 'id'>) => void;
  warrantyOf: (category: string) => string | null;
  clientName: string;
}) {
  const [open, setOpen] = useState(false);
  const blank = () => ({ title: '', category: 'no_power', priority: 'normal' as TicketPriority, description: '', reportedOn: today(), reportedBy: clientName || '' });
  const [f, setF] = useState(blank);
  if (!open)
    return (
      <button className="primary small" onClick={() => setOpen(true)}>
        New ticket
      </button>
    );
  return (
    <div className="aftersales-item">
      <div className="grid3">
        <label>
          Issue
          <input value={f.title} maxLength={200} placeholder="e.g. Inverter shows F23, no power since Monday" onChange={(e) => setF({ ...f, title: e.target.value })} />
        </label>
        <label>
          Type
          <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {CATEGORIES.map((x) => (
              <option key={x.code} value={x.code}>
                {x.label}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Priority
          <Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as TicketPriority })}>
            {(Object.keys(PRIORITY_LABEL) as TicketPriority[]).map((x) => (
              <option key={x} value={x}>
                {PRIORITY_LABEL[x]}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Reported on
          <input type="date" value={f.reportedOn} max={today()} onChange={(e) => setF({ ...f, reportedOn: e.target.value })} />
        </label>
        <label>
          Reported by
          <input value={f.reportedBy} maxLength={120} onChange={(e) => setF({ ...f, reportedBy: e.target.value })} />
        </label>
        <label style={{ gridColumn: '1 / -1' }}>
          Details
          <textarea rows={2} maxLength={4000} value={f.description} placeholder="What the client sees, error codes, since when" onChange={(e) => setF({ ...f, description: e.target.value })} />
        </label>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button
          className="primary small"
          disabled={busy || f.title.trim().length < 2 || !f.reportedOn}
          onClick={() => {
            create({
              title: f.title,
              category: f.category,
              priority: f.priority,
              status: 'open',
              description: f.description || null,
              reportedOn: f.reportedOn,
              reportedBy: f.reportedBy || null,
              visitOn: null,
              assignedTo: null,
              warrantyCode: warrantyOf(f.category),
              resolution: null,
              resolvedOn: null,
              costPhp: null,
              chargeable: false,
            });
            setF(blank());
            setOpen(false);
          }}
        >
          {busy ? 'Saving…' : 'Open ticket'}
        </button>
        <button className="ghost small" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function TicketCard({
  t,
  warranties,
  photos,
  urls,
  today: now,
  canWork,
  canEdit,
  userId,
  busy,
  update,
  upload,
  removePhoto,
  remove,
  fileClaim,
}: {
  t: TicketRecord;
  warranties: WarrantyView[];
  photos: ServicePhoto[];
  urls: Record<string, string>;
  today: string;
  canWork: boolean;
  canEdit: boolean;
  userId: string;
  busy: string | null;
  update: (p: Partial<TicketRecord>) => void;
  upload: (f: File, caption: string | null) => void;
  removePhoto: (p: ServicePhoto) => void;
  remove: () => void;
  /** Opens a new warranty claim filled from this ticket. */
  fileClaim?: () => void;
}) {
  const [open, setOpen] = useState(isOpen(t));
  const text = () => ({
    description: t.description ?? '',
    assignedTo: t.assignedTo ?? '',
    resolution: t.resolution ?? '',
    cost: t.costPhp?.toString() ?? '',
  });
  const [f, setF] = useState(text);
  useEffect(() => setF(text()), [t.description, t.assignedTo, t.resolution, t.costPhp]);
  const age = ticketAge(t, now);
  const claimed = warranties.find((w) => w.w.code === t.warrantyCode);
  const claimWarn = claimed && (claimed.status === 'expired' || claimed.status === 'no_years' || claimed.status === 'no_start');
  return (
    <div className={`aftersales-item ${isOpen(t) ? (t.priority === 'urgent' ? 'fail' : 'warn') : 'pass'}`}>
      <div className="row-between">
        <button className="link permit-title" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
          {t.title}
        </button>
        <span className="row">
          {t.source === 'portal' && <span className="pill warn">From client</span>}
          {t.priority === 'urgent' && <span className="pill fail">Urgent</span>}
          <span className={`pill ${pillOf(t.status)}`}>{TICKET_STATUS_LABEL[t.status]}</span>
        </span>
      </div>
      <small>
        {categoryLabel(t.category)} · reported {t.reportedOn}
        {t.reportedBy ? ` by ${t.reportedBy}` : ''}
        {t.reporterContact ? ` (${t.reporterContact})` : ''} · {isOpen(t) ? `open ${age} day${age === 1 ? '' : 's'}` : `resolved ${t.resolvedOn} (${age} day${age === 1 ? '' : 's'})`}
        {t.visitOn ? ` · visit ${t.visitOn}` : ''}
        {photos.length ? ` · ${photos.length} photo${photos.length > 1 ? 's' : ''}` : ''}
      </small>
      {open && (
        <>
          <div className="grid3" style={{ marginTop: 8 }}>
            <label>
              Status
              <Select value={t.status} disabled={!canWork} onChange={(e) => update({ status: e.target.value as TicketStatus })}>
                {TICKET_STATUSES.map((x) => (
                  <option key={x} value={x}>
                    {TICKET_STATUS_LABEL[x]}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Priority
              <Select value={t.priority} disabled={!canWork} onChange={(e) => update({ priority: e.target.value as TicketPriority })}>
                {(Object.keys(PRIORITY_LABEL) as TicketPriority[]).map((x) => (
                  <option key={x} value={x}>
                    {PRIORITY_LABEL[x]}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Visit on
              <input type="date" value={t.visitOn ?? ''} disabled={!canWork} onChange={(e) => update({ visitOn: e.target.value || null })} />
            </label>
            <label>
              Assigned to
              <input value={f.assignedTo} maxLength={120} disabled={!canWork} onChange={(e) => setF({ ...f, assignedTo: e.target.value })} onBlur={() => f.assignedTo !== (t.assignedTo ?? '') && update({ assignedTo: f.assignedTo || null })} />
            </label>
            <label>
              Warranty claim
              <Select value={t.warrantyCode ?? ''} disabled={!canWork} onChange={(e) => update({ warrantyCode: e.target.value || null })}>
                <option value="">None (not a warranty claim)</option>
                {warranties.map((w) => (
                  <option key={w.w.code} value={w.w.code}>
                    {w.w.label} · {COVER_LABEL[w.status]}
                  </option>
                ))}
              </Select>
              {claimWarn && <small className="warn-text">This warranty is {COVER_LABEL[claimed!.status].toLowerCase()}; check before promising a free repair.</small>}
            </label>
            <label>
              Resolved on
              <input type="date" value={t.resolvedOn ?? ''} min={t.reportedOn} disabled={!canWork || isOpen(t)} onChange={(e) => update({ resolvedOn: e.target.value || null })} />
            </label>
            <label style={{ gridColumn: '1 / -1' }}>
              Details
              <textarea rows={2} maxLength={4000} value={f.description} disabled={!canWork} onChange={(e) => setF({ ...f, description: e.target.value })} onBlur={() => f.description !== (t.description ?? '') && update({ description: f.description || null })} />
            </label>
            <label style={{ gridColumn: '1 / -1' }}>
              Resolution
              <textarea
                rows={2}
                maxLength={4000}
                value={f.resolution}
                disabled={!canWork}
                placeholder="Cause found, parts replaced (with new serials), maker’s RMA number"
                onChange={(e) => setF({ ...f, resolution: e.target.value })}
                onBlur={() => f.resolution !== (t.resolution ?? '') && update({ resolution: f.resolution || null })}
              />
            </label>
            <label>
              Cost, ₱
              <input type="number" min={0} step={1} value={f.cost} disabled={!canWork} onChange={(e) => setF({ ...f, cost: e.target.value })} onBlur={() => numOrNull(f.cost) !== t.costPhp && update({ costPhp: numOrNull(f.cost) })} />
            </label>
            <label className="row" style={{ alignSelf: 'end' }}>
              <input type="checkbox" checked={t.chargeable} disabled={!canWork} onChange={(e) => update({ chargeable: e.target.checked })} /> Charged to the client
            </label>
          </div>
          <div style={{ marginTop: 12 }}>
            <strong>Photos</strong> <small>The problem as found, error screens, replaced parts and labels, the fix.</small>
            {photos.length > 0 && (
              <div className="install-photos">
                {photos.map((ph) => (
                  <figure key={ph.id}>
                    {urls[ph.id] ? (
                      <a href={urls[ph.id]} target="_blank" rel="noreferrer">
                        <img src={urls[ph.id]} alt={ph.caption ?? ph.name} loading="lazy" />
                      </a>
                    ) : (
                      <div className="install-photo-missing">{ph.name}</div>
                    )}
                    <figcaption>
                      {ph.caption ?? ph.createdAt.slice(0, 10)}
                      {ph.fromClient ? ' · from client' : ''}
                      {(canEdit || ph.uploadedBy === userId) && (
                        <button className="link danger" onClick={() => removePhoto(ph)} aria-label={`Remove ${ph.name}`}>
                          Remove
                        </button>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            {canWork && <PhotoUpload busy={busy === `up:${t.id}`} onFile={upload} />}
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            {fileClaim && (
              <button className="ghost small" onClick={fileClaim} title="Log the failed part and claim it with the supplier or brand">
                File warranty claim
              </button>
            )}
            {canEdit && (
              <button className="link danger" onClick={remove}>
                Delete ticket
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function PhotoUpload({ busy, onFile }: { busy: boolean; onFile: (f: File, caption: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState('');
  return (
    <div className="row" style={{ marginTop: 6 }}>
      <input value={caption} maxLength={300} placeholder="Caption (optional)" onChange={(e) => setCaption(e.target.value)} style={{ flex: '1 1 180px' }} />
      <button className="ghost small" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : 'Add photo'}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) {
            onFile(file, caption || null);
            setCaption('');
          }
        }}
      />
    </div>
  );
}
