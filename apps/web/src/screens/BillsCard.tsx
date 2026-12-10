import { RequiredPill } from './RequiredPill';
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { preparePhoto } from '../bill-photo';
import {
  addBill,
  applyBillsToSizing,
  BILL_ACCEPT,
  billDrift,
  billSizing,
  confirmAll,
  deleteBill,
  latestRate,
  latestRead,
  listBills,
  MAX_BILL_FILES,
  monthsAgo,
  OLD_BILL_MONTHS,
  oldBillWarning,
  readBill,
  typedBillRow,
  updateBill,
  type Bill,
  type ReadResult,
  type ReadStep,
} from '../cloud/bills';
import { inAppBrowser, openInChromeHref } from '../in-app-browser';
import type { BillsState } from '../cloud/use-bills';
import { num } from '../format';
import { isMeralco, OTHER_UTILITY_ID, utilityAssumptions, utilityFromBill, utilityMatches, utilityShort } from '@armino4/solar-engine';
import type { ProjectState } from '../state';
import { More } from '../More';

interface Props {
  db: SupabaseClient;
  companyId: string;
  clientId: string;
  canEdit: boolean;
  p: ProjectState;
  set: (fn: (p: ProjectState) => ProjectState) => void;
  /** The client's bills, loaded once in App and shared with Sizing. */
  billsState: BillsState;
  /**
   * Set by the card: adds a bill month that was typed but not added (Add this bill not tapped) and
   * returns the client's bills afterwards, or null when the add row is empty. App calls it on Save.
   */
  pendingBill?: MutableRefObject<(() => Promise<Bill[] | null>) | null>;
}

const monthName = (period: string) =>
  new Date(period + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const parseNum = (s: string) => {
  const v = parseFloat(s.replace(/,/g, ''));
  return Number.isFinite(v) && v >= 0 ? v : null;
};

interface Photo {
  id: number;
  file: File;
  url: string | null;
  issues: string[];
}

const monthShort = (ym: string) => monthName(`${ym}-01`);

function Cell({ value, onSave, disabled, label }: { value: number | null; onSave: (v: number | null) => void; disabled: boolean; label: string }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => setText(value == null ? '' : String(value)), [value]);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = text.trim() === '' ? null : parseNum(text);
        if (v !== value) onSave(v);
      }}
    />
  );
}

