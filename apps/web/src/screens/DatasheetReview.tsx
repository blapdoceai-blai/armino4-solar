/**
 * Datasheet specs review (migration 50, 2026-12-04). The datasheet on the left, the values the safety
 * checks use on the right, each with where it was read on the sheet. Used by suppliers (their own
 * products) and the ARMINO4 team (every supplier product).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readingCanBeVerified, readingFieldLabel, type DatasheetItemType, type DatasheetReading, type MpptReading, type SpecProblem } from '@armino4/solar-engine';
import {
  TEAM_FOLDER,
  checkReading,
  productName,
  readDatasheetFull,
  readSeries,
  seriesReadText,
  autoCheckBlockers,
  autoCheckItem,
  replaceDatasheet,
  reviewQueue,
  saveSpecs,
  seriesSummary,
  seriesToRead,
  setProductSupplier,
  teamRemoveProduct,
  wrongFile,
  intakeDatasheet,
  retryIntake,
  heldIntakes,
  dismissIntake,
  isPriceListHold,
  type HeldIntake,
  type IntakeResult,
  type ReviewItem,
  type SeriesModel,
} from '../cloud/datasheets';
import { SameDatasheetError, adminSuppliers, supplierFileUrl, type DuplicateProduct } from '../cloud/suppliers';
import { SameFileNotice } from './DuplicateNotice';
import { PRICE_LIST_ACCEPT } from '../cloud/priceListUpload';
import { PriceListFromFile, type TeamSupplierOption } from '../supplier/TeamPriceListUpload';

/** Excel or CSV: always a price list, never a datasheet. */
const SPREADSHEET = /\.(xlsx|xlsm|csv)$/i;

type Field = { key: string; label: string; unit?: string; kind?: 'num' | 'phase' | 'battery' | 'text' | 'list'; optional?: boolean; hint?: string };

const FIELDS: Record<ReviewItem['type'], Field[]> = {
  panel: [
    { key: 'watts', label: 'Rated power, STC', unit: 'W' },
    { key: 'vocV', label: 'Open-circuit voltage Voc', unit: 'V' },
    { key: 'vmpV', label: 'Max power voltage Vmp', unit: 'V' },
    { key: 'iscA', label: 'Short-circuit current Isc', unit: 'A' },
    { key: 'impA', label: 'Max power current Imp', unit: 'A' },
    { key: 'tempCoeffVocPct', label: 'Temp. coefficient of Voc', unit: '%/°C', optional: true, hint: 'Negative, e.g. -0.25' },
    { key: 'tempCoeffPmaxPct', label: 'Temp. coefficient of Pmax', unit: '%/°C', optional: true },
    { key: 'maxSeriesFuseA', label: 'Max series fuse', unit: 'A', optional: true },
    { key: 'lengthMm', label: 'Length', unit: 'mm' },
    { key: 'widthMm', label: 'Width', unit: 'mm' },
    { key: 'maxSystemVoltageV', label: 'Max system voltage', unit: 'V', optional: true },
    { key: 'productWarrantyYears', label: 'Product warranty', unit: 'years', optional: true },
  ],
  inverter: [
    { key: 'phase', label: 'Grid connection', kind: 'phase' },
    { key: 'acKw', label: 'Rated AC power', unit: 'kW' },
    { key: 'batteryType', label: 'Battery', kind: 'battery' },
    { key: 'batteryVoltageMinV', label: 'Battery voltage min', unit: 'V', optional: true },
    { key: 'batteryVoltageMaxV', label: 'Battery voltage max', unit: 'V', optional: true },
    { key: 'maxBatteryCurrentA', label: 'Max battery current', unit: 'A', optional: true },
    { key: 'mpptMinV', label: 'MPPT range min', unit: 'V', hint: 'Not the start-up voltage' },
    { key: 'mpptMaxV', label: 'MPPT range max', unit: 'V' },
    { key: 'maxDcV', label: 'Max DC input voltage', unit: 'V' },
    { key: 'mpptCount', label: 'Number of MPPTs', optional: true },
    { key: 'inputsPerMppt', label: 'Strings per MPPT', optional: true, hint: 'When every MPPT is the same' },
    { key: 'maxInputCurrentPerMpptA', label: 'Max input current per MPPT', unit: 'A', optional: true },
    { key: 'maxIscPerMpptA', label: 'Max short-circuit current per MPPT', unit: 'A', optional: true },
    { key: 'maxPvKw', label: 'Max PV input power', unit: 'kW', optional: true },
    { key: 'maxAcOutputA', label: 'Max AC output current', unit: 'A', optional: true },
    { key: 'maxAcInputA', label: 'Max AC input current', unit: 'A', optional: true },
    { key: 'acPassThroughA', label: 'Grid pass-through', unit: 'A', optional: true },
  ],
  battery: [
    { key: 'nominalV', label: 'Nominal voltage', unit: 'V' },
    { key: 'ah', label: 'Capacity', unit: 'Ah' },
    { key: 'kwh', label: 'Energy', unit: 'kWh' },
    { key: 'maxChargeA', label: 'Max charge current', unit: 'A', optional: true },
    { key: 'maxDischargeA', label: 'Max discharge current', unit: 'A', optional: true },
    { key: 'dodPct', label: 'Depth of discharge', unit: '%', optional: true },
    { key: 'cycleLife', label: 'Cycle life', optional: true },
    { key: 'warrantyYears', label: 'Warranty', unit: 'years', optional: true },
    { key: 'ip', label: 'IP rating', kind: 'text', optional: true, hint: 'e.g. IP65' },
    { key: 'inverterBrandsListed', label: 'Inverter brands listed', kind: 'list', optional: true, hint: 'Comma separated' },
  ],
};

