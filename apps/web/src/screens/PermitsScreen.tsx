import { utilityShort } from '@armino4/solar-engine';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { drawingSetHtml } from '@armino4/solar-engine';
import type { Computed, OptionView } from '../compute';
import type { ProjectState } from '../state';
import { drawingInfo, drawingInput } from './DrawingsScreen';
import { listQuotes, type QuoteRow } from '../cloud/api';
import {
  attachQuote,
  loadPermits,
  openPermitDoc,
  removePermitDoc,
  saveStep,
  sha256,
  uploadPermitFile,
  type PermitDoc,
} from '../cloud/permits';
import {
  PERMIT_RULES_CHECKED,
  STATUS_LABEL,
  permitChecklistHtml,
  permitSummary,
  permitView,
  type PermitStatus,
  type StepRecord,
  type StepView,
} from '../permits';
import { printHtml } from '../print';
import { serialByKey } from '../cloud/serial';
import { NetMeteringCard } from './NetMeteringCard';
import { More } from '../More';
import { Select } from '../Select';

interface Props {
  p: ProjectState;
  c: Computed;
  v: OptionView;
  set: (fn: (s: ProjectState) => ProjectState) => void;
  goto: (tab: 'drawings' | 'quote') => void;
  companyName?: string;
  logoUrl?: string;
  cloud: { db: SupabaseClient; companyId: string; clientId: string; canEdit: boolean };
}

const today = () => new Date().toISOString().slice(0, 10);
const STATUSES: PermitStatus[] = ['not_started', 'preparing', 'submitted', 'approved', 'rejected', 'not_needed'];
const ACCEPT = 'application/pdf,image/*,.doc,.docx,.xls,.xlsx';

/** The quote to file with the permits: approved first, then sent, then the newest non-draft. */
export function quoteForPermits(quotes: QuoteRow[]): QuoteRow | null {
  const usable = quotes.filter((q) => q.pdfPath && !q.draft && q.status !== 'rejected' && q.status !== 'expired');
  return usable.find((q) => q.status === 'approved') ?? usable.find((q) => q.status === 'sent') ?? usable[0] ?? null;
}

/**
 * Phase 2/3 (doc 01 module 9, doc 05): the permit and Meralco tracker for one client. A checklist of
 * the PH steps that apply to this design, with status, dates and deadlines per step, and the files
 * filed against each requirement. The app's drawing set and quote are attached by themselves.
 */
