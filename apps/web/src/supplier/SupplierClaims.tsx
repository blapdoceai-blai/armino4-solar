import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CLAIM_STATUS_LABEL, COVER_TEXT, OUTCOME_LABEL, PART_LABEL, SUPPLIER_STATUSES, coverOf, isOpenClaim, type ClaimStatus } from '../claims';
import { claimFileUrls, supplierClaims, supplierUpdateClaim, supplierUploadClaimFile, type SupplierClaim } from '../cloud/claims';
import { manilaToday, type MySupplier } from '../cloud/suppliers';
import { More } from '../More';
import { Select } from '../Select';

/**
 * Warranty claims installers filed with this supplier (migration 46). The supplier sees the failed
 * part, serials, dates, symptoms, photos and the log; never the installer's client. It answers with
 * a step (in review, more info needed, approved, rejected, shipped), its case / RMA number, courier
 * and tracking, the replacement serial, a message and files.
 */
export function SupplierClaims({ db, supplier, onCount }: { db: SupabaseClient; supplier: MySupplier; onCount?: (n: number) => void }) {
  const [claims, setClaims] = useState<SupplierClaim[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [showClosed, setShowClosed] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const cs = await supplierClaims(db);
    setClaims(cs);
    onCount?.(cs.filter((c) => c.status === 'filed').length);
    setUrls(await claimFileUrls(db, cs.flatMap((c) => c.files)));
  }, [db]);
  useEffect(() => {
    load().catch((e: Error) => setErr(e.message));
  }, [load]);

  const shown = (claims ?? []).filter((c) => showClosed || isOpenClaim(c));
  const waiting = (claims ?? []).filter((c) => c.status === 'filed').length;
  return (
    <section className="card">
      <div className="row-between">
        <h2>Warranty claims</h2>
        <span className="muted small">
          {(claims ?? []).filter(isOpenClaim).length} open{waiting ? ` · ${waiting} new` : ''}
        </span>
      </div>
      <More>
        Claims installers filed with {supplier.name}. Answer each one: set the step, your case or RMA number, the courier and tracking, and the replacement serial.
        The installer sees your answer at once. You see the product and the fault, not the installer's client.
      </More>
      <label className="row">
        <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed and rejected claims
      </label>
      {err && <div className="banner fail">{err}</div>}
      {!claims && !err && <p className="muted">Loading…</p>}
      {claims && shown.length === 0 && <p className="muted">No {showClosed ? '' : 'open '}claims.</p>}
      <div className="aftersales-list">
        {shown.map((c) => (
          <ClaimAnswer key={c.id} db={db} supplier={supplier} c={c} urls={urls} reload={load} />
        ))}
      </div>
    </section>
  );
}

