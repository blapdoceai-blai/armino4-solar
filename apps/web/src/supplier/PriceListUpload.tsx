/**
 * "Upload your price list" on the supplier's Price list tab (migration 60): one read of the supplier's usual
 * list (PDF, photo or Excel), each line matched to a listed product, old and new price side by side, then Save.
 * With `team`, the ARMINO4 team uploads a typed-in supplier's list from the installer Suppliers tab (migration 61):
 * same read and review, saved as that supplier's shared prices.
 */
import { useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CATALOG_TYPES,
  manilaToday,
  priceProblem,
  saveMyPrice,
  submitProduct,
  teamSaveSupplierPrice,
  withVat,
  type CatalogEntry,
  type CatalogType,
  type MyPrice,
  type MySupplier,
} from '../cloud/suppliers';
import { PRICE_LIST_ACCEPT, priceListFolder, readPriceListFile, readQuickPriceList, type PriceListLine, type PriceListResult } from '../cloud/priceListUpload';
import { parseQuickRows, QUICK_COLUMNS, QUICK_LISTS, quickType, type QuickRow } from '../cloud/quickPriceList';
import { addProductFromForm, blockingProblems } from '../cloud/supplierForm';
import { More } from '../More';
import { Select } from '../Select';

const peso = (n: number) => '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MAJOR: CatalogType[] = ['panel', 'inverter', 'battery'];

interface Row {
  line: PriceListLine;
  itemId: string;
  price: string;
  vat: '' | 'yes' | 'no';
  save: boolean;
}