export function PermitsScreen({ p, c, v, set, goto, companyName, logoUrl, cloud }: Props) {
  const { db, companyId, clientId, canEdit } = cloud;
  const [records, setRecords] = useState<StepRecord[]>([]);
  const [docs, setDocs] = useState<PermitDoc[]>([]);
  const [quotes, setQuotes] = useState<QuoteRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Saves of the same row run in order, so a quick second change is never overwritten by the first.
  const serial = useRef(serialByKey());
  const [info, setInfo] = useState<string | null>(null);
  const [drawingSha, setDrawingSha] = useState<string | null>(null);
  const autoDone = useRef(false);

  const du = utilityShort(p.assumptions);
  const ctx = { exportMode: p.assumptions.exportMode === 'net-metering' ? 'net-metering' : 'zero', hasCarport: p.surfaces.some((s) => s.type === 'carport'), utility: du } as const;
  const view = useMemo(() => permitView(ctx, records, docs, today()), [ctx.exportMode, ctx.hasCarport, ctx.utility, records, docs]);
  const summary = permitSummary(view);
  const d = drawingInfo(p);
  const drawingHtml = useMemo(() => drawingSetHtml(drawingInput(p, c, v, companyName, logoUrl)), [p, c, v, companyName, logoUrl]);
  const blocking = v.checks.filter((x) => x.blocking).length;

  const refresh = async () => {
    const [r, q] = await Promise.all([loadPermits(db, clientId), listQuotes(db, clientId).catch(() => [] as QuoteRow[])]);
    setRecords(r.steps);
    setDocs(r.docs);
    setQuotes(q);
    return { ...r, quotes: q };
  };

  useEffect(() => {
    void sha256(drawingHtml).then(setDrawingSha);
  }, [drawingHtml]);

  const attachDrawings = async () => {
    // Pin the issue date so the attached set and the screen keep matching after today.
    if (!p.drawing?.date) set((s) => ({ ...s, drawing: { ...s.drawing, date: d.date } }));
    const html = drawingHtml;
    const hash = await sha256(html);
    const name = `Drawing set E-1 to E-7 · ${v.option.label} · Rev ${d.revision} · ${d.date}.html`;
    await uploadPermitFile(db, { companyId, clientId }, 'pee_seal', 'drawing_set', new Blob([html], { type: 'text/html' }), name, 'drawing_set', {
      option: v.option.label,
      revision: d.revision,
      issueDate: d.date,
      sha256: hash,
    });
  };

  const bestQuote = quoteForPermits(quotes);

  const attachBestQuote = async (q: QuoteRow) => {
    await attachQuote(db, clientId, 'lgu_electrical', 'project_cost', { id: q.id, quoteNo: q.quoteNo, pdfPath: q.pdfPath!, option: q.option });
    if (ctx.exportMode === 'net-metering')
      await attachQuote(db, clientId, 'meralco_net_metering', 'system_quote', { id: q.id, quoteNo: q.quoteNo, pdfPath: q.pdfPath!, option: q.option });
  };

  // Load, then file the drawing set and the quote by themselves the first time (editors only).
  useEffect(() => {
    let live = true;
    autoDone.current = false;
    setLoaded(false);
    setErr(null);
    refresh()
      .then(async (r) => {
        if (!live) return;
        setLoaded(true);
        if (!canEdit || autoDone.current) return;
        autoDone.current = true;
        const done: string[] = [];
        if (!r.docs.some((x) => x.kind === 'drawing_set') && !blocking && !c.preliminary) {
          await attachDrawings();
          done.push(`the ${v.option.label} drawing set`);
        }
        const q = quoteForPermits(r.quotes);
        if (q && !r.docs.some((x) => x.kind === 'quote')) {
          await attachBestQuote(q);
          done.push(`quote ${q.quoteNo ?? ''}`.trim());
        }
        if (done.length && live) {
          setInfo(`Attached ${done.join(' and ')} to the permit file.`);
          await refresh();
        }
      })
      .catch((e) => live && (setErr((e as Error).message), setLoaded(true)));
    return () => {
      live = false;
    };
  }, [clientId]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setErr(null);
    try {
      await serial.current(key, fn);
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const recordOf = (s: StepView): StepRecord =>
    s.record ?? { code: s.def.code, status: s.status, submittedOn: null, approvedOn: null, referenceNo: null, notes: null, checked: [] };

  const update = (s: StepView, patch: Partial<StepRecord>) => {
    const next = { ...recordOf(s), ...patch };
    if (patch.status === 'submitted' && !next.submittedOn) next.submittedOn = today();
    if (patch.status === 'approved' && !next.approvedOn) next.approvedOn = today();
    // Show it at once; the save follows.
    setRecords((rs) => [...rs.filter((r) => r.code !== next.code), next]);
    void run(`step:${s.def.code}`, () => saveStep(db, clientId, next));
  };

  const lastDrawing = docs.find((x) => x.kind === 'drawing_set');
  const drawingStale = !!lastDrawing && !!drawingSha && lastDrawing.detail.sha256 !== drawingSha;
  const lastQuote = docs.find((x) => x.kind === 'quote');
  const quoteStale = !!bestQuote && !!lastQuote && lastQuote.quoteId !== bestQuote.id;

  const print = () =>
    printHtml(permitChecklistHtml(view, { clientName: p.clientName, siteAddress: d.siteAddress, companyName, today: today(), exportMode: ctx.exportMode, utility: du }));

  return (
    <div className="stack">
      {err && <div className="banner fail">{err}</div>}
      {info && (
        <div className="banner pass">
          {info}{' '}
          <button className="link" onClick={() => setInfo(null)}>
            OK
          </button>
        </div>
      )}
      <section className="card">
        <div className="row-between">
          <h2>Permits and {du}</h2>
          <button className="ghost small" onClick={print} title="A4 checklist with status, dates and what each office needs">
            Print checklist
          </button>
        </div>
        <div className="facts">
          <div className="fact">
            <strong>
              {summary.done} of {summary.needed}
            </strong>
            <span className="muted">steps done</span>
          </div>
          <div className="fact">
            <strong>{summary.next ? summary.next.def.title : 'All done'}</strong>
            <span className="muted">next step</span>
          </div>
          <div className="fact">
            <strong className={summary.late ? 'danger' : ''}>{summary.late}</strong>
            <span className="muted">past the legal deadline</span>
          </div>
          <div className="fact">
            <strong>{ctx.exportMode === 'net-metering' ? 'Net metering' : 'Zero export'}</strong>
            <span className="muted">from Project & assumptions</span>
          </div>
        </div>
        <More>
          Steps follow doc 05, Meralco’s net-metering and zero-export pages, JMC No. 001 s. 2026 and the DOE advisory of 30 Mar 2026, checked on{' '}
          {PERMIT_RULES_CHECKED}. Rules change: confirm with the LGU and {du} for each job. Deadlines count Monday to Friday; holidays push them later.
        </More>
      </section>

      <section className="card">
        <h3>Files from this app</h3>
        <div className="permit-auto">
          <div>
            <strong>Drawing set E-1 to E-7</strong>{' '}
            {lastDrawing ? (
              <>
                <button className="link" onClick={() => openPermitDoc(db, lastDrawing).catch((e) => setErr((e as Error).message))}>
                  Open
                </button>{' '}
                <span className="muted">
                  {lastDrawing.detail.option} · Rev {lastDrawing.detail.revision} · {lastDrawing.detail.issueDate}
                </span>
                {drawingStale && <span className="tag">Design or title block changed since</span>}
              </>
            ) : (
              <span className="muted">not attached yet</span>
            )}
            {blocking > 0 && (
              <small>
                {v.option.label} has red checks, so the sheets say NOT FOR PERMIT.{' '}
                <button className="link" onClick={() => goto('drawings')}>
                  Drawings
                </button>
              </small>
            )}
          </div>
          {canEdit && (
            <button className="small" disabled={!!busy || !loaded || c.preliminary} onClick={() => run('drawings', attachDrawings)}>
              {busy === 'drawings' ? 'Attaching…' : lastDrawing ? `Attach ${v.option.label} again` : `Attach ${v.option.label}`}
            </button>
          )}
        </div>
        <div className="permit-auto">
          <div>
            <strong>Quote</strong>{' '}
            {lastQuote ? (
              <>
                <button className="link" onClick={() => openPermitDoc(db, lastQuote).catch((e) => setErr((e as Error).message))}>
                  {lastQuote.name}
                </button>
                {quoteStale && <span className="tag">A newer quote exists</span>}
              </>
            ) : bestQuote ? (
              <span className="muted">not attached yet</span>
            ) : (
              <span className="muted">
                no sent or approved quote yet.{' '}
                <button className="link" onClick={() => goto('quote')}>
                  Quote
                </button>
              </span>
            )}
          </div>
          {canEdit && bestQuote && (!lastQuote || quoteStale) && (
            <button className="small" disabled={!!busy || !loaded} onClick={() => run('quote', () => attachBestQuote(bestQuote))}>
              Attach {bestQuote.quoteNo ?? 'quote'}
            </button>
          )}
        </div>
      </section>

      {loaded && (
        <NetMeteringCard p={p} v={v} companyName={companyName} logoUrl={logoUrl} docs={docs} cloud={cloud} run={run} busy={busy} />
      )}

      {!loaded && <p className="muted">Loading permits…</p>}
      {loaded &&
        view.map((s, i) => (
          <StepCard
            key={s.def.code}
            n={i + 1}
            s={s}
            defaultOpen={s.late || s.def.code === summary.next?.def.code || s.status === 'submitted' || s.status === 'rejected'}
            docs={docs.filter((x) => x.stepCode === s.def.code)}
            canEdit={canEdit}
            busy={busy}
            update={(patch) => update(s, patch)}
            upload={(reqCode, file) => run(`up:${s.def.code}:${reqCode ?? ''}`, () => uploadPermitFile(db, { companyId, clientId }, s.def.code, reqCode, file, file.name))}
            open={(doc) => openPermitDoc(db, doc).catch((e) => setErr((e as Error).message))}
            remove={(doc) => {
              if (window.confirm(`Remove ${doc.name} from the permit file?${doc.kind === 'quote' ? ' The quote itself stays.' : ''}`))
                void run(`rm:${doc.id}`, () => removePermitDoc(db, doc));
            }}
          />
        ))}
      <p className="muted">Prepared for review — must be signed and sealed by a licensed PEE before permit submission.</p>
    </div>
  );
}

interface StepProps {
  n: number;
  /** Open the next step and anything waiting or late; the rest stay folded so the list stays short. */
  defaultOpen: boolean;
  s: StepView;
  docs: PermitDoc[];
  canEdit: boolean;
  busy: string | null;
  update: (patch: Partial<StepRecord>) => void;
  upload: (reqCode: string | null, file: File) => void;
  open: (doc: PermitDoc) => void;
  remove: (doc: PermitDoc) => void;
}

const pillClass = (st: PermitStatus, late: boolean) =>
  late || st === 'rejected' ? 'fail' : st === 'approved' ? 'pass' : st === 'not_needed' ? '' : 'warn';

function StepCard({ n, defaultOpen, s, docs, canEdit, busy, update, upload, open, remove }: StepProps) {
  const r = s.record;
  const [notes, setNotes] = useState(r?.notes ?? '');
  const [ref, setRef] = useState(r?.referenceNo ?? '');
  useEffect(() => setNotes(r?.notes ?? ''), [r?.notes]);
  useEffect(() => setRef(r?.referenceNo ?? ''), [r?.referenceNo]);
  const [openCard, setOpenCard] = useState(defaultOpen);
  const files = (reqCode: string | null) => docs.filter((x) => x.reqCode === reqCode);
  const ticked = new Set(r?.checked ?? []);

  return (
    <section className={`card permit-step${s.status === 'not_needed' ? ' dim' : ''}`}>
      <div className="row-between">
        <button className="link permit-title" onClick={() => setOpenCard((o) => !o)} aria-expanded={openCard}>
          {n}. {s.def.title}
        </button>
        <div className="row">
          {s.applies === 'check' && s.untouched && <span className="tag">Check if needed</span>}
          <span className={`pill ${pillClass(s.status, s.late)}`}>{s.late ? 'Past deadline' : STATUS_LABEL[s.status]}</span>
        </div>
      </div>
      <small>
        {s.def.office}. {s.why}
        {!openCard && s.status !== 'not_needed' && (
          <> {s.requirements.filter((x) => x.done).length} of {s.requirements.length} items ready.</>
        )}
      </small>
      {openCard && (
        <>
          <div className="grid3" style={{ marginTop: 12 }}>
            <label>
              Status
              <Select value={s.status} disabled={!canEdit} onChange={(e) => update({ status: e.target.value as PermitStatus })}>
                {STATUSES.map((x) => (
                  <option key={x} value={x}>
                    {STATUS_LABEL[x]}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Submitted
              <input type="date" value={r?.submittedOn ?? ''} disabled={!canEdit} onChange={(e) => update({ submittedOn: e.target.value || null })} />
            </label>
            <label>
              Approved / received
              <input type="date" value={r?.approvedOn ?? ''} min={r?.submittedOn ?? undefined} disabled={!canEdit} onChange={(e) => update({ approvedOn: e.target.value || null })} />
            </label>
            <label>
              Reference no.
              <input
                value={ref}
                maxLength={120}
                disabled={!canEdit}
                placeholder="Permit or application no."
                onChange={(e) => setRef(e.target.value)}
                onBlur={() => ref !== (r?.referenceNo ?? '') && update({ referenceNo: ref })}
              />
            </label>
          </div>
          {s.def.deadline && (
            <p className={s.late ? 'banner fail' : 'muted'} style={{ marginTop: 8 }}>
              {s.dueOn
                ? s.late
                  ? s.def.deadline.whenLate
                  : `Due by ${s.dueOn}: ${s.def.deadline.workingDays} working days from submission (${s.def.deadline.rule}).`
                : `${s.def.deadline.workingDays} working days from submission (${s.def.deadline.rule}). Enter the submitted date to see the due date.`}
            </p>
          )}
          <ul className="permit-reqs">
            {s.requirements.map(({ req, byFile, done }) => (
              <li key={req.code} className={done ? 'done' : ''}>
                <label className="permit-req">
                  <input
                    type="checkbox"
                    checked={done}
                    disabled={!canEdit || byFile}
                    title={byFile ? 'A file is attached' : 'Tick when you have it'}
                    onChange={(e) => {
                      const next = new Set(ticked);
                      if (e.target.checked) next.add(req.code);
                      else next.delete(req.code);
                      update({ checked: [...next] });
                    }}
                  />
                  <span>
                    {req.label}
                    {req.auto && <span className="tag">from this app</span>}
                    {req.hint && <small>{req.hint}</small>}
                  </span>
                </label>
                <FileList docs={files(req.code)} canEdit={canEdit} open={open} remove={remove} />
                {canEdit && !req.auto && (
                  <UploadButton busy={busy === `up:${s.def.code}:${req.code}`} onFile={(f) => upload(req.code, f)} />
                )}
              </li>
            ))}
          </ul>
          {files(null).length > 0 && (
            <div>
              <strong>Other files</strong>
              <FileList docs={files(null)} canEdit={canEdit} open={open} remove={remove} />
            </div>
          )}
          {canEdit && (
            <div className="row" style={{ marginTop: 8 }}>
              <UploadButton label="Upload another file" busy={busy === `up:${s.def.code}:`} onFile={(f) => upload(null, f)} />
            </div>
          )}
          {(s.def.fees || s.def.notes?.length) && (
            <ul className="permit-notes muted">
              {s.def.fees && <li>Fees: {s.def.fees}</li>}
              {s.def.notes?.map((x) => <li key={x}>{x}</li>)}
            </ul>
          )}
          <label style={{ marginTop: 8 }}>
            Notes
            <textarea
              rows={2}
              maxLength={2000}
              value={notes}
              disabled={!canEdit}
              placeholder="Who you talked to, what was returned, next follow-up"
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => notes !== (r?.notes ?? '') && update({ notes })}
            />
          </label>
          <small>Source: {s.def.source}.</small>
        </>
      )}
    </section>
  );
}

function FileList({ docs, canEdit, open, remove }: { docs: PermitDoc[]; canEdit: boolean; open: (d: PermitDoc) => void; remove: (d: PermitDoc) => void }) {
  if (!docs.length) return null;
  return (
    <ul className="permit-files">
      {docs.map((doc) => (
        <li key={doc.id}>
          <button className="link" onClick={() => open(doc)}>
            {doc.name}
          </button>{' '}
          <span className="muted">{doc.createdAt.slice(0, 10)}</span>
          {canEdit && (
            <button className="link danger" onClick={() => remove(doc)} aria-label={`Remove ${doc.name}`}>
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function UploadButton({ label = 'Upload', busy, onFile }: { label?: string; busy: boolean; onFile: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className="ghost small" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : label}
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
    </>
  );
}
