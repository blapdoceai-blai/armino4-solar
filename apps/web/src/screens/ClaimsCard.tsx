import { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { COVER_LABEL, isoDate, type TicketRecord, type WarrantyView } from '../aftersales';
import {
  CLAIM_STATUSES,
  CLAIM_STATUS_LABEL,
  CLAIM_STEPS,
  COVER_TEXT,
  OUTCOME_LABEL,
  PART_LABEL,
  claimAge,
  claimAlerts,
  claimFormHtml,
  claimFromTicket,
  claimMessage,
  claimNo,
  coverOf,
  fileProblem,
  isOpenClaim,
  stepIndex,
  type ClaimEvent,
  type ClaimFile,
  type ClaimInput,
  type ClaimOutcome,
  type ClaimRecord,
  type ClaimStatus,
  type PartType,
} from '../claims';
import {
  addClaimNote,
  claimFileUrls,
  claimPhotoDataUrl,
  createClaim,
  loadClaims,
  removeClaim,
  removeClaimFile,
  saveClaim,
  uploadClaimFile,
} from '../cloud/claims';
import { installerSuppliers, type InstallerSupplier } from '../cloud/suppliers';
import { printHtml } from '../print';
import { serialByKey } from '../cloud/serial';
import { More } from '../More';
import { Select } from '../Select';

interface Props {
  db: SupabaseClient;
  companyId: string;
  clientId: string;
  canWork: boolean;
  canEdit: boolean;
  userId: string;
  companyName?: string;
  siteAddress: string;
  warranties: WarrantyView[];
  tickets: TicketRecord[];
  commissionedOn: string | null;
  /** "File warranty claim" pressed on a service ticket. */
  fromTicket: TicketRecord | null;
  clearFromTicket: () => void;
}

const today = () => isoDate(new Date());
const numOrNull = (s: string) => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s));
const pillOf = (s: ClaimStatus) => (s === 'closed' ? 'pass' : s === 'rejected' || s === 'info_needed' ? 'fail' : s === 'draft' ? '' : 'warn');
/** Last part of an address ("…, Quezon City") for the brand form; app suppliers get no site at all. */
const cityOf = (addr: string) => addr.split(',').map((x) => x.trim()).filter(Boolean).slice(-1)[0] ?? null;

/**
 * Warranty claims for one client (migration 46): log a failed part, file it with the supplier or the
 * brand, and follow it to the replacement or repair. A registered supplier answers in its own app;
 * for anyone else the installer prints the claim form or copies a ready message.
 */