export function PriceListUpload({
  db,
  supplier,
  team = false,
  catalog,
  prices,
  reload,
  onAddDatasheet,
}: {
  db: SupabaseClient;
  supplier: Pick<MySupplier, 'id' | 'name'>;
  /** The ARMINO4 team uploads a typed-in supplier's list (no supplier account). */
  team?: boolean;
  catalog: CatalogEntry[];
  /** This supplier's public prices by product. */
  prices: Map<string, MyPrice>;
  reload: () => Promise<void>;
  /** Opens "Add a product" for a panel, inverter or battery that isn't listed. */
  onAddDatasheet?: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [result, setResult] = useState<PriceListResult | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [priceDate, setPriceDate] = useState(manilaToday());
  const [validUntil, setValidUntil] = useState('');
  const [fileKey, setFileKey] = useState(0);

  const byType = useMemo(() => {
    const m = new Map<CatalogType, CatalogEntry[]>();
    for (const c of catalog) if (c.status !== 'rejected') m.set(c.type, [...(m.get(c.type) ?? []), c]);
    for (const list of m.values()) list.sort((a, b) => `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`));
    return m;
  }, [catalog]);
  const name = (id: string) => {
    const c = catalog.find((x) => x.id === id);
    return c ? `${c.brand} ${c.model}`.trim() : '';
  };

  const upload = async (f: File) => {
    setBusy('read');
    setMsg({ ok: true, text: `Reading ${team ? 'the' : 'your'} price list… (about a minute, longer for many pages)` });
    setResult(null);
    try {
      show(await readPriceListFile(db, priceListFolder(supplier.id, team), f));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
      setFileKey((k) => k + 1);
    }
  };

  /** Prices typed into the table on this page: same exact match and review as the Excel template. */
  const checkTyped = async (typed: QuickRow[]) => {
    setBusy('read');
    setMsg(null);
    setResult(null);
    try {
      const read = parseQuickRows(typed);
      if (!read.lines.length) throw new Error(read.notes[0] ?? 'Type at least one line: type, brand, full model code and price.');
      show(await readQuickPriceList(db, { supplierName: supplier.name, priceDate, validUntil: validUntil || null, lines: read.lines, notes: read.notes }));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const show = (r: PriceListResult) => {
      setResult(r);
      if (r.priceDate) setPriceDate(r.priceDate);
      if (r.form?.validUntil) setValidUntil(r.form.validUntil);
      if (r.quick?.validUntil) setValidUntil(r.quick.validUntil);
      setRows(
        r.lines.map((line) => {
          const old = line.match ? prices.get(line.match.id) : undefined;
          const changed = !old || old.enteredPrice !== line.price || (line.vatIncluded != null && old.vatIncluded !== line.vatIncluded);
          return {
            line,
            itemId: line.match?.id ?? '',
            price: String(line.price),
            vat: line.vatIncluded == null ? '' : line.vatIncluded ? 'yes' : 'no',
            save: !!line.match && changed && line.price > 0,
          };
        }),
      );
      const matched = r.lines.filter((l) => l.match).length;
      setMsg({
        ok: true,
        text: `${r.form ? `ARMINO4 supplier form${r.supplierName ? ` from ${r.supplierName}` : ''}: read cell by cell. ` : ''}${r.quick ? 'Matched by brand + model code. ' : ''}${r.lines.length} priced lines: ${matched} matched to products in the list, ${r.lines.length - matched} not in the list yet. Check them below and save.`,
      });
  };

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const needVat = rows.some((r) => r.save && r.vat === '');
  const toSave = rows.filter((r) => r.save && r.itemId);

  const addProduct = async (i: number) => {
    const r = rows[i]!;
    setBusy(`add${i}`);
    try {
      const brand = r.line.brand.length >= 2 ? r.line.brand : 'Unbranded';
      const model = (r.line.model.length >= 2 ? r.line.model : r.line.text).slice(0, 120);
      const id = await submitProduct(db, supplier.id, { type: r.line.category, brand, model, note: `From my price list: ${r.line.text}`.slice(0, 300) }, null, true);
      await reload();
      set(i, { itemId: id, save: true });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  /** A product from the supplier form that isn't listed yet: added with the form's values and its datasheet. */
  const addFromForm = async (i: number, file: File) => {
    const r = rows[i]!;
    if (!r.line.form) return;
    setBusy(`add${i}`);
    setMsg(null);
    try {
      const id = await addProductFromForm(db, supplier.id, team, r.line.form, file);
      await reload();
      set(i, { itemId: id, save: true });
      setMsg({ ok: true, text: `${r.line.brand} ${r.line.model} added with the form's values. The ARMINO4 team checks them against the datasheet before designs rely on them.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const saveAll = async () => {
    setBusy('save');
    setMsg(null);
    const failed: string[] = [];
    let saved = 0;
    for (const r of toSave) {
      const old = prices.get(r.itemId);
      const input = {
        itemId: r.itemId,
        forCompanyId: null,
        price: Number(r.price.replace(/,/g, '')),
        vatIncluded: r.vat === 'yes',
        minQty: r.line.minQty,
        stock: r.line.stock ?? r.line.form?.stock ?? old?.stock ?? 'in_stock',
        priceDate,
        validUntil: validUntil || null,
        description: r.line.form?.priceNote || r.line.note || (old?.description ?? (r.line.unit ? `per ${r.line.unit}` : '')),
      } as const;
      const bad = priceProblem(input);
      if (bad) {
        failed.push(`${name(r.itemId)}: ${bad}`);
        continue;
      }
      try {
        await (team ? teamSaveSupplierPrice(db, supplier.id, input) : saveMyPrice(db, input));
        saved++;
      } catch (e) {
        failed.push(`${name(r.itemId)}: ${(e as Error).message}`);
      }
    }
    await reload();
    setBusy(null);
    if (!failed.length) {
      setResult(null);
      setRows([]);
    } else setRows((rs) => rs.map((r) => ({ ...r, save: r.save && failed.some((f) => f.startsWith(name(r.itemId))) })));
    setMsg({ ok: !failed.length, text: `${saved} prices saved.${failed.length ? ` Not saved: ${failed.join('; ')}` : ' Installers see them in their next quotes.'}` });
  };

  return (
    <div className="price-upload">
      <h3>{team ? `Upload ${supplier.name}'s price list` : 'Upload your price list'}</h3>
      <More>
        {team
          ? "Their newest price list as a PDF, a photo or an Excel file. We read every priced line, match it to the products in the list, and show the old and new prices. Nothing changes until you press Save. Every installer's next quotes use the saved prices."
          : 'Your usual price list as a PDF, a photo or an Excel file. We read every priced line, match it to the products in the list, and show your old and new prices. Nothing changes until you press Save.'}
      </More>
      <p>
        <a href="/ARMINO4_Quick_Price_List.xlsx" download>
          <strong>⬇ Download the Excel price list template</strong>
        </a>
      </p>
      <p className="small">
        Easiest and exact: copy the prices into this template (type, brand, full model code, size, price, VAT, stock) and upload it. Each line is
        matched by brand + model code, with no guessing.
      </p>
      <More label="New panel, inverter or battery models?">
        <a href="/ARMINO4_Supplier_Price_Form.xlsx" download>
          Download the ARMINO4 supplier price form (Excel)
        </a>{' '}
        instead: it has a column for every datasheet value the safety checks need, so new models can be added straight from it.
      </More>
      <TypedPrices disabled={!!busy} onCheck={checkTyped} catalog={catalog} />
      <p className="small muted">Or upload a file:</p>
      <label className="small">
        Price list (PDF, photo or Excel, up to 10 MB)
        <input key={fileKey} type="file" accept={PRICE_LIST_ACCEPT} disabled={!!busy} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      </label>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'} small`}>{msg.text}</div>}
      {result && rows.length > 0 && (
        <>
          {result.notes.length > 0 && (
            <div className="banner warn small">
              Notes from reading {team ? 'the' : 'your'} list:
              <ul>
                {result.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="row supplier-filters">
            <label>
              Price date
              <input type="date" value={priceDate} max={manilaToday()} onChange={(e) => setPriceDate(e.target.value)} />
            </label>
            <label>
              Valid until (optional)
              <input type="date" value={validUntil} min={priceDate} onChange={(e) => setValidUntil(e.target.value)} />
            </label>
            {needVat && (
              <label>
                {team ? 'The' : 'Your'} list doesn't say about VAT. These prices:
                <Select defaultValue="" onChange={(e) => setRows((rs) => rs.map((r) => (r.vat === '' ? { ...r, vat: e.target.value as Row['vat'] } : r)))}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  <option value="yes">Include VAT</option>
                  <option value="no">Don't include VAT (12% is added)</option>
                </Select>
              </label>
            )}
          </div>
          <div className="table-wrap">
            <table className="bom supplier-prices">
              <thead>
                <tr>
                  <th>Save</th>
                  <th>{team ? 'On the list' : 'On your list'}</th>
                  <th>Product</th>
                  <th>{team ? 'Price now' : 'Your price now'}</th>
                  <th>New price</th>
                  <th>VAT</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const old = r.itemId ? prices.get(r.itemId) : undefined;
                  const options = byType.get(r.line.category) ?? [];
                  const major = MAJOR.includes(r.line.category);
                  return (
                    <tr key={i}>
                      <td>
                        <input type="checkbox" aria-label="Save this price" checked={r.save} disabled={!r.itemId} onChange={(e) => set(i, { save: e.target.checked })} />
                      </td>
                      <td className="small">
                        {r.line.text}
                        <div className="muted">
                          {CATALOG_TYPES.find((t) => t.id === r.line.category)?.name}
                          {r.line.unit ? ` · per ${r.line.unit}` : ''}
                          {r.line.minQty ? ` · min. ${r.line.minQty}` : ''}
                        </div>
                        {r.line.form && r.line.form.problems.length > 0 && (
                          <ul className="form-problems">
                            {r.line.form.problems.map((p, k) => (
                              <li key={k} className={p.level === 'check' ? 'warn' : 'danger'}>
                                {p.message}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="small">
                        <Select value={r.itemId} onChange={(e) => set(i, { itemId: e.target.value, save: !!e.target.value })}>
                          <option value="">Not in the list yet</option>
                          {r.itemId && !options.some((c) => c.id === r.itemId) && <option value={r.itemId}>{name(r.itemId)}</option>}
                          {options.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.brand} {c.model}
                              {c.status === 'pending' ? ' (waiting for review)' : ''}
                            </option>
                          ))}
                        </Select>
                        {!r.itemId &&
                          (major && r.line.form ? (
                            blockingProblems(r.line.form).length ? (
                              <div className="danger">Fix the values in red in the form, then upload it again.</div>
                            ) : (
                              <label className="small">
                                {busy === `add${i}` ? 'Adding…' : "Add with the form's values: attach its datasheet (PDF or photo)"}
                                <input
                                  type="file"
                                  accept="application/pdf,image/png,image/jpeg"
                                  disabled={!!busy}
                                  onChange={(e) => e.target.files?.[0] && void addFromForm(i, e.target.files[0])}
                                />
                              </label>
                            )
                          ) : major ? (
                            <div>
                              {onAddDatasheet ? (
                                <button className="link" onClick={onAddDatasheet}>
                                  Add its datasheet
                                </button>
                              ) : (
                                <span>Add its datasheet under “Datasheet specs to check”, then upload the list again.</span>
                              )}{' '}
                              <span className="muted">(panels, inverters and batteries need it for the safety checks)</span>
                            </div>
                          ) : team ? (
                            <div className="muted">Pick the product above, or leave it out.</div>
                          ) : (
                            <div>
                              <button className="link" disabled={!!busy} onClick={() => void addProduct(i)}>
                                {busy === `add${i}` ? 'Adding…' : 'Add as a new product'}
                              </button>
                            </div>
                          ))}
                      </td>
                      <td className="small">{old ? `${peso(old.enteredPrice)} ${old.vatIncluded ? 'incl.' : 'excl.'} VAT` : <span className="muted">none</span>}</td>
                      <td>
                        <input
                          className="num"
                          inputMode="decimal"
                          aria-label="New price"
                          value={r.price}
                          onChange={(e) => set(i, { price: e.target.value })}
                        />
                        {old && r.vat !== '' && Number(r.price) > 0 && (
                          <div className="small muted">
                            {(() => {
                              const now = withVat(old.enteredPrice, old.vatIncluded);
                              const next = withVat(Number(r.price.replace(/,/g, '')), r.vat === 'yes');
                              const pct = Math.round(((next - now) / now) * 1000) / 10;
                              return pct === 0 ? 'same' : `${pct > 0 ? '+' : ''}${pct}%`;
                            })()}
                          </div>
                        )}
                      </td>
                      <td>
                        <Select value={r.vat} onChange={(e) => set(i, { vat: e.target.value as Row['vat'] })}>
                          <option value="">?</option>
                          <option value="yes">Incl.</option>
                          <option value="no">Excl.</option>
                        </Select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button className="primary" disabled={!!busy || !toSave.length || toSave.some((r) => r.vat === '')} onClick={() => void saveAll()}>
              {busy === 'save' ? 'Saving…' : `Save ${toSave.length} prices`}
            </button>
            <button
              className="ghost"
              disabled={!!busy}
              onClick={() => {
                setResult(null);
                setRows([]);
                setMsg(null);
              }}
            >
              Cancel
            </button>
            {toSave.some((r) => r.vat === '') && <span className="small danger">Choose VAT for the lines marked “?”.</span>}
          </div>
        </>
      )}
    </div>
  );
}

type TypedRow = Record<string, string>;
const blankRow = (): TypedRow => Object.fromEntries(QUICK_COLUMNS.map((c) => [c.key, '']));

/** The Excel template's columns as boxes on the page: type the prices, then Check prices (same review as an upload). */
const TYPE_LABEL = (t: CatalogType) => QUICK_LISTS.type!.find((l) => quickType(l) === t) ?? 'Other';
const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function TypedPrices({ disabled, onCheck, catalog }: { disabled: boolean; onCheck: (rows: QuickRow[]) => Promise<void>; catalog: CatalogEntry[] }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<TypedRow[]>(() => Array.from({ length: 5 }, blankRow));
  const listed = useMemo(() => catalog.filter((c) => c.status !== 'rejected'), [catalog]);
  /** Products that fit what the row already has: its type, then its brand. */
  const fits = (r: TypedRow, useBrand: boolean) => {
    const t = quickType(r.type ?? '');
    const b = keyOf(r.brand ?? '');
    return listed.filter((c) => (!t || c.type === t) && (!useBrand || !b || keyOf(c.brand) === b || keyOf(c.brand).startsWith(b)));
  };
  const set = (i: number, key: string, v: string) =>
    setRows((rs) =>
      rs.map((r, j) => {
        if (j !== i) return r;
        const next = { ...r, [key]: v };
        // Picked a listed model: fill in its brand and type (and the model as listed, so it matches exactly).
        if (key === 'model') {
          const hit = fits(r, true).find((c) => keyOf(c.model) === keyOf(v)) ?? listed.find((c) => keyOf(`${c.brand} ${c.model}`) === keyOf(v) || keyOf(c.model) === keyOf(v));
          if (hit) Object.assign(next, { model: hit.model, brand: hit.brand, type: next.type || TYPE_LABEL(hit.type) });
        }
        return next;
      }),
    );
  const filled = rows.filter((r) => r.brand || r.model || r.price).length;
  if (!open) {
    return (
      <p>
        <button className="primary small" onClick={() => setOpen(true)}>
          ✎ Type prices here (no file needed)
        </button>
      </p>
    );
  }
  return (
    <div className="typed-prices">
      <strong>Type prices</strong>
      <p className="small muted">One box per item. Pick the type, then start typing the brand and model: the listed ones drop down. Type the FULL model code (not just “630 W”).</p>
      {rows.map((r, i) => (
        <fieldset key={i} className="typed-price-row">
          <legend className="small">Item {i + 1}</legend>
          {QUICK_COLUMNS.map((c) => (
            <label key={c.key} className={`small typed-${c.key}`}>
              {c.label}
              {c.required ? ' *' : ''}
              {c.list ? (
                <Select value={r[c.key]} onChange={(e) => set(i, c.key, e.target.value)}>
                  <option value="">{c.key === 'priceType' ? 'Installer / dealer price' : c.key === 'stock' ? 'In stock' : '—'}</option>
                  {QUICK_LISTS[c.list]!.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </Select>
              ) : (
                <input
                  value={r[c.key]}
                  list={c.key === 'brand' ? `qpl-brands-${i}` : c.key === 'model' ? `qpl-models-${i}` : undefined}
                  autoComplete="off"
                  inputMode={c.key === 'price' || c.key === 'minQty' ? 'decimal' : undefined}
                  placeholder={c.key === 'remarks' || !c.example ? '' : `e.g. ${c.example}`}
                  onChange={(e) => set(i, c.key, e.target.value)}
                />
              )}
            </label>
          ))}
          <datalist id={`qpl-brands-${i}`}>
            {[...new Set(fits(r, false).map((c) => c.brand))].sort().map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          <datalist id={`qpl-models-${i}`}>
            {fits(r, true)
              .slice(0, 300)
              .map((c) => (
                <option key={c.id} value={c.model}>
                  {`${c.brand} ${c.model}`}
                </option>
              ))}
          </datalist>
        </fieldset>
      ))}
      <div className="row">
        <button className="small" disabled={disabled} onClick={() => setRows((rs) => [...rs, ...Array.from({ length: 5 }, blankRow)])}>
          + 5 more items
        </button>
        <button
          className="primary small"
          disabled={disabled || !filled}
          onClick={() => void onCheck(rows.map((values, i) => ({ where: `Item ${i + 1}`, values })))}
        >
          Check {filled || ''} price{filled === 1 ? '' : 's'}
        </button>
        <button className="link small" disabled={disabled} onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
    </div>
  );
}
