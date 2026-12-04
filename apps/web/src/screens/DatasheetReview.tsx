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
  replaceDatasheet,
  reviewQueue,
  saveSpecs,
  seriesSummary,
  seriesToRead,
  setProductSupplier,
  teamAddProduct,
  teamRemoveProduct,
  wrongFile,
  type ReviewItem,
  type SeriesModel,
} from '../cloud/datasheets';
import { SameDatasheetError, adminSuppliers, supplierFileUrl, type DuplicateProduct } from '../cloud/suppliers';
import { SameFileNotice, SameModelNotice, useSameModel } from './DuplicateNotice';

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
function reviewText(it: Pick<ReviewItem, 'specsReview' | 'checkedAs'>): [string, string] {
  if (it.specsReview === 'unverified' && it.checkedAs === 'supplier') return ['Supplier checked: waiting for the ARMINO4 team', 'warn'];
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
  useEffect(() => {
    if (team) void adminSuppliers(db).then((rows) => setSuppliers(rows.map((x) => ({ id: x.id, name: x.name }))), () => setSuppliers([]));
  }, [db, team]);

  // A series datasheet split into one product per model (migration 54): read each from its own column.
  const [series, setSeries] = useState<{ ok: boolean; text: string } | null>(null);
  const runSeries = useCallback(
    async (s: SeriesModel[]) => {
      setOpen(null);
      const head = seriesSummary(s);
      setSeries({ ok: true, text: head });
      await load();
      if (!seriesToRead(s).length) return;
      const failed = await readSeries(db, s, (d, t) => setSeries({ ok: true, text: `${head} Reading each one from its own column: ${d} of ${t} done… (about a minute each)` }));
      await load();
      setSeries(
        failed.length
          ? { ok: false, text: `${head} ${failed.length} could not be read (${failed.map((f) => f.model).join(', ')}). Open it and read again, or type the values in.` }
          : { ok: true, text: `${head} All read. Check each one's values.` },
      );
    },
    [db, load],
  );

  const current = items?.find((x) => x.id === open) ?? null;
  return (
    <section className="card">
      <h2>{title}</h2>
      <p className="muted small">{intro}</p>
      {err && <div className="banner fail">{err}</div>}
      {series && <div className={`banner ${series.ok ? 'pass' : 'fail'} small`}>{series.text}</div>}
      {team && !current && (
        <TeamAddProduct
          db={db}
          suppliers={suppliers}
          onSeries={runSeries}
          onOpen={(id) => (items?.some((x) => x.id === id) ? setOpen(id) : setErr('That product is already checked, so it is not on this list. Nothing to add.'))}
          onAdded={async (id) => {
            await load();
            setOpen(id);
          }}
        />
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
                const [text, cls] = reviewText(it);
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
                      {wrongFile(it.problems) && <div className="small danger">Wrong file</div>}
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
      'New datasheet uploaded and read. Check the values.',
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
  const [text, cls] = reviewText(item);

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
          <p className="small">
            Compare every value with the datasheet. The safety checks (string voltage in the cold, MPPT range, current per MPPT, battery voltage) run on these
            numbers.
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
              {busy === 'check' ? 'Saving…' : team ? 'Values match the datasheet: mark checked' : 'Values match the datasheet: send to the ARMINO4 team'}
            </button>
            <button
              className="ghost"
              disabled={!!busy || !built.spec || !dirty}
              onClick={() => act('save', () => saveSpecs(db, item, reading, false), 'Saved, still marked not checked.')}
            >
              Save without checking
            </button>
            {item.datasheetPath && (
              <button className="ghost" disabled={!!busy} onClick={() => act('read', read, 'Read again. Check the new values.')}>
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
}

const TEAM_TYPES: { id: DatasheetItemType; name: string }[] = [
  { id: 'panel', name: 'Panel' },
  { id: 'inverter', name: 'Inverter' },
  { id: 'battery', name: 'Battery' },
];

/** ARMINO4 team: add a shared panel, inverter or battery straight from its datasheet (no supplier account needed). */
function TeamAddProduct({
  db,
  suppliers,
  onAdded,
  onSeries,
  onOpen,
}: {
  db: SupabaseClient;
  suppliers: SupplierOption[];
  onAdded: (id: string) => Promise<void>;
  onSeries: (series: SeriesModel[]) => Promise<void>;
  /** Opens a product on the review list (only those still to check are there). */
  onOpen?: (id: string) => void;
}) {
  const [type, setType] = useState<DatasheetItemType>('panel');
  const [supplier, setSupplier] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const same = useSameModel(db, brand, model);
  const [sameFile, setSameFile] = useState<DuplicateProduct[] | null>(null);

  const add = async (allowSameFile: boolean) => {
    if (!file) return;
    setBusy(true);
    setMsg(null);
    setSameFile(null);
    try {
      const id = await teamAddProduct(db, { type, brand, model, supplierId: supplier || null }, file, allowSameFile);
      setMsg({ ok: true, text: 'Added. Reading the datasheet… (about a minute)' });
      const { error: readErr, series } = await readDatasheetFull(db, id);
      setBrand('');
      setModel('');
      setFile(null);
      setFileKey((k) => k + 1);
      setMsg(readErr ? { ok: false, text: `Added, but the datasheet could not be read: ${readErr}` } : { ok: true, text: 'Added and read. Check the values.' });
      await onAdded(id);
      if (series) void onSeries(series);
    } catch (e) {
      if (e instanceof SameDatasheetError) setSameFile(e.products);
      else setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="spec-add">
      <summary>Add a product with its datasheet</summary>
      <p className="muted small">
        For a panel, inverter or battery that is not in the list yet. It is added for every installer and the datasheet is read automatically. Designs show the
        “specs not checked” warning until you check the values here.
      </p>
      <div className="supplier-fields">
        <label>
          Type
          <select value={type} onChange={(e) => setType(e.target.value as DatasheetItemType)}>
            {TEAM_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Brand
          <input value={brand} maxLength={60} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. JA Solar" />
        </label>
        <label>
          Model (full model code)
          <input value={model} maxLength={120} onChange={(e) => setModel(e.target.value)} placeholder="e.g. JAM66D45-630/LB" />
        </label>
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
          Datasheet (PDF or photo, up to 10 MB)
          <input
            key={fileKey}
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setSameFile(null);
            }}
          />
        </label>
      </div>
      {same && <SameModelNotice same={same} action={onOpen ? 'Open it' : undefined} onAction={onOpen ? () => onOpen(same.id) : undefined} />}
      {sameFile && <SameFileNotice products={sameFile} busy={busy} onAddAnyway={() => void add(true)} />}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'} small`}>{msg.text}</div>}
      <button className="primary" disabled={busy || !!same || brand.trim().length < 2 || model.trim().length < 2 || !file} onClick={() => void add(false)}>
        {busy ? 'Adding and reading the datasheet…' : 'Add and read the datasheet'}
      </button>
    </details>
  );
}