export function ClaimsCard(props: Props) {
  const { db, companyId, clientId, canWork, canEdit, warranties, tickets, commissionedOn, fromTicket } = props;
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [events, setEvents] = useState<ClaimEvent[]>([]);
  const [files, setFiles] = useState<ClaimFile[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [suppliers, setSuppliers] = useState<InstallerSupplier[]>([]);
  const [draft, setDraft] = useState<ClaimInput | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const serial = useRef(serialByKey());
  const box = useRef<HTMLElement>(null);
  const now = today();

  const refresh = async () => {
    const r = await loadClaims(db, clientId);
    setClaims(r.claims);
    setEvents(r.events);
    setFiles(r.files);
    setUrls(await claimFileUrls(db, r.files));
  };
  useEffect(() => {
    let live = true;
    setLoaded(false);
    setErr(null);
    refresh()
      .catch((e) => live && setErr((e as Error).message))
      .finally(() => live && setLoaded(true));
    // Supplier accounts (migration 34) may not be run: claims then go to the brand only.
    installerSuppliers(db)
      .then((s) => live && setSuppliers(s))
      .catch(() => live && setSuppliers([]));
    return () => {
      live = false;
    };
  }, [clientId]);

  useEffect(() => {
    if (!fromTicket) return;
    setDraft(claimFromTicket(fromTicket, warranties, commissionedOn, now));
    props.clearFromTicket();
    box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [fromTicket]);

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

  const update = (c: ClaimRecord, patch: Partial<ClaimRecord>) => {
    const next = { ...c, ...patch };
    setClaims((cs) => cs.map((x) => (x.id === c.id ? next : x)));
    // Status steps stamp dates and log on the server: reload to show them.
    void run(`c:${c.id}`, async () => void (await saveClaim(db, next)), 'status' in patch || 'supplierId' in patch);
  };

  const supplierOf = (id: string | null) => suppliers.find((s) => s.id === id) ?? null;
  const al = claimAlerts(claims, now);
  const open = claims.filter(isOpenClaim);

  const print = (c: ClaimRecord) =>
    run(
      `p:${c.id}`,
      async () => {
        const mine = files.filter((f) => f.claimId === c.id).slice(0, 9);
        const srcs = await Promise.all(mine.map((f) => claimPhotoDataUrl(db, f)));
        const s = supplierOf(c.supplierId);
        printHtml(
          claimFormHtml(c, {
            companyName: props.companyName ?? 'Installer',
            to: c.claimTo === 'brand' ? c.contact || 'the brand' : (s?.name ?? 'the supplier'),
            siteCity: c.claimTo === 'brand' ? cityOf(props.siteAddress) : null,
            printedOn: now,
            events: events.filter((e) => e.claimId === c.id),
            photos: mine.map((f, i) => ({ caption: f.caption ?? f.name, src: srcs[i] ?? '' })).filter((x) => x.src),
          }),
        );
      },
      false,
    );

  if (!loaded) return <p className="muted">Loading warranty claims…</p>;

  return (
    <section className="card" ref={box}>
      <div className="row-between">
        <h3>Warranty claims</h3>
        {canWork && !draft && (
          <button className="primary small" onClick={() => setDraft(claimFromTicket(null, warranties, commissionedOn, now, 'inverter'))}>
            Log a failed part
          </button>
        )}
      </div>
      <More>
        Log the failed part with its serial, symptoms and photos, then file it with the supplier you bought it from or with the brand. Suppliers on the app answer
        here; for anyone else, print the claim form or copy the message. {open.length ? `${open.length} open.` : ''}
      </More>
      {err && <div className="banner fail">{err}</div>}
      {al.length > 0 && (
        <ul className="aftersales-alerts">
          {al.map((a, i) => (
            <li key={i} className={a.level}>
              {a.text}
            </li>
          ))}
        </ul>
      )}
      {draft && (
        <NewClaim
          draft={draft}
          setDraft={setDraft}
          warranties={warranties}
          tickets={tickets}
          suppliers={suppliers}
          commissionedOn={commissionedOn}
          busy={busy === 'new'}
          save={(c) =>
            run('new', async () => {
              await createClaim(db, clientId, c);
              setDraft(null);
            })
          }
        />
      )}
      {claims.length === 0 && !draft && <p className="muted">No warranty claims.</p>}
      <div className="aftersales-list">
        {claims.map((c) => (
          <ClaimCard
            key={c.id}
            c={c}
            supplier={supplierOf(c.supplierId)}
            suppliers={suppliers}
            ticket={tickets.find((t) => t.id === c.ticketId) ?? null}
            events={events.filter((e) => e.claimId === c.id)}
            files={files.filter((f) => f.claimId === c.id)}
            urls={urls}
            today={now}
            canWork={canWork}
            canEdit={canEdit}
            userId={props.userId}
            busy={busy}
            companyName={props.companyName ?? 'Installer'}
            siteCity={cityOf(props.siteAddress)}
            update={(patch) => update(c, patch)}
            note={(body, kind) => run(`n:${c.id}`, () => addClaimNote(db, c.id, body, kind))}
            upload={(f, caption) => run(`up:${c.id}`, () => uploadClaimFile(db, { companyId, clientId }, c.id, f, caption))}
            removeFile={(f) => {
              if (window.confirm(`Remove ${f.name}?`)) void run(`rm:${f.id}`, () => removeClaimFile(db, f));
            }}
            print={() => print(c)}
            remove={() => {
              if (window.confirm(`Delete claim ${claimNo(c.seq)} with its log and photos?`)) void run(`c:${c.id}`, () => removeClaim(db, c, files));
            }}
          />
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- new claim

function SupplierPick({ value, suppliers, onChange, disabled }: { value: string | null; suppliers: InstallerSupplier[]; onChange: (id: string | null) => void; disabled?: boolean }) {
  return (
    <Select value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Pick the supplier…</option>
      {suppliers.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
          {s.registered ? ' · answers on the app' : ''}
        </option>
      ))}
    </Select>
  );
}

function NewClaim({
  draft: d,
  setDraft,
  warranties,
  tickets,
  suppliers,
  commissionedOn,
  busy,
  save,
}: {
  draft: ClaimInput;
  setDraft: (d: ClaimInput | null) => void;
  warranties: WarrantyView[];
  tickets: TicketRecord[];
  suppliers: InstallerSupplier[];
  commissionedOn: string | null;
  busy: boolean;
  save: (c: ClaimInput) => void;
}) {
  const set = (p: Partial<ClaimInput>) => setDraft({ ...d, ...p });
  const problem = fileProblem(d);
  const cover = coverOf(d, today());
  const s = suppliers.find((x) => x.id === d.supplierId);
  return (
    <div className="aftersales-item claim-new">
      <strong>New warranty claim</strong>
      <div className="grid3" style={{ marginTop: 8 }}>
        <label>
          Warranty
          <Select
            value={d.warrantyCode ?? ''}
            onChange={(e) => {
              const t = tickets.find((x) => x.id === d.ticketId) ?? null;
              const next = claimFromTicket(t, warranties, commissionedOn, today(), e.target.value || null);
              set({ warrantyCode: next.warrantyCode, partType: next.partType, product: next.product, serials: next.serials, installedOn: next.installedOn, warrantyEndOn: next.warrantyEndOn });
            }}
          >
            <option value="">Not on the list</option>
            {warranties.map((w) => (
              <option key={w.w.code} value={w.w.code}>
                {w.w.label} · {COVER_LABEL[w.status]}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Part
          <Select value={d.partType} onChange={(e) => set({ partType: e.target.value as PartType })}>
            {(Object.keys(PART_LABEL) as PartType[]).map((x) => (
              <option key={x} value={x}>
                {PART_LABEL[x]}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Brand and model
          <input value={d.product} maxLength={300} placeholder="e.g. Deye SUN-12K-SG01LP1-EU" onChange={(e) => set({ product: e.target.value })} />
        </label>
        <label>
          How many failed
          <input type="number" min={1} max={999} value={d.qty} onChange={(e) => set({ qty: Math.max(1, Number(e.target.value) || 1) })} />
        </label>
        <label>
          Failed on
          <input type="date" value={d.failedOn ?? ''} max={today()} onChange={(e) => set({ failedOn: e.target.value || null })} />
        </label>
        <label>
          Error code
          <input value={d.errorCode ?? ''} maxLength={120} placeholder="As shown on the screen or app" onChange={(e) => set({ errorCode: e.target.value || null })} />
        </label>
        <label>
          Installed / commissioned
          <input type="date" value={d.installedOn ?? ''} onChange={(e) => set({ installedOn: e.target.value || null })} />
        </label>
        <label>
          Product warranty until
          <input type="date" value={d.warrantyEndOn ?? ''} onChange={(e) => set({ warrantyEndOn: e.target.value || null })} />
          <small className={cover === 'out' ? 'warn-text' : ''}>{COVER_TEXT[cover]}</small>
        </label>
        <label>
          Ticket
          <Select value={d.ticketId ?? ''} onChange={(e) => set({ ticketId: e.target.value || null })}>
            <option value="">No ticket</option>
            {tickets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.reportedOn} · {t.title}
              </option>
            ))}
          </Select>
        </label>
        <label style={{ gridColumn: '1 / -1' }}>
          Serial number{d.qty > 1 ? 's (one per line)' : ''}
          <textarea rows={d.qty > 1 ? 3 : 1} maxLength={4000} value={d.serials ?? ''} placeholder="From the label on the unit" onChange={(e) => set({ serials: e.target.value || null })} />
        </label>
        <label style={{ gridColumn: '1 / -1' }}>
          What happens
          <textarea rows={2} maxLength={4000} value={d.symptoms ?? ''} placeholder="What the unit does, since when, under what conditions" onChange={(e) => set({ symptoms: e.target.value || null })} />
        </label>
        <label style={{ gridColumn: '1 / -1' }}>
          Checks done before claiming
          <textarea
            rows={2}
            maxLength={4000}
            value={d.checksDone ?? ''}
            placeholder="e.g. restarted, checked DC voltage per string, firmware version, swapped cables"
            onChange={(e) => set({ checksDone: e.target.value || null })}
          />
        </label>
        <label>
          Claim with
          <Select value={d.claimTo} onChange={(e) => set({ claimTo: e.target.value as ClaimInput['claimTo'] })}>
            <option value="supplier">The supplier we bought from</option>
            <option value="brand">The brand / maker’s service desk</option>
          </Select>
        </label>
        {d.claimTo === 'supplier' ? (
          <label>
            Supplier
            <SupplierPick value={d.supplierId} suppliers={suppliers} onChange={(id) => set({ supplierId: id })} />
            {s && <More>{s.registered ? 'They see this claim in their app once you file it (not the client’s name or address).' : 'Not on the app: print the form or copy the message to send.'}</More>}
          </label>
        ) : (
          <label>
            Brand service contact
            <input value={d.contact ?? ''} maxLength={300} placeholder="Name, email or phone of the service desk" onChange={(e) => set({ contact: e.target.value || null })} />
          </label>
        )}
      </div>
      <p className="muted small">Add photos of the unit, the serial label and the error after saving.</p>
      {problem && <small className="warn-text">{problem}</small>}
      <div className="row" style={{ marginTop: 8 }}>
        <button className="primary small" disabled={busy || !!problem} onClick={() => save({ ...d, status: 'filed' })}>
          {busy ? 'Saving…' : 'File claim'}
        </button>
        <button className="small" disabled={busy || d.product.trim().length < 2} onClick={() => save({ ...d, status: 'draft' })}>
          Save as not sent
        </button>
        <button className="ghost small" onClick={() => setDraft(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- one claim

function Steps({ status }: { status: ClaimStatus }) {
  const at = stepIndex(status);
  return (
    <ol className="claim-steps" aria-label="Claim progress">
      {CLAIM_STEPS.map((s, i) => {
        const label = i === at && (status === 'info_needed' || status === 'rejected') ? CLAIM_STATUS_LABEL[status] : CLAIM_STATUS_LABEL[s];
        const cls = i < at ? 'done' : i === at ? (status === 'rejected' || status === 'info_needed' ? 'fail' : 'now') : '';
        return (
          <li key={s} className={cls}>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

function ClaimCard({
  c,
  supplier,
  suppliers,
  ticket,
  events,
  files,
  urls,
  today: now,
  canWork,
  canEdit,
  userId,
  busy,
  companyName,
  siteCity,
  update,
  note,
  upload,
  removeFile,
  print,
  remove,
}: {
  c: ClaimRecord;
  supplier: InstallerSupplier | null;
  suppliers: InstallerSupplier[];
  ticket: TicketRecord | null;
  events: ClaimEvent[];
  files: ClaimFile[];
  urls: Record<string, string>;
  today: string;
  canWork: boolean;
  canEdit: boolean;
  userId: string;
  busy: string | null;
  companyName: string;
  siteCity: string | null;
  update: (p: Partial<ClaimRecord>) => void;
  note: (body: string, kind: 'note' | 'follow_up') => void;
  upload: (f: File, caption: string | null) => void;
  removeFile: (f: ClaimFile) => void;
  print: () => void;
  remove: () => void;
}) {
  const [open, setOpen] = useState(c.status === 'draft' || c.status === 'info_needed' || (isOpenClaim(c) && !!c.followUpOn && c.followUpOn <= now));
  const text = () => ({
    product: c.product,
    serials: c.serials ?? '',
    errorCode: c.errorCode ?? '',
    symptoms: c.symptoms ?? '',
    checksDone: c.checksDone ?? '',
    contact: c.contact ?? '',
    caseRef: c.caseRef ?? '',
    courier: c.courier ?? '',
    newSerials: c.newSerials ?? '',
    cost: c.costPhp?.toString() ?? '',
    credit: c.creditPhp?.toString() ?? '',
    notes: c.notes ?? '',
  });
  const [f, setF] = useState(text);
  useEffect(() => setF(text()), [c.updatedAt, c.product, c.serials, c.caseRef, c.courier, c.newSerials, c.notes, c.costPhp, c.creditPhp]);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const onApp = c.claimTo === 'supplier' && !!supplier?.registered;
  const to = c.claimTo === 'brand' ? c.contact || 'the brand' : (supplier?.name ?? 'supplier');
  const age = claimAge(c, now);
  const cover = coverOf(c, now);
  const lastSupplier = [...events].reverse().find((e) => e.side === 'supplier');
  const blur = (k: keyof ReturnType<typeof text>, patch: Partial<ClaimRecord>, before: string) => f[k] !== before && update(patch);
  const problem = c.status === 'draft' ? fileProblem(c) : null;
  const message = useMemo(() => claimMessage(c, { companyName, to, siteCity: c.claimTo === 'brand' ? siteCity : null }), [c, companyName, to, siteCity]);

  return (
    <div className={`aftersales-item ${c.status === 'closed' ? 'pass' : c.status === 'rejected' || c.status === 'info_needed' ? 'fail' : 'warn'}`}>
      <div className="row-between">
        <button className="link permit-title" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
          {claimNo(c.seq)} · {c.qty > 1 ? `${c.qty} × ` : ''}
          {c.product}
        </button>
        <span className="row">
          {onApp && <span className="pill">On the app</span>}
          {lastSupplier && isOpenClaim(c) && c.supplierUpdatedAt && <span className="pill warn">Supplier answered {c.supplierUpdatedAt.slice(0, 10)}</span>}
          <span className={`pill ${pillOf(c.status)}`}>
            {CLAIM_STATUS_LABEL[c.status]}
            {c.outcome && c.status === 'closed' ? ` · ${OUTCOME_LABEL[c.outcome]}` : ''}
          </span>
        </span>
      </div>
      <small>
        To {to}
        {c.filedOn ? ` · filed ${c.filedOn}` : ' · not sent yet'}
        {age != null ? ` · ${age} day${age === 1 ? '' : 's'}${isOpenClaim(c) ? ' so far' : ''}` : ''}
        {c.caseRef ? ` · case ${c.caseRef}` : ''}
        {c.followUpOn && isOpenClaim(c) ? ` · follow up ${c.followUpOn}` : ''}
        {ticket ? ` · ticket: ${ticket.title}` : ''}
      </small>
      {open && (
        <>
          <Steps status={c.status} />
          {c.status === 'draft' && (
            <div className="row" style={{ margin: '6px 0' }}>
              <button className="primary small" disabled={!canWork || !!problem || busy === `c:${c.id}`} onClick={() => update({ status: 'filed' })}>
                File claim
              </button>
              {problem && <small className="warn-text">{problem}</small>}
            </div>
          )}
          <div className="grid3" style={{ marginTop: 8 }}>
            <label>
              Status
              <Select value={c.status} disabled={!canWork || (c.status === 'draft' && !!problem)} onChange={(e) => update({ status: e.target.value as ClaimStatus })}>
                {CLAIM_STATUSES.map((s) => (
                  <option key={s} value={s} disabled={s !== 'draft' && s !== c.status && c.status === 'draft' && !!problem}>
                    {CLAIM_STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            </label>
            {(c.status === 'received' || c.status === 'closed' || c.status === 'rejected' || c.outcome) && (
              <label>
                Outcome
                <Select value={c.outcome ?? ''} disabled={!canWork} onChange={(e) => update({ outcome: (e.target.value || null) as ClaimOutcome | null })}>
                  <option value="">Not yet</option>
                  {(Object.keys(OUTCOME_LABEL) as ClaimOutcome[]).map((x) => (
                    <option key={x} value={x}>
                      {OUTCOME_LABEL[x]}
                    </option>
                  ))}
                </Select>
                {c.status === 'closed' && !c.outcome && <small className="warn-text">Say how it ended.</small>}
              </label>
            )}
            <label>
              Follow up on
              <input type="date" value={c.followUpOn ?? ''} disabled={!canWork || !isOpenClaim(c)} onChange={(e) => update({ followUpOn: e.target.value || null })} />
            </label>
            <label>
              Case / RMA number
              <input value={f.caseRef} maxLength={80} disabled={!canWork} onChange={(e) => setF({ ...f, caseRef: e.target.value })} onBlur={() => blur('caseRef', { caseRef: f.caseRef || null }, c.caseRef ?? '')} />
            </label>
            <label>
              Courier and tracking
              <input value={f.courier} maxLength={200} disabled={!canWork} onChange={(e) => setF({ ...f, courier: e.target.value })} onBlur={() => blur('courier', { courier: f.courier || null }, c.courier ?? '')} />
            </label>
            <label>
              Replacement serial{c.qty > 1 ? 's' : ''}
              <input value={f.newSerials} maxLength={4000} disabled={!canWork} onChange={(e) => setF({ ...f, newSerials: e.target.value })} onBlur={() => blur('newSerials', { newSerials: f.newSerials || null }, c.newSerials ?? '')} />
              {c.newSerials && <small>Update the serial on the warranty above when it is installed.</small>}
            </label>
            {c.claimTo === 'supplier' ? (
              <label>
                Supplier
                <SupplierPick value={c.supplierId} suppliers={suppliers} disabled={!canWork} onChange={(id) => id && update({ supplierId: id })} />
              </label>
            ) : (
              <label>
                Brand service contact
                <input value={f.contact} maxLength={300} disabled={!canWork} onChange={(e) => setF({ ...f, contact: e.target.value })} onBlur={() => blur('contact', { contact: f.contact || null }, c.contact ?? '')} />
              </label>
            )}
            <label>
              Claim cost to us, ₱
              <input type="number" min={0} step={1} value={f.cost} disabled={!canWork} placeholder="Freight, labour" onChange={(e) => setF({ ...f, cost: e.target.value })} onBlur={() => numOrNull(f.cost) !== c.costPhp && update({ costPhp: numOrNull(f.cost) })} />
            </label>
            <label>
              Credit or refund, ₱
              <input type="number" min={0} step={1} value={f.credit} disabled={!canWork} onChange={(e) => setF({ ...f, credit: e.target.value })} onBlur={() => numOrNull(f.credit) !== c.creditPhp && update({ creditPhp: numOrNull(f.credit) })} />
            </label>
          </div>
          <details className="claim-part">
            <summary>
              Failed part: {PART_LABEL[c.partType]} · serial {c.serials?.split('\n')[0] || 'not entered'} · failed {c.failedOn ?? '?'} ·{' '}
              <span className={cover === 'out' ? 'warn-text' : ''}>{COVER_TEXT[cover]}</span>
            </summary>
            <div className="grid3" style={{ marginTop: 8 }}>
              <label>
                Brand and model
                <input value={f.product} maxLength={300} disabled={!canWork} onChange={(e) => setF({ ...f, product: e.target.value })} onBlur={() => f.product.trim().length >= 2 && blur('product', { product: f.product }, c.product)} />
              </label>
              <label>
                Failed on
                <input type="date" value={c.failedOn ?? ''} disabled={!canWork} onChange={(e) => update({ failedOn: e.target.value || null })} />
              </label>
              <label>
                Error code
                <input value={f.errorCode} maxLength={120} disabled={!canWork} onChange={(e) => setF({ ...f, errorCode: e.target.value })} onBlur={() => blur('errorCode', { errorCode: f.errorCode || null }, c.errorCode ?? '')} />
              </label>
              <label>
                Installed / commissioned
                <input type="date" value={c.installedOn ?? ''} disabled={!canWork} onChange={(e) => update({ installedOn: e.target.value || null })} />
              </label>
              <label>
                Product warranty until
                <input type="date" value={c.warrantyEndOn ?? ''} disabled={!canWork} onChange={(e) => update({ warrantyEndOn: e.target.value || null })} />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                Serial numbers (one per line)
                <textarea rows={2} maxLength={4000} value={f.serials} disabled={!canWork} onChange={(e) => setF({ ...f, serials: e.target.value })} onBlur={() => blur('serials', { serials: f.serials || null }, c.serials ?? '')} />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                What happens
                <textarea rows={2} maxLength={4000} value={f.symptoms} disabled={!canWork} onChange={(e) => setF({ ...f, symptoms: e.target.value })} onBlur={() => blur('symptoms', { symptoms: f.symptoms || null }, c.symptoms ?? '')} />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                Checks done before claiming
                <textarea rows={2} maxLength={4000} value={f.checksDone} disabled={!canWork} onChange={(e) => setF({ ...f, checksDone: e.target.value })} onBlur={() => blur('checksDone', { checksDone: f.checksDone || null }, c.checksDone ?? '')} />
              </label>
            </div>
          </details>

          <div style={{ marginTop: 10 }}>
            <strong>Photos and documents</strong> <small>The unit, the serial label, the error screen, the RMA form, the replacement’s label.</small>
            {files.length > 0 && (
              <div className="install-photos">
                {files.map((x) => (
                  <figure key={x.id}>
                    {urls[x.id] && (x.mime ?? '').startsWith('image/') ? (
                      <a href={urls[x.id]} target="_blank" rel="noreferrer">
                        <img src={urls[x.id]} alt={x.caption ?? x.name} loading="lazy" />
                      </a>
                    ) : (
                      <a className="install-photo-missing" href={urls[x.id]} target="_blank" rel="noreferrer">
                        {x.name}
                      </a>
                    )}
                    <figcaption>
                      {x.caption ?? x.createdAt.slice(0, 10)}
                      {x.side === 'supplier' ? ' · from supplier' : ''}
                      {x.side === 'installer' && (canEdit || x.uploadedBy === userId) && (
                        <button className="link danger" onClick={() => removeFile(x)} aria-label={`Remove ${x.name}`}>
                          Remove
                        </button>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            {canWork && <FileUpload busy={busy === `up:${c.id}`} onFile={upload} />}
          </div>

          <div className="claim-log">
            <strong>Log</strong>
            <ul>
              {events.map((e, i) => (
                <li key={e.id ?? i} className={e.side}>
                  <span className="muted">{e.createdAt.slice(0, 10)}</span>{' '}
                  <strong>{e.side === 'supplier' ? `${supplier?.name ?? 'Supplier'}${e.author ? ` (${e.author})` : ''}` : (e.author ?? 'Us')}</strong>
                  {': '}
                  {e.kind === 'status' ? <em>{CLAIM_STATUS_LABEL[e.status as ClaimStatus] ?? e.status}</em> : e.kind === 'follow_up' ? <>Followed up · {e.body}</> : e.body}
                </li>
              ))}
            </ul>
            {canWork && (
              <div className="row">
                <input
                  value={msg}
                  maxLength={2000}
                  style={{ flex: '1 1 220px' }}
                  placeholder={onApp && c.status !== 'draft' ? `Message to ${supplier!.name} (they see it)` : 'Note: who you called, what they said'}
                  onChange={(e) => setMsg(e.target.value)}
                />
                <button
                  className="small"
                  disabled={!msg.trim() || busy === `n:${c.id}`}
                  onClick={() => {
                    note(msg, 'note');
                    setMsg('');
                  }}
                >
                  {onApp && c.status !== 'draft' ? 'Send' : 'Add note'}
                </button>
                {isOpenClaim(c) && c.status !== 'draft' && (
                  <button
                    className="ghost small"
                    disabled={!msg.trim() || busy === `n:${c.id}`}
                    title="Logs the follow-up and sets the next one a week from today"
                    onClick={() => {
                      note(msg, 'follow_up');
                      setMsg('');
                      const d = new Date(`${now}T00:00:00Z`);
                      d.setUTCDate(d.getUTCDate() + 7);
                      update({ followUpOn: isoDate(d) });
                    }}
                  >
                    Followed up
                  </button>
                )}
              </div>
            )}
          </div>

          <label style={{ marginTop: 8 }}>
            Internal notes (never shown to the supplier)
            <textarea rows={2} maxLength={4000} value={f.notes} disabled={!canWork} onChange={(e) => setF({ ...f, notes: e.target.value })} onBlur={() => blur('notes', { notes: f.notes || null }, c.notes ?? '')} />
          </label>

          <div className="row" style={{ marginTop: 8 }}>
            <button className="ghost small" disabled={busy === `p:${c.id}`} onClick={print} title="A4 claim form with the photos, to email or hand over">
              {busy === `p:${c.id}` ? 'Preparing…' : 'Print claim form'}
            </button>
            {!onApp && (
              <button
                className="ghost small"
                onClick={() => {
                  void navigator.clipboard?.writeText(message).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  });
                }}
                title="Ready text for an email or Messenger"
              >
                {copied ? 'Copied' : 'Copy message'}
              </button>
            )}
            {canEdit && (
              <button className="link danger" onClick={remove}>
                Delete claim
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function FileUpload({ busy, onFile }: { busy: boolean; onFile: (f: File, caption: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState('');
  return (
    <div className="row" style={{ marginTop: 6 }}>
      <input value={caption} maxLength={300} placeholder="Caption (e.g. serial label)" onChange={(e) => setCaption(e.target.value)} style={{ flex: '1 1 180px' }} />
      <button className="ghost small" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : 'Add photo or PDF'}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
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