const REVIEW_TEXT: Record<ReviewItem['specsReview'], [string, string]> = {
  none: ['No specs yet', 'fail'],
  unverified: ['Specs not checked', 'warn'],
  checked: ['Specs checked', 'pass'],
};

/** Status pill: a supplier's check waits for the ARMINO4 team (migration 55). */
function reviewText(it: Pick<ReviewItem, 'specsReview' | 'checkedAs'>, team = true): [string, string] {
  if (it.specsReview === 'checked' && it.checkedAs === 'auto') return ['Checked automatically', 'pass'];
  if (it.specsReview === 'unverified') return [team ? 'Needs a look' : 'Waiting for the ARMINO4 team', 'warn'];
  return REVIEW_TEXT[it.specsReview];
}

/** Field label for a "Use this" button. */
function fieldLabel(type: ReviewItem['type'], key: string): Field | undefined {
  return FIELDS[type].find((f) => f.key === key);
}

/** A number box that can be empty (null = not on the datasheet). */
function NumIn({ value, onChange, id }: { value: number | null; onChange: (v: number | null) => void; id: string }) {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  useEffect(() => setDraft(value == null ? '' : String(value)), [value]);
  return (
    <input
      id={id}
      inputMode="decimal"
      value={draft}
      onChange={(e) => {
        const t = e.target.value.replace(',', '.');
        setDraft(t);
        const n = Number(t);
        if (t.trim() === '') onChange(null);
        else if (Number.isFinite(n) && !/[-.]$/.test(t)) onChange(n);
      }}
      onBlur={() => setDraft(value == null ? '' : String(value))}
    />
  );
}

/**
 * The supplier sees its own products (supplierId); the ARMINO4 team (team) sees every unchecked one and can
 * add a product with its datasheet and upload a datasheet for any product.
 */