function ClaimAnswer({ db, supplier, c, urls, reload }: { db: SupabaseClient; supplier: MySupplier; c: SupplierClaim; urls: Record<string, string>; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(c.status === 'filed' || c.status === 'in_review');
  const [status, setStatus] = useState<ClaimStatus | ''>('');
  const [caseRef, setCaseRef] = useState(c.caseRef ?? '');
  const [courier, setCourier] = useState(c.courier ?? '');
  const [newSerials, setNewSerials] = useState(c.newSerials ?? '');
  const [note, setNote] = useState('');
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const closed = c.status === 'closed';
  const needsNote = status === 'rejected' || status === 'info_needed';
  const changed = !!status || caseRef !== (c.caseRef ?? '') || courier !== (c.courier ?? '') || newSerials !== (c.newSerials ?? '') || !!note.trim();
  const cover = coverOf(c, manilaToday());

  const act = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await reload();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    act(async () => {
      await supplierUpdateClaim(db, c.id, { status: status || null, caseRef, courier, newSerials, note });
      setStatus('');
      setNote('');
    }, 'Sent to the installer.');

  return (
    <div className={`aftersales-item ${c.status === 'closed' ? 'pass' : c.status === 'rejected' ? 'fail' : c.status === 'filed' ? 'fail' : 'warn'}`}>
      <div className="row-between">
        <button className="link permit-title" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
          {c.claimNo} · {c.qty > 1 ? `${c.qty} × ` : ''}
          {c.product}
        </button>
        <span className="row">
          {c.status === 'filed' && <span className="pill fail">New</span>}
          <span className={`pill ${c.status === 'closed' ? 'pass' : c.status === 'rejected' ? 'fail' : 'warn'}`}>
            {CLAIM_STATUS_LABEL[c.status]}
            {c.outcome && !isOpenClaim(c) ? ` · ${OUTCOME_LABEL[c.outcome]}` : ''}
          </span>
        </span>
      </div>
      <small>
        From {c.companyName} · filed {c.filedOn}
        {c.caseRef ? ` · your case ${c.caseRef}` : ''}
        {c.receivedOn ? ` · received by installer ${c.receivedOn}` : ''}
      </small>
      {open && (
        <>
          <table className="claim-facts">
            <tbody>
              <tr>
                <th>Part</th>
                <td>
                  {PART_LABEL[c.partType]} · {c.product}
                </td>
              </tr>
              <tr>
                <th>Serial{(c.serials ?? '').includes('\n') ? 's' : ''}</th>
                <td style={{ whiteSpace: 'pre-line', fontFamily: 'monospace' }}>{c.serials ?? '—'}</td>
              </tr>
              <tr>
                <th>Installed</th>
                <td>{c.installedOn ?? '—'}</td>
              </tr>
              <tr>
                <th>Warranty until</th>
                <td>
                  {c.warrantyEndOn ?? '—'} <small className={cover === 'out' ? 'warn-text' : 'muted'}>{COVER_TEXT[cover]}</small>
                </td>
              </tr>
              <tr>
                <th>Failed on</th>
                <td>{c.failedOn ?? '—'}</td>
              </tr>
              <tr>
                <th>Error code</th>
                <td>{c.errorCode ?? '—'}</td>
              </tr>
              <tr>
                <th>What happens</th>
                <td style={{ whiteSpace: 'pre-line' }}>{c.symptoms ?? '—'}</td>
              </tr>
              <tr>
                <th>Checks done</th>
                <td style={{ whiteSpace: 'pre-line' }}>{c.checksDone ?? '—'}</td>
              </tr>
            </tbody>
          </table>
          {c.files.length > 0 && (
            <div className="install-photos">
              {c.files.map((x) => (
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
                    {x.side === 'supplier' ? ' · yours' : ''}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
          <div className="claim-log">
            <strong>Log</strong>
            <ul>
              {c.events.map((e, i) => (
                <li key={i} className={e.side}>
                  <span className="muted">{e.createdAt.slice(0, 10)}</span>{' '}
                  <strong>{e.side === 'supplier' ? `${supplier.name}${e.author ? ` (${e.author})` : ''}` : `${c.companyName}${e.author ? ` (${e.author})` : ''}`}</strong>
                  {': '}
                  {e.kind === 'status' ? <em>{CLAIM_STATUS_LABEL[e.status as ClaimStatus] ?? e.status}</em> : e.body}
                </li>
              ))}
            </ul>
          </div>
          {closed ? (
            <p className="muted small">The installer closed this claim.</p>
          ) : (
            <div className="aftersales-log">
              <strong>Your answer</strong>
              <div className="grid3">
                <label>
                  Step
                  <Select value={status} onChange={(e) => setStatus(e.target.value as ClaimStatus | '')}>
                    <option value="">Keep: {CLAIM_STATUS_LABEL[c.status]}</option>
                    {SUPPLIER_STATUSES.filter((s) => s !== c.status).map((s) => (
                      <option key={s} value={s}>
                        {CLAIM_STATUS_LABEL[s]}
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  Your case / RMA number
                  <input value={caseRef} maxLength={80} onChange={(e) => setCaseRef(e.target.value)} />
                </label>
                <label>
                  Courier and tracking
                  <input value={courier} maxLength={200} placeholder="e.g. LBC 1234 5678" onChange={(e) => setCourier(e.target.value)} />
                </label>
                <label>
                  Replacement serial{c.qty > 1 ? 's' : ''}
                  <input value={newSerials} maxLength={4000} onChange={(e) => setNewSerials(e.target.value)} />
                </label>
                <label style={{ gridColumn: '1 / -1' }}>
                  Message to {c.companyName}
                  {needsNote ? ' (required)' : ''}
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={note}
                    placeholder={status === 'info_needed' ? 'What you need: photos, logs, firmware version…' : status === 'rejected' ? 'Why the claim is rejected' : 'Next steps, where to send the unit…'}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
              </div>
              <div className="row">
                <button className="primary small" disabled={busy || !changed || (needsNote && !note.trim())} onClick={send}>
                  {busy ? 'Sending…' : 'Send answer'}
                </button>
                <input value={caption} maxLength={300} placeholder="File caption (e.g. RMA form)" onChange={(e) => setCaption(e.target.value)} style={{ flex: '1 1 160px' }} />
                <button className="ghost small" disabled={busy} onClick={() => input.current?.click()}>
                  Attach PDF or photo
                </button>
                <input
                  ref={input}
                  type="file"
                  accept="application/pdf,image/png,image/jpeg"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file)
                      void act(async () => {
                        await supplierUploadClaimFile(db, supplier.id, c.id, file, caption || null);
                        setCaption('');
                      }, 'File attached.');
                  }}
                />
              </div>
            </div>
          )}
          {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
        </>
      )}
    </div>
  );
}