export function BillsCard({ db, companyId, clientId, canEdit, p, set, billsState, pendingBill }: Props) {
  const { bills, reload, months: avgMonths, setMonths: setAvgMonths } = billsState;
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [scan, setScan] = useState<ReadResult | null>(null);
  const [m, setM] = useState({ month: '', kwh: '', php: '' });
  const [rateText, setRateText] = useState('');
  const typed = useRef(m);
  /** Something is typed in the add row but not added yet: the button lights up so nobody leaves it. */
  const rowTyped = !!(m.month || m.kwh.trim() || m.php.trim());
  typed.current = m;
  useEffect(() => {
    if (!pendingBill) return;
    pendingBill.current = canEdit
      ? async () => {
          const row = typedBillRow(typed.current, parseNum);
          if (!row) return null;
          if ('error' in row) throw new Error(row.error);
          await addBill(db, clientId, row.month, row.kwh, row.amountPhp);
          setM({ month: '', kwh: '', php: '' });
          reload();
          return listBills(db, clientId);
        }
      : null;
    return () => {
      pendingBill.current = null;
    };
  }, [pendingBill, canEdit, db, clientId, reload]);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** Index of the photo the next camera shot replaces; null adds a new one. */
  const retakeAt = useRef<number | null>(null);
  const nextId = useRef(1);

  const urls = useRef<string[]>([]);
  useEffect(() => {
    urls.current = photos.map((x) => x.url).filter((u): u is string => !!u);
  }, [photos]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  useEffect(() => setErr(billsState.error), [billsState.error]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setErr(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const addFiles = async (list: File[]) => {
    if (!list.length) return;
    const at = retakeAt.current;
    retakeAt.current = null;
    setBusy('Preparing the photo…');
    setErr(null);
    try {
      const ready: Photo[] = [];
      for (const f of list) {
        const r = await preparePhoto(f);
        ready.push({ id: nextId.current++, file: r.file, url: r.previewUrl, issues: r.issues });
      }
      setPhotos((cur) => {
        let next: Photo[];
        if (at != null && at < cur.length) {
          const old = cur[at]?.url;
          if (old) URL.revokeObjectURL(old);
          next = [...cur.slice(0, at), ...ready.slice(0, 1), ...cur.slice(at + 1)];
        } else next = [...cur, ...ready];
        if (next.length > MAX_BILL_FILES) {
          next.slice(MAX_BILL_FILES).forEach((x) => x.url && URL.revokeObjectURL(x.url));
          setErr(`Up to ${MAX_BILL_FILES} photos of one bill; the extra ones were left out.`);
          next = next.slice(0, MAX_BILL_FILES);
        }
        return next;
      });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const removePhoto = (id: number) =>
    setPhotos((cur) => {
      const x = cur.find((q) => q.id === id);
      if (x?.url) URL.revokeObjectURL(x.url);
      return cur.filter((q) => q.id !== id);
    });

  const openCamera = (replace: number | null) => {
    retakeAt.current = replace;
    camera.current?.click();
  };

  /** What the reader is doing now, with a seconds counter, so a slow upload never looks like a dead button. */
  const [step, setStep] = useState<{ s: ReadStep; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!step) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [step]);
  const status = useRef<HTMLParagraphElement>(null);
  const stepText = (() => {
    if (!step) return null;
    const secs = Math.max(0, Math.round((now - step.at) / 1000));
    if (step.s.kind === 'upload')
      return `Sending photo ${step.s.index} of ${step.s.count} (${step.s.kb} KB)… ${secs} s`;
    return `Reading the bill… ${secs} s (usually about 20 seconds)`;
  })();

  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const iab = inAppBrowser(ua);
  const chromeHref = iab && typeof window !== 'undefined' ? openInChromeHref(ua, window.location.href) : null;

  const read = () =>
    run('Starting…', async () => {
      setNotes([]);
      setScan(null);
      setStep(null);
      // Show the status line even when the button sits near the bottom of a phone screen.
      requestAnimationFrame(() => status.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
      let r: ReadResult;
      try {
        r = await readBill(
          db,
          companyId,
          clientId,
          photos.map((x) => x.file),
          { onStep: (s) => { setStep({ s, at: Date.now() }); setNow(Date.now()); } },
        );
      } catch (e) {
        console.error('Read bill failed', e);
        throw e;
      } finally {
        setStep(null);
      }
      setScan(r);
      const old = r.manual ? null : oldBillWarning(r.months);
      if (r.manual) setNotes([`${r.manual} Retake the photo, or enter the months below by hand.`]);
      else setNotes(old ? [old, ...r.warnings] : r.warnings);
      // Keep the photos when something needs a retake, so only that page has to be shot again.
      if (!r.retake.length) {
        photos.forEach((x) => x.url && URL.revokeObjectURL(x.url));
        setPhotos([]);
      }
    });

  const sizing = billSizing(bills, p.assumptions.ratePhpPerKwh, avgMonths);
  const avg = sizing?.avg ?? null;
  const drift = billDrift(p, sizing);
  const rate = latestRate(bills);
  const billRead = latestRead(bills);
  const du = utilityShort(p.assumptions);
  const mismatch = !!billRead?.utility && !utilityMatches(billRead.utility, p.assumptions);
  const billUtility = billRead?.utility ? utilityFromBill(billRead.utility) : null;
  useEffect(() => {
    if (rate) setRateText(String(rate.rate));
  }, [rate?.rate, rate?.month]); // eslint-disable-line react-hooks/exhaustive-deps
  const rateVal = parseNum(rateText);
  const rateMonth = rate?.month ?? p.assumptions.rateDate;
  const rateUsed = rateVal != null && Math.abs(p.assumptions.ratePhpPerKwh - rateVal) < 0.005 && p.assumptions.rateDate === rateMonth;
  const blurry = photos.some((x) => x.issues.length > 0);
  const unconfirmed = bills.filter((b) => !b.confirmed).length;
  const ro = !canEdit || !!busy;

  return (
    <section className="card" id="step-bills">
      <div className="row-between">
        <h2>
          Electric bills{isMeralco(p.assumptions) ? ' (Meralco)' : ` (${du})`}{' '}
          <RequiredPill done={bills.length > 0 || p.assumptions.usageSource === 'appliances'} />
        </h2>
        {unconfirmed > 0 && canEdit && (
          <button className="ghost small" disabled={ro} onClick={() => run('Confirming…', () => confirmAll(db, clientId))}>
            Confirm all {unconfirmed}
          </button>
        )}
      </div>
      {canEdit && (
        <div className="bill-scan">
          <input
            ref={camera}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            aria-label="Take a bill photo"
            onChange={(e) => {
              const f = [...(e.target.files ?? [])];
              e.target.value = '';
              void addFiles(f);
            }}
          />
          <input
            ref={picker}
            type="file"
            accept={`${BILL_ACCEPT},image/heic,image/heif`}
            multiple
            hidden
            aria-label="Choose bill photos or a PDF"
            onChange={(e) => {
              const f = [...(e.target.files ?? [])];
              e.target.value = '';
              retakeAt.current = null;
              void addFiles(f);
            }}
          />
          <div className="row">
            <button className="primary small" disabled={ro || photos.length >= MAX_BILL_FILES} onClick={() => openCamera(null)}>
              {photos.length ? `Take page ${photos.length + 1}` : 'Scan bill with camera'}
            </button>
            <button className="ghost small" disabled={ro || photos.length >= MAX_BILL_FILES} onClick={() => picker.current?.click()}>
              Choose photos or PDF
            </button>
          </div>
          {iab && (
            <div className="banner warn small">
              You opened this page inside {iab}. Its built-in browser can take the photo but then fail to send it. For bill reading, open the page in{' '}
              {/Android/i.test(ua) ? 'Chrome' : 'Safari'}: tap the ⋮ or ⋯ menu at the top and choose "Open in browser"
              {chromeHref ? (
                <>
                  , or <a href={chromeHref}>open it in Chrome</a>
                </>
              ) : null}
              . Sign in there with the same email.
            </div>
          )}
          <More>
            Lay the bill flat in good light and fill the screen with one page. Page 1 is enough: it has this month's kWh, the amount and the 12-month
            chart. Add page 2 if you like (up to {MAX_BILL_FILES} photos).
          </More>

          {photos.length > 0 && (
            <>
              <ul className="bill-photos">
                {photos.map((x, i) => (
                  <li key={x.id} className={x.issues.length ? 'warn' : ''}>
                    {x.url ? <img src={x.url} alt={`Bill page ${i + 1}`} /> : <div className="bill-photo-doc">PDF</div>}
                    <div className="bill-photo-info">
                      <strong>Page {i + 1}</strong>
                      <span className="muted small">{Math.round(x.file.size / 1024)} KB</span>
                      {x.issues.map((t, k) => (
                        <span key={k} className="small warn-text">
                          {t}
                        </span>
                      ))}
                      <div className="row">
                        <button className="ghost small" disabled={ro} onClick={() => openCamera(i)}>
                          Retake
                        </button>
                        <button className="ghost danger small" disabled={ro} onClick={() => removePhoto(x.id)}>
                          Remove
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="row">
                <button className="primary small" disabled={ro} onClick={read}>
                  {scan?.retake.length ? 'Read bill again' : 'Read bill'}
                </button>
                {blurry && <small className="warn-text">A photo may be hard to read. Retake it, or read it anyway.</small>}
              </div>
            </>
          )}
        </div>
      )}
      {scan && scan.retake.length > 0 && (
        <div className="banner warn bill-retake">
          <strong>Retake needed</strong>
          <ul>
            {scan.retake.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
          {canEdit && (
            <button className="small" disabled={ro} onClick={() => openCamera(photos.length >= MAX_BILL_FILES ? 0 : null)}>
              Take another photo
            </button>
          )}
        </div>
      )}
      {scan && !scan.manual && scan.saved > 0 && (
        <p className="small bill-scan-result">
          Read {scan.saved} month(s){scan.months.length > 1 ? `, ${monthShort(scan.months[0]!)} to ${monthShort(scan.months[scan.months.length - 1]!)}` : ''}.
          {scan.chartMonths > 0 && ` ${scan.chartMonths} of them come from the bill chart, which rounds to the nearest 100 kWh.`} Check the highlighted months below,
          fix any number, then Confirm.
        </p>
      )}
      {busy && (
        <p ref={status} className="muted small" role="status" aria-live="polite">
          {stepText ?? busy}
        </p>
      )}
      {err && <div className="banner fail">{err}</div>}
      {notes.length > 0 && (
        <ul className="note warn bill-notes">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}

      {bills.length > 0 ? (
        <div className="table-wrap">
          <table className="quotes bills">
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">kWh</th>
                <th className="num">Amount ₱</th>
                <th className="num">₱/kWh</th>
                <th>Source</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {bills.map((b) => (
                <tr key={b.id} className={b.confirmed ? '' : 'unconfirmed'}>
                  <td>{monthName(b.period)}</td>
                  <td className="num">
                    <Cell label={`kWh ${b.period}`} value={b.kwh} disabled={ro} onSave={(v) => run('Saving…', () => updateBill(db, b, { kwh: v }))} />
                  </td>
                  <td className="num">
                    <Cell label={`Amount ${b.period}`} value={b.amountPhp} disabled={ro} onSave={(v) => run('Saving…', () => updateBill(db, b, { amountPhp: v }))} />
                  </td>
                  <td className="num">{b.rate != null ? num(b.rate, 2) : ''}</td>
                  <td>
                    {b.parsedBy === 'manual' ? 'Typed in' : b.fromChart ? 'Bill chart (rounded)' : 'Bill photo'}
                    {!b.confirmed && <span className="tag">check</span>}
                  </td>
                  <td>
                    <div className="row">
                      {!b.confirmed && canEdit && (
                        <button className="ghost small" disabled={ro} onClick={() => run('Saving…', () => updateBill(db, b, { confirmed: true }))}>
                          Confirm
                        </button>
                      )}
                      {canEdit && (
                        <button className="ghost danger small" disabled={ro} onClick={() => run('Removing…', () => deleteBill(db, b.id))}>
                          Remove
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted small">No bills yet. Read a bill photo, or type the months in below.</p>
      )}

      {canEdit && (
        <>
          <p className="small bill-add-help">
            <strong>Type a bill by hand:</strong> pick the bill month, type the kWh used and the amount in ₱, then tap <strong>Add this bill</strong>. Do it once for
            each month you have.
          </p>
          <div className="row bill-add">
            <input type="month" aria-label="Bill month" value={m.month} onChange={(e) => setM({ ...m, month: e.target.value })} />
            <input inputMode="decimal" placeholder="kWh used" aria-label="New bill kWh" value={m.kwh} onChange={(e) => setM({ ...m, kwh: e.target.value })} />
            <input inputMode="decimal" placeholder="Amount ₱" aria-label="New bill amount" value={m.php} onChange={(e) => setM({ ...m, php: e.target.value })} />
            <button
              className={rowTyped ? 'primary small bill-add-now' : 'ghost small'}
              disabled={ro}
              onClick={() =>
                run('Saving…', async () => {
                  await addBill(db, clientId, m.month, m.kwh ? parseNum(m.kwh) : null, m.php ? parseNum(m.php) : null);
                  setM({ month: '', kwh: '', php: '' });
                })
              }
            >
              Add this bill
            </button>
          </div>
          {rowTyped && (
            <p className="small warn-text bill-add-pending" role="status">
              Not added yet. Tap <strong>Add this bill</strong> so this month is kept.
            </p>
          )}
        </>
      )}

      {avg && (
        <div className="row-between bill-summary">
          <span>
            Average of the last{' '}
            <select aria-label="Months to average" value={avgMonths} onChange={(e) => setAvgMonths(Number(e.target.value))}>
              {[12, 6, 3].map((n) => (
                <option key={n} value={n}>
                  {n} months
                </option>
              ))}
            </select>{' '}
            ({avg.months} with data, {monthShort(avg.from)} to {monthShort(avg.to)}): <strong>{num(avg.kwh, 1)} kWh</strong>
            {avg.unconfirmed > 0 && <span className="muted"> ({avg.unconfirmed} not confirmed yet)</span>}
            {avg.excluded.length > 0 && (
              <span className="muted small bill-excluded">
                {' '}
                Not counted, older than the last {avgMonths} months: {avg.excluded.map(monthShort).join(', ')}.
              </span>
            )}
            {monthsAgo(avg.to) > OLD_BILL_MONTHS && (
              <span className="small warn-text">
                {' '}
                The newest bill here is {monthShort(avg.to)}: fine for a test design; for a real quote, get the client's latest bill.
              </span>
            )}
          </span>
          <button
            id="step-use"
            className={drift.kwh ? 'primary small' : 'ghost small'}
            disabled={!canEdit || !sizing || (!drift.kwh && !drift.rate && p.assumptions.usageSource !== 'appliances')}
            onClick={() => sizing && set((s) => applyBillsToSizing(s, sizing))}
          >
            {!drift.kwh && !drift.rate && p.assumptions.usageSource !== 'appliances' ? 'Used for sizing' : 'Use for sizing'}
          </button>
        </div>
      )}
      {rate && (
        <div className="row-between bill-summary">
          <span>
            {du} rate (₱ ÷ kWh on the {monthShort(rate.month)} bill: ₱{num(rate.rate, 2)}): ₱
            <input
              className="bill-rate"
              inputMode="decimal"
              aria-label="Electric rate per kWh"
              value={rateText}
              disabled={!canEdit}
              onChange={(e) => setRateText(e.target.value)}
            />
            /kWh
          </span>
          <button
            className="ghost small"
            disabled={!canEdit || rateVal == null || rateVal <= 0 || rateUsed}
            onClick={() => rateVal != null && set((s) => ({ ...s, assumptions: { ...s.assumptions, ratePhpPerKwh: rateVal, rateDate: rateMonth } }))}
          >
            {rateUsed ? 'Used as the rate' : 'Use as the rate'}
          </button>
        </div>
      )}
      {billRead && (
        <div className="bill-summary">
          <p className="small">
            From the {monthShort(billRead.month)} bill{billRead.utility ? <>: <strong>{billRead.utility}</strong></> : null}
            {billRead.generationPhpPerKwh ? `, generation charge ₱${num(billRead.generationPhpPerKwh, 4)}/kWh` : ''}
            {billRead.fixedChargesPhp ? `, fixed charges ₱${num(billRead.fixedChargesPhp, 2)}/month` : ''}.
            {mismatch && <span className="warn"> The client's utility is set to {du}, but this bill is from {billRead.utility}.</span>}
          </p>
          <div className="row">
            {mismatch && canEdit && (
              <button
                className="primary small"
                onClick={() =>
                  set((s) => ({
                    ...s,
                    assumptions: {
                      ...s.assumptions,
                      // A listed utility takes its defaults; any other is typed in under "Other", named as on the bill.
                      ...(billUtility ? utilityAssumptions(billUtility.id) : utilityAssumptions(OTHER_UTILITY_ID, billRead.utility!)),
                      // The bill's own rate beats the utility's default.
                      ...(rate ? { ratePhpPerKwh: rate.rate, rateDate: rate.month } : {}),
                    },
                  }))
                }
              >
                Switch to {billUtility?.short ?? billRead.utility}
              </button>
            )}
            {billRead.generationPhpPerKwh != null && (
              <button
                className="ghost small"
                disabled={!canEdit || (Math.abs(p.assumptions.exportCreditPhpPerKwh - billRead.generationPhpPerKwh) < 0.005 && p.assumptions.exportCreditDate === billRead.month)}
                onClick={() => set((s) => ({ ...s, assumptions: { ...s.assumptions, exportCreditPhpPerKwh: Math.round(billRead.generationPhpPerKwh! * 100) / 100, exportCreditDate: billRead.month } }))}
              >
                Use as net-metering credit
              </button>
            )}
            {billRead.fixedChargesPhp != null && (
              <button
                className="ghost small"
                disabled={!canEdit || (Math.abs((p.assumptions.fixedChargesPhpPerMonth ?? 0) - billRead.fixedChargesPhp) < 0.005 && p.assumptions.fixedChargesDate === billRead.month)}
                onClick={() => set((s) => ({ ...s, assumptions: { ...s.assumptions, fixedChargesPhpPerMonth: billRead.fixedChargesPhp!, fixedChargesDate: billRead.month } }))}
              >
                Use as fixed charges
              </button>
            )}
          </div>
        </div>
      )}
      {(avg || rate) && (
        <p className="muted small">
          Sizing now uses {num(p.monthlyKwh, 1)} kWh a month at ₱{num(p.assumptions.ratePhpPerKwh, 2)}/kWh (rate dated {p.assumptions.rateDate}). You can change both
          here or under Assumptions.
        </p>
      )}
    </section>
  );
}