export function DatasheetReviewList({
  db,
  supplierId,
  team,
  title,
  intro,
  openId,
}: {
  db: SupabaseClient;
  supplierId?: string;
  team?: boolean;
  title: string;
  intro: string;
  openId?: string | null;
}) {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [open, setOpen] = useState<string | null>(openId ?? null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setItems(await reviewQueue(db));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [db]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setOpen(openId ?? null), [openId]);
  // The team picks which supplier a product comes from.
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [suppliersKey, setSuppliersKey] = useState(0);
  const suppliersChanged = useCallback(() => setSuppliersKey((k) => k + 1), []);
  useEffect(() => {
    if (team) void adminSuppliers(db).then((rows) => setSuppliers(rows.map((x) => ({ id: x.id, name: x.name, registered: !!x.registeredAt }))), () => setSuppliers([]));
  }, [db, team, suppliersKey]);

  // A series datasheet split into one product per model (migration 54): read each from its own column.
  const [series, setSeries] = useState<{ ok: boolean; text: string } | null>(null);
  const runSeries = useCallback(
    async (s: SeriesModel[]) => {
      setOpen(null);
      const head = seriesSummary(s);
      setSeries({ ok: true, text: head });
      await load();
      if (!seriesToRead(s).length) return;
      const r = await readSeries(db, s, (d, t) => setSeries({ ok: true, text: `${head} Reading each one from its own column: ${d} of ${t} done… (about a minute each)` }));
      await load();
      setSeries({ ok: r.failed.length === 0, text: `${head} ${seriesReadText(r)}` });
    },
    [db, load],
  );

  const [heldKey, setHeldKey] = useState(0);
  // The team runs the automatic check on products read before it existed (no new read, no cost).
  const [autoBusy, setAutoBusy] = useState(false);
  const runAutoCheck = async () => {
    if (!items) return;
    setAutoBusy(true);
    setErr(null);
    let ok = 0;
    const todo = items.filter((x) => x.specsReview === 'unverified');
    try {
      for (const it of todo) if (await autoCheckItem(db, it)) ok++;
      setSeries({ ok: true, text: `${ok} of ${todo.length} passed every rule and are checked automatically. The rest need a look: open each to see why.` });
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setAutoBusy(false);
    }
  };
  const current = items?.find((x) => x.id === open) ?? null;
  return (
    <section className="card">
      <h2>{title}</h2>
      <p className="muted small">{intro}</p>
      {err && <div className="banner fail">{err}</div>}
      {series && <div className={`banner ${series.ok ? 'pass' : 'fail'} small`}>{series.text}</div>}
      {team && !current && (
        <TeamAddProduct db={db} suppliers={suppliers} onSeries={runSeries} onHeld={() => setHeldKey((k) => k + 1)} onSuppliersChanged={suppliersChanged} />
      )}
      {(team || supplierId) && !current && <HeldDatasheets db={db} refreshKey={heldKey} onSeries={runSeries} teamSuppliers={team ? suppliers : undefined} onSuppliersChanged={suppliersChanged} />}
      {team && !current && items && items.some((x) => x.specsReview === 'unverified') && (
        <div className="row small">
          <button className="ghost small" disabled={autoBusy} onClick={() => void runAutoCheck()}>
            {autoBusy ? 'Checking…' : 'Check the values automatically'}
          </button>
          <span className="muted">Products read before the automatic check: those whose values pass every rule become ready; the rest stay here for you.</span>
        </div>
      )}
      {!items && !err && <p className="muted">Loading…</p>}
      {items && items.length === 0 && <p className="muted small">Nothing to check.</p>}
      {items && !current && (
        <div className="table-wrap">
          <table className="bom">
            <thead>
              <tr>
                <th>Product</th>
                {!supplierId && <th>Supplier</th>}
                <th>Specs</th>
                <th>Listing</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const [text, cls] = reviewText(it, !!team);
                const why = it.specsReview !== 'checked' && it.lastReadStatus !== 'failed' ? autoCheckBlockers(it)[0] : undefined;
                return (
                  <tr key={it.id}>
                    <td>
                      <strong>
                        {productName(it.brand, it.model)}
                      </strong>
                      <div className="muted small">{it.type}</div>
                    </td>
                    {!supplierId && <td className="small">{it.supplierName ?? <span className="muted">Not set</span>}</td>}
                    <td>
                      <span className={`pill ${cls}`}>{text}</span>
                      {it.lastReadStatus === 'failed' && <div className="small danger">Last read failed</div>}
                      {wrongFile(it.problems) ? <div className="small danger">Wrong file</div> : why && <div className="small muted">{why.message}</div>}
                    </td>
                    <td className="small">{it.status === 'pending' ? 'Waiting for the ARMINO4 team' : 'Approved'}</td>
                    <td>
                      <button className="small" onClick={() => setOpen(it.id)}>
                        {it.specsReview === 'checked' ? 'View' : 'Check specs'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {current && (
        <SpecReview
          key={current.id + (current.lastReadAt ?? '') + current.specsReview}
          db={db}
          item={current}
          uploadFolder={supplierId ?? (team ? TEAM_FOLDER : undefined)}
          team={!!team}
          suppliers={team ? suppliers : undefined}
          onBack={() => setOpen(null)}
          reload={load}
          onSeries={runSeries}
        />
      )}
    </section>
  );
}

function SpecReview({
  db,
  item,
  uploadFolder,
  suppliers,
  onBack,
  reload,
  onSeries,
  team,
}: {
  db: SupabaseClient;
  item: ReviewItem;
  /** Where a new datasheet goes: the supplier's folder or the team's; none = no upload. */
  uploadFolder?: string;
  /** Team only: suppliers to pick from for "Supplier". */
  suppliers?: SupplierOption[];
  onBack: () => void;
  reload: () => Promise<void>;
  /** The product was a series name and is now one product per model. */
  onSeries: (series: SeriesModel[]) => Promise<void>;
  /** The ARMINO4 team: its check is final. A supplier's check waits for the team. */
  team: boolean;
}) {
  const [reading, setReading] = useState<DatasheetReading>(item.reading);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const r = reading as unknown as Record<string, unknown>;
  const set = (k: string, v: unknown) => setReading((x) => ({ ...(x as object), [k]: v }) as unknown as DatasheetReading);

  useEffect(() => {
    let live = true;
    if (item.datasheetPath) supplierFileUrl(db, item.datasheetPath).then((u) => live && setUrl(u), () => live && setUrl(null));
    return () => {
      live = false;
    };
  }, [db, item.datasheetPath]);

  const built = useMemo(() => checkReading(item, reading), [item, reading]);
  // Notes from the automatic read (which column, the sheet's own caveats) stay; value problems are recomputed live.
  const wrong = wrongFile(item.problems);
  const readNotes = item.problems.filter((p) => (p.field === 'model' || p.field === 'notes') && p !== wrong);
  const dirty = JSON.stringify(reading) !== JSON.stringify(item.reading);
  // A wrong file: say that once, not "not found" under every box (until someone types values in).
  const fieldProblems = wrong && !dirty ? [] : built.problems;
  const problems: SpecProblem[] = [...readNotes, ...fieldProblems];
  const byField = (k: string) => problems.filter((p) => p.field === k || (k === 'batteryVoltageMinV' && p.field === 'batteryVoltageMaxV'));
  const canCheck = readingCanBeVerified(built) && !readNotes.some((p) => p.level !== 'check') && !(wrong && !dirty);
  const [confirmRemove, setConfirmRemove] = useState(false);

  // The same file is already uploaded for another product: say so and let them upload it anyway.
  const [sameFile, setSameFile] = useState<{ file: File; products: DuplicateProduct[] } | null>(null);
  const upload = (f: File, allowSameFile: boolean) => {
    if (!uploadFolder) return;
    setSameFile(null);
    void act(
      'upload',
      async () => {
        try {
          await replaceDatasheet(db, uploadFolder, item, f, allowSameFile);
        } catch (e) {
          if (e instanceof SameDatasheetError) {
            setSameFile({ file: f, products: e.products });
            return 'Not uploaded yet: see the note about the same datasheet.';
          }
          throw e;
        }
        return read();
      },
      'New datasheet uploaded and read.',
    );
  };

  /** Reads the datasheet; a series sheet hands over to the list, which reads each model. */
  const read = async () => {
    const r = await readDatasheetFull(db, item.id);
    if (r.series) void onSeries(r.series);
    return r.error;
  };

  const act = async (label: string, fn: () => Promise<string | null | void>, ok: string) => {
    setBusy(label);
    setMsg(null);
    try {
      const e = await fn();
      if (typeof e === 'string') setMsg({ ok: false, text: e });
      else {
        setMsg({ ok: true, text: ok });
        await reload();
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const fields = FIELDS[item.type];
  const mppts = (r.mppts as MpptReading[] | null) ?? null;
  const [text, cls] = reviewText(item, team);
  const blockers = useMemo(() => (item.specsReview === 'checked' ? [] : autoCheckBlockers(item)), [item]);

  return (
    <div className="spec-review">
      <div className="row-between">
        <button className="link" onClick={onBack}>
          ← All products
        </button>
        <span className={`pill ${cls}`}>{text}</span>
      </div>
      <h3>
        {productName(item.brand, item.model)}
      </h3>
      {suppliers ? (
        <label className="small spec-supplier">
          Supplier{' '}
          <select
            value={item.sourceSupplier ?? ''}
            disabled={!!busy}
            onChange={(e) => void act('supplier', () => setProductSupplier(db, item.id, e.target.value || null), 'Supplier saved.')}
          >
            <option value="">{item.sourceSupplier ? 'Not set' : item.supplierName ? `Not set (priced by ${item.supplierName})` : 'Not set'}</option>
            {suppliers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        item.supplierName && <p className="small">Supplier: {item.supplierName}</p>
      )}
      {item.specsSource && <p className="muted small">{item.specsSource}</p>}
      {item.lastReadStatus === 'failed' && item.lastReadError && <div className="banner warn small">Last automatic read: {item.lastReadError}</div>}
      <div className="spec-review-grid">
        <div className="spec-review-doc">
          {url ? (
            <>
              <iframe title="Datasheet" src={url} />
              <a className="small" href={url} target="_blank" rel="noopener noreferrer">
                Open the datasheet in a new tab
              </a>
            </>
          ) : (
            <p className="muted small">{item.datasheetPath ? 'Opening the datasheet…' : 'No datasheet uploaded.'}</p>
          )}
        </div>
        <div className="spec-review-form">
          {item.specsReview === 'checked' && item.checkedAs === 'auto' && (
            <div className="banner pass small">
              Checked automatically: every value passed the safety rules (Vmp below Voc, Imp below Isc, MPPT range inside the max DC voltage, battery voltage class,
              nothing missing, this model's own column). Ready for designs, nothing to do.
            </div>
          )}
          {item.specsReview !== 'checked' && blockers.length > 0 && !wrong && (
            <div className="banner warn small">
              {team ? 'Why this needs you:' : 'Waiting for the ARMINO4 team, because:'}
              <ul>
                {blockers.slice(0, 5).map((b, i) => (
                  <li key={i}>{b.message}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="small">
            {team
              ? 'Compare these values with the datasheet. The safety checks (string voltage in the cold, MPPT range, current per MPPT, battery voltage) run on these numbers.'
              : 'The values we read from your datasheet. Nothing to mark: we check them automatically, and our team looks at anything that does not add up. If a value is wrong, correct it and save.'}
          </p>
          {wrong && (
            <div className="banner fail">
              <strong>Wrong datasheet.</strong> {wrong.message}
              {team && (
                <div className="note-action">
                  {confirmRemove ? (
                    <>
                      <button className="danger small" disabled={!!busy} onClick={() => void act('remove', () => teamRemoveProduct(db, item.id).then(onBack), 'Removed.')}>
                        Yes, remove {productName(item.brand, item.model)}
                      </button>{' '}
                      <button className="ghost small" onClick={() => setConfirmRemove(false)}>
                        Keep it
                      </button>
                    </>
                  ) : (
                    <button className="ghost small" onClick={() => setConfirmRemove(true)}>
                      Remove this product
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {readNotes.map((p, i) => {
            const s = p.suggest;
            const f = s ? fieldLabel(item.type, s.field) : undefined;
            const unit = f?.unit ? ` ${f.unit}` : '';
            return (
              <div key={i} className={`note small ${p.level === 'check' ? 'warn' : 'fail'}`}>
                {p.message}
                {s && f && (
                  <div className="note-action">
                    {r[s.field] === s.value ? (
                      <span className="muted">
                        Using {s.value}
                        {unit} for {f.label.toLowerCase()}.
                      </span>
                    ) : (
                      <button className="ghost small" disabled={!!busy} onClick={() => set(s.field, s.value)}>
                        Use this: {f.label} {s.value}
                        {unit}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {fields.map((f) => {
            const id = `spec-${f.key}`;
            const ev = item.evidence[f.key];
            const ps = byField(f.key);
            const v = r[f.key];
            return (
              <div key={f.key} className="spec-field">
                <label htmlFor={id}>
                  {f.label}
                  {f.unit ? ` (${f.unit})` : ''}
                  {f.optional ? <span className="muted"> · if printed</span> : null}
                </label>
                {f.kind === 'phase' ? (
                  <select id={id} value={(v as string) ?? ''} onChange={(e) => set(f.key, e.target.value || null)}>
                    <option value="">Not read</option>
                    <option value="single">Single-phase</option>
                    <option value="three">Three-phase</option>
                  </select>
                ) : f.kind === 'battery' ? (
                  <select id={id} value={(v as string) ?? ''} onChange={(e) => set(f.key, e.target.value || null)}>
                    <option value="">Not read</option>
                    <option value="LV">48 V low-voltage (LV)</option>
                    <option value="HV">High-voltage (HV)</option>
                    <option value="none">No battery (grid-tie)</option>
                  </select>
                ) : f.kind === 'text' ? (
                  <input id={id} value={(v as string) ?? ''} maxLength={20} onChange={(e) => set(f.key, e.target.value.trim() || null)} />
                ) : f.kind === 'list' ? (
                  <input
                    id={id}
                    defaultValue={((v as string[] | null) ?? []).join(', ')}
                    onBlur={(e) => {
                      const list = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
                      set(f.key, list.length ? list : null);
                    }}
                  />
                ) : (
                  <NumIn id={id} value={(v as number | null) ?? null} onChange={(x) => set(f.key, x)} />
                )}
                {f.hint && <small className="muted">{f.hint}</small>}
                {ev && (
                  <small className="muted spec-evidence">
                    Read {ev.page ? `on page ${ev.page}` : 'here'}: “{ev.printed}”
                  </small>
                )}
                {ps.map((p, i) => (
                  <small key={i} className={p.level === 'check' ? 'warn-text' : 'danger'}>
                    {p.message}
                  </small>
                ))}
              </div>
            );
          })}
          {item.type === 'inverter' && (
            <div className="spec-field">
              <label>MPPTs that differ (e.g. 36 / 18 / 18 A)</label>
              {mppts?.map((m, i) => (
                <div key={i} className="row small">
                  <span>MPPT {i + 1}</span>
                  <label>
                    Strings <NumIn id={`m${i}-in`} value={m.inputs} onChange={(x) => set('mppts', mppts.map((y, j) => (j === i ? { ...y, inputs: x } : y)))} />
                  </label>
                  <label>
                    Max A <NumIn id={`m${i}-a`} value={m.maxInputCurrentA} onChange={(x) => set('mppts', mppts.map((y, j) => (j === i ? { ...y, maxInputCurrentA: x } : y)))} />
                  </label>
                  <label>
                    Isc A <NumIn id={`m${i}-isc`} value={m.maxIscA} onChange={(x) => set('mppts', mppts.map((y, j) => (j === i ? { ...y, maxIscA: x } : y)))} />
                  </label>
                  <button className="ghost small" onClick={() => set('mppts', mppts.length > 1 ? mppts.filter((_, j) => j !== i) : null)}>
                    Remove
                  </button>
                </div>
              ))}
              <button className="ghost small" onClick={() => set('mppts', [...(mppts ?? []), { inputs: null, maxInputCurrentA: null, maxIscA: null }])}>
                Add an MPPT row
              </button>
              <small className="muted">Leave empty when every MPPT is the same; then fill the per-MPPT boxes above.</small>
            </div>
          )}
          {fieldProblems.some((p) => p.level === 'missing') && <div className="banner fail small">Fill in the values marked in red. Designs can't use this product until then.</div>}
          {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'} small`}>{msg.text}</div>}
          <div className="row">
            {team && (
            <button
              className="primary"
              disabled={!!busy || !canCheck}
              title={canCheck ? '' : 'Fix the values marked in red first'}
              onClick={() =>
                act(
                  'check',
                  () => saveSpecs(db, item, reading, true),
                  team
                    ? 'Specs checked. Designs use them without the warning.'
                    : 'Sent to the ARMINO4 team. Designs keep the "specs not checked" warning until the team confirms.',
                )
              }
            >
              {busy === 'check' ? 'Saving…' : 'Values match the datasheet: mark checked'}
            </button>
            )}
            <button
              className="ghost"
              disabled={!!busy || !built.spec || !dirty}
              onClick={() =>
                act('save', () => saveSpecs(db, item, reading, false), team ? 'Saved, still marked not checked.' : 'Saved. Our team checks your corrections.')
              }
            >
              {team ? 'Save without checking' : 'Save my corrections'}
            </button>
            {item.datasheetPath && (
              <button className="ghost" disabled={!!busy} onClick={() => act('read', read, 'Read again.')}>
                {busy === 'read' ? 'Reading the datasheet… (about a minute)' : 'Read the datasheet again'}
              </button>
            )}
          </div>
          {sameFile && <SameFileNotice products={sameFile.products} busy={!!busy} label="Upload anyway" onAddAnyway={() => upload(sameFile.file, true)} />}
          {uploadFolder && (
            <label className="small">
              {item.datasheetPath
                ? 'Wrong file? Upload the right datasheet (PDF or photo, up to 10 MB). It is read automatically.'
                : 'No datasheet yet. Upload it (PDF or photo, up to 10 MB) and it is read automatically.'}
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                disabled={!!busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) upload(f, false);
                }}
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
}

interface SupplierOption {
  id: string;
  name: string;
  /** Has its own account (keeps its own price list). */
  registered?: boolean;
}

const teamOptions = (xs: SupplierOption[]): TeamSupplierOption[] => xs.map((x) => ({ id: x.id, name: x.name, registered: !!x.registered }));

/** What happened to a datasheet sent on its own, in one line. */
export function intakeText(r: IntakeResult): string {
  if (r.status === 'added') return seriesSummary(r.products);
  if (r.priceList)
    return `This is a price list${r.supplierName ? ` from ${r.supplierName}` : ''}, not a datasheet, so no product was added. Upload it under “Upload your price list” on the Price list tab: every priced line is read there and matched to the products in the list.`;
  if (r.status === 'held') return `Held for a person to look at, nothing added: ${r.reason ?? 'the reader was not sure what this sheet is.'}`;
  return `The datasheet could not be read, nothing added: ${r.reason ?? 'unknown error'}`;
}

/**
 * ARMINO4 team: add shared panels, inverters or batteries from the datasheet alone (migration 58). Only the
 * supplier and the file are asked; the reader works out the kind of product, the brand and every model.
 */
function TeamAddProduct({
  db,
  suppliers,
  onSeries,
  onHeld,
  onSuppliersChanged,
}: {
  db: SupabaseClient;
  suppliers: SupplierOption[];
  onSeries: (series: SeriesModel[]) => Promise<void>;
  onHeld: () => void;
  onSuppliersChanged: () => void;
}) {
  const [supplier, setSupplier] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sameFile, setSameFile] = useState<DuplicateProduct[] | null>(null);
  // A price list put in here: read its prices instead (9 Dec 2026).
  const [priceList, setPriceList] = useState<{ file: File; supplierName: string } | null>(null);

  const add = async (allowSameFile: boolean) => {
    if (!file) return;
    if (SPREADSHEET.test(file.name)) {
      // Excel or CSV is never a datasheet: straight to the price list read.
      setPriceList({ file, supplierName: suppliers.find((x) => x.id === supplier)?.name ?? '' });
      setFile(null);
      setFileKey((k) => k + 1);
      return;
    }
    setBusy(true);
    setMsg(null);
    setSameFile(null);
    try {
      setMsg({ ok: true, text: 'Uploaded. Finding out what the datasheet is for… (under a minute)' });
      const r = await intakeDatasheet(db, TEAM_FOLDER, file, { supplierId: supplier || null }, allowSameFile);
      setFile(null);
      setFileKey((k) => k + 1);
      if (r.priceList) {
        setMsg(null);
        setPriceList({ file, supplierName: r.supplierName || (suppliers.find((x) => x.id === supplier)?.name ?? '') });
        onHeld();
        return;
      }
      setMsg({ ok: r.status === 'added', text: intakeText(r) });
      if (r.status === 'added') void onSeries(r.products);
      else onHeld();
    } catch (e) {
      if (e instanceof SameDatasheetError) {
        setMsg(null);
        setSameFile(e.products);
      } else setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="spec-add">
      <summary>Add products from a datasheet</summary>
      <p className="muted small">
        Pick who sells it and upload the datasheet. The reader works out if it is a panel, inverter or battery, the brand and every model on the sheet, adds
        one product per model for every installer and reads its values. Models already in the list are not added again. If the reader is not sure, the file
        is held below for you instead of guessing. Designs show the “specs not checked” warning until you check the values here.
      </p>
      <div className="supplier-fields">
        <label>
          Supplier (who sells it)
          <select value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">Not set</option>
            {suppliers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Datasheet (PDF or photo, up to 10 MB). A supplier's price list works too.
          <input
            key={fileKey}
            type="file"
            accept={`application/pdf,image/png,image/jpeg,${PRICE_LIST_ACCEPT}`}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setSameFile(null);
              setMsg(null);
              setPriceList(null);
            }}
          />
        </label>
      </div>
      {sameFile && <SameFileNotice products={sameFile} busy={busy} label="Read it anyway" onAddAnyway={() => void add(true)} />}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'} small`}>{msg.text}</div>}
      {priceList ? (
        <PriceListFromFile
          db={db}
          suppliers={teamOptions(suppliers)}
          supplierName={priceList.supplierName}
          file={priceList.file}
          onClose={() => setPriceList(null)}
          onSuppliersChanged={onSuppliersChanged}
        />
      ) : (
        <button className="primary" disabled={busy || !file} onClick={() => void add(false)}>
          {busy ? 'Reading the file…' : 'Upload and read'}
        </button>
      )}
    </details>
  );
}

const SHEET_NAMES: Record<string, string> = { panel: 'panel', inverter: 'inverter', battery: 'battery', other: 'not a panel, inverter or battery' };

/** Datasheets the reader could not place (held or failed): open the file, read it again, or remove it from the list. */
export function HeldDatasheets({
  db,
  refreshKey,
  onSeries,
  teamSuppliers,
  onSuppliersChanged,
}: {
  db: SupabaseClient;
  refreshKey?: number;
  onSeries: (series: SeriesModel[]) => Promise<void>;
  /** ARMINO4 team: suppliers to read a held price list for. Suppliers upload their own on the Price list tab. */
  teamSuppliers?: SupplierOption[];
  onSuppliersChanged?: () => void;
}) {
  const [rows, setRows] = useState<HeldIntake[]>([]);
  const [pricesFor, setPricesFor] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    setRows(await heldIntakes(db).catch(() => []));
  }, [db]);
  useEffect(() => {
    void load();
  }, [load, refreshKey]);
  if (!rows.length) return msg ? <div className={`banner ${msg.ok ? 'pass' : 'fail'} small`}>{msg.text}</div> : null;

  const open = async (h: HeldIntake) => {
    try {
      window.open(await supplierFileUrl(db, h.datasheetPath), '_blank', 'noopener');
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  const retry = async (h: HeldIntake) => {
    setBusy(h.id);
    setMsg(null);
    try {
      const r = await retryIntake(db, h.datasheetPath, h.supplierId);
      setMsg({ ok: r.status === 'added', text: intakeText(r) });
      // The new try is its own entry: clear the old one.
      await dismissIntake(db, h.id).catch(() => undefined);
      await load();
      if (r.status === 'added') void onSeries(r.products);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const remove = async (h: HeldIntake) => {
    setBusy(h.id);
    try {
      await dismissIntake(db, h.id);
      await load();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="held-sheets">
      <h3>Datasheets on hold ({rows.length})</h3>
      <p className="small">
        The reader could not tell what these are for, so nothing was added. Open the file to see why. If it is the wrong file, remove it and upload the right one.
        {teamSuppliers ? ' A price list can be read for its prices with “Read its prices”.' : ' A price list goes on your Price list tab instead.'}
      </p>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'} small`}>{msg.text}</div>}
      <div className="table-wrap">
        <table className="bom">
          <thead>
            <tr>
              <th>File</th>
              <th>Why it is held</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.id}>
                <td className="small">
                  <button className="link" onClick={() => void open(h)}>
                    {h.datasheetPath.replace(/^[^/]*\/\d+-/, '')}
                  </button>
                  {h.supplierName && <div className="muted">{h.supplierName}</div>}
                  {isPriceListHold(h) ? (
                    <div>Looks like: a price list{h.brand ? ` from ${h.brand}` : ''}</div>
                  ) : h.sheetProduct && (
                    <div>
                      Looks like: {SHEET_NAMES[h.sheetProduct] ?? h.sheetProduct}
                      {h.brand ? `, ${h.brand}` : ''}
                      {h.models.length ? ` (${h.models.slice(0, 6).join(', ')}${h.models.length > 6 ? '…' : ''})` : ''}
                    </div>
                  )}
                </td>
                <td className="small held-reason">
                  {h.reason}
                  {pricesFor === h.id && teamSuppliers && (
                    <PriceListFromFile
                      db={db}
                      suppliers={teamOptions(teamSuppliers)}
                      supplierName={h.brand || h.supplierName || ''}
                      path={h.datasheetPath}
                      onClose={() => setPricesFor(null)}
                      onSuppliersChanged={onSuppliersChanged}
                    />
                  )}
                </td>
                <td className="row">
                  {teamSuppliers && isPriceListHold(h) ? (
                    <button className="small" disabled={!!busy} onClick={() => setPricesFor(pricesFor === h.id ? null : h.id)}>
                      {pricesFor === h.id ? 'Hide' : 'Read its prices'}
                    </button>
                  ) : (
                    <button className="small" disabled={!!busy} onClick={() => void retry(h)}>
                      {busy === h.id ? 'Reading…' : 'Read again'}
                    </button>
                  )}
                  <button className="link danger" disabled={!!busy} onClick={() => void remove(h)}>
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
