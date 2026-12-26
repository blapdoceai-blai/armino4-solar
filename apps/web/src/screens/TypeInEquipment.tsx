/**
 * "Add equipment by typing" (Billy 13 Dec 2026, migration 89). The simplest way for an installer to add a panel,
 * inverter or battery that isn't in their lists: type it, the price, the supplier's name and address.
 *   Step 1  type + brand/model -> "Find". Listed ones: "Use this" (only the price is needed).
 *   Step 2  not listed -> the key specs from the nameplate or datasheet (the safety checks need them).
 *   Step 3  price, supplier name, supplier address -> Save. Private to the company.
 * Below: the company's typed equipment, each with "Add its datasheet" (the datasheet can follow later).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { More } from '../More';
import { peso } from '../format';
import { ensurePrices, resetPrices } from '../cloud/prices';
import { supplierFileUrl } from '../cloud/suppliers';
import {
  attachTypedDatasheet,
  findEquipment,
  listTypedEquipment,
  saveTypedEquipment,
  typedEquipmentQueue,
  type FoundEquipment,
  type TypedItem,
  type TypedQueueRow,
} from '../cloud/typedEquipment';
import { listedQueryTokens } from '../listed-check';
import { priceProblem, problemText, savedText, typedNumber, typedSpec, visibleFields, type TypedKind } from '../typed-equipment';
import { Select } from '../Select';

const KIND_NAME: Record<TypedKind, string> = {
  inverter: 'Inverter',
  panel: 'Panel',
  battery: 'Battery',
};
const shortDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-PH', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';

/** Brand = first word, model = the rest ("Deye SUN-6K-SG05LP1" -> Deye / SUN-6K-SG05LP1). */
function splitBrandModel(q: string): { brand: string; model: string } {
  const t = q.trim().replace(/\s+/g, ' ');
  const at = t.indexOf(' ');
  return at < 0 ? { brand: t, model: '' } : { brand: t.slice(0, at), model: t.slice(at + 1) };
}

export interface TypeInStart {
  kind: TypedKind;
  query: string;
}

/**
 * `start` opens it already searching for a model (from "Check the client's own equipment" on Sizing); `onSaved` runs
 * after the save, once the new product is in the equipment lists; `embedded` leaves out the heading and the list.
 */
export function TypeInEquipment({
  db,
  companyId,
  start,
  onSaved,
  embedded = false,
}: {
  db: SupabaseClient;
  companyId: string;
  start?: TypeInStart;
  onSaved?: () => void | Promise<void>;
  embedded?: boolean;
}) {
  const [kind, setKind] = useState<TypedKind>(start?.kind ?? 'inverter');
  const [query, setQuery] = useState(start?.query ?? '');
  const [found, setFound] = useState<FoundEquipment[] | null>(null);
  /** A listed product picked, or 'new' for one typed with its specs. */
  const [pick, setPick] = useState<FoundEquipment | 'new' | null>(null);
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [specs, setSpecs] = useState<Record<string, string>>({});
  const [price, setPrice] = useState('');
  const [supplier, setSupplier] = useState('');
  const [address, setAddress] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [items, setItems] = useState<TypedItem[]>([]);
  const step3 = useRef<HTMLDivElement>(null);

  const loadItems = useCallback(() => (embedded ? Promise.resolve() : listTypedEquipment(db).then(setItems)), [db, embedded]);
  useEffect(() => {
    loadItems().catch(() => setItems([]));
  }, [loadItems]);

  const reset = () => {
    setFound(null);
    setPick(null);
    setSpecs({});
    setTried(false);
    setErr(null);
  };

  const find = async () => {
    if (!listedQueryTokens(query).length) return;
    setBusy(true);
    setErr(null);
    setDone(null);
    setPick(null);
    try {
      const rows = await findEquipment(db, kind, query);
      setFound(rows);
      const bm = splitBrandModel(query);
      setBrand(bm.brand);
      setModel(bm.model);
      if (!rows.length) setPick('new');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (start && listedQueryTokens(start.query).length) void find();
    // Only once, for the model it was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (p: FoundEquipment | 'new') => {
    setPick(p);
    setTried(false);
    setTimeout(() => step3.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const isNew = pick === 'new' || (pick != null && pick.mine && !pick.specsOk);
  const spec = isNew ? typedSpec(kind, brand.trim(), model.trim(), specs) : null;
  const priceBad = priceProblem(price);
  const supplierBad = supplier.trim().length < 2 ? "Type the supplier's name." : null;
  const addressBad = address.trim().length < 3 ? "Type the supplier's address (city is enough)." : null;
  const idBad = isNew && (brand.trim().length < 2 || model.trim().length < 2) ? 'Type the brand and the model.' : null;
  const specBad = isNew && spec && !spec.spec ? 'Some key specs are missing or not right (see the red notes).' : null;
  const firstBad = idBad ?? specBad ?? priceBad ?? supplierBad ?? addressBad;

  const save = async () => {
    setTried(true);
    if (firstBad || !pick) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await saveTypedEquipment(db, {
        itemId: pick !== 'new' ? pick.id : null,
        type: kind,
        brand: brand.trim(),
        model: model.trim(),
        specs: isNew ? spec!.spec : null,
        price: typedNumber(price)!,
        supplier: supplier.trim(),
        address: address.trim(),
      });
      setDone(savedText(r.action, r.name, supplier.trim()));
      // The new price and product join the pickers and the purchasing list now.
      resetPrices();
      await ensurePrices(db).catch(() => 0);
      await onSaved?.();
      await loadItems().catch(() => undefined);
      setQuery('');
      setPrice('');
      reset();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={embedded ? 'typed-equipment embedded' : 'card typed-equipment'} id={embedded ? undefined : 'type-equipment'}>
      {embedded ? (
        <p className="small muted" style={{ marginTop: 0 }}>
          Add it to your company&rsquo;s equipment with its price and supplier. Only your company sees it.
        </p>
      ) : (
        <>
          <h2>Add equipment by typing</h2>
          <p className="small muted" style={{ marginTop: 0 }}>
            Not in your lists? Type it with its price and supplier. Only your company sees it.
          </p>
        </>
      )}
      <More label="How this works">
        If the model is already listed, only your price is added and its checked specs are used. If it is new, type its key specs from the nameplate
        or datasheet: the safety checks need them. Designs then show a yellow &ldquo;Specs not checked against the datasheet&rdquo; check until you
        add its datasheet. A licensed PEE still checks the design before any permit.
      </More>

      <div className="typed-step">
        <strong>1. What is it?</strong>
        <div className="seg-row" role="radiogroup" aria-label="Kind of equipment">
          {(['inverter', 'panel', 'battery'] as TypedKind[]).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              className={kind === k ? 'primary small' : 'ghost small'}
              onClick={() => {
                setKind(k);
                reset();
              }}
            >
              {KIND_NAME[k]}
            </button>
          ))}
        </div>
        <form
          className="listed-ask"
          onSubmit={(e) => {
            e.preventDefault();
            void find();
          }}
        >
          <input
            aria-label="Brand and model"
            value={query}
            maxLength={100}
            placeholder={
              kind === 'inverter'
                ? 'Brand and model, e.g. Deye SUN-6K-SG05LP1'
                : kind === 'panel'
                  ? 'e.g. JA Solar JAM66D45-630'
                  : 'e.g. Dyness PowerBrick Plus'
            }
            enterKeyHint="search"
            onChange={(e) => {
              setQuery(e.target.value);
              reset();
            }}
          />
          <button className="primary" type="submit" disabled={busy || !listedQueryTokens(query).length}>
            {busy && !pick ? 'Finding…' : 'Find'}
          </button>
        </form>
      </div>

      {found && found.length > 0 && (
        <div className="typed-step">
          <div className="banner pass small">Already in the app. Pick yours, then type your price and supplier.</div>
          <ul className="listed-list">
            {found.map((f) => (
              <li key={f.id} className={pick !== 'new' && pick?.id === f.id ? 'picked' : undefined}>
                <div className="listed-name">{f.name}</div>
                <div className="listed-facts small">
                  <span className={`pill ${f.specsOk && f.specsReview === 'checked' ? 'pass' : 'warn'}`}>
                    {!f.specsOk
                      ? 'Specs needed'
                      : f.specsReview === 'checked'
                        ? 'Specs checked'
                        : f.mine
                          ? 'Typed specs, not checked'
                          : 'Specs not checked yet'}
                  </span>
                  {f.mine && <span className="pill">Yours</span>}
                  {f.myPrice != null && (
                    <span className="pill">
                      Your price {peso(f.myPrice)}
                      {f.mySupplier ? ` · ${f.mySupplier}` : ''}
                    </span>
                  )}
                </div>
                <button className="primary small" onClick={() => choose(f)}>
                  {f.myPrice != null ? 'Change my price' : 'Use this'}
                </button>
              </li>
            ))}
          </ul>
          {pick !== 'new' && (
            <p className="small muted">
              Not one of these?{' '}
              <button className="link" onClick={() => choose('new')}>
                It&rsquo;s a different model: type it
              </button>
            </p>
          )}
        </div>
      )}
      {found && found.length === 0 && <div className="banner warn small">Not in the app yet. Type its key specs below.</div>}

      {pick && (
        <div className="typed-step" ref={step3}>
          {isNew && (
            <>
              <strong>2. Its key specs</strong>
              <p className="small muted" style={{ margin: '2px 0 8px' }}>
                From the nameplate (sticker on the side) or the datasheet. The safety checks run on these numbers.
              </p>
              <div className="grid2">
                <label>
                  Brand
                  <input value={brand} maxLength={60} onChange={(e) => setBrand(e.target.value)} />
                </label>
                <label>
                  Model
                  <input value={model} maxLength={120} onChange={(e) => setModel(e.target.value)} />
                </label>
              </div>
              <div className="grid4 typed-specs">
                {visibleFields(kind, specs).map((f) => {
                  const bad = tried && spec?.blocking.find((p) => p.field === f.key);
                  return (
                    <label key={f.key} className={bad ? 'bad' : undefined}>
                      <span>
                        {f.label}
                        {!f.required && <span className="muted"> (optional)</span>}
                      </span>
                      {f.options ? (
                        <Select value={specs[f.key] ?? ''} onChange={(e) => setSpecs({ ...specs, [f.key]: e.target.value })}>
                          <option value="">Pick…</option>
                          {f.options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <input
                          type="text"
                          inputMode="decimal"
                          value={specs[f.key] ?? ''}
                          placeholder={f.hint}
                          onChange={(e) => setSpecs({ ...specs, [f.key]: e.target.value })}
                        />
                      )}
                    </label>
                  );
                })}
              </div>
              {tried && spec && spec.blocking.length > 0 && (
                <ul className="typed-problems fail small">
                  {spec.blocking.map((p, i) => (
                    <li key={i}>{problemText(p)}</li>
                  ))}
                </ul>
              )}
              {spec && spec.spec && spec.notes.length > 0 && (
                <ul className="typed-problems warn small">
                  {spec.notes.map((p, i) => (
                    <li key={i}>{p.message}</li>
                  ))}
                </ul>
              )}
            </>
          )}

          <strong>{isNew ? '3.' : '2.'} Price and supplier</strong>
          {!isNew && typeof pick === 'object' && (
            <p className="small muted" style={{ margin: '2px 0 8px' }}>
              For {pick.name}.
            </p>
          )}
          <div className="grid2">
            <label>
              Price per piece (₱)
              <input type="text" inputMode="decimal" value={price} placeholder="e.g. 45,000" onChange={(e) => setPrice(e.target.value)} />
            </label>
            <label>
              Supplier name
              <input value={supplier} maxLength={120} placeholder="e.g. Bravo Electrical Supply" onChange={(e) => setSupplier(e.target.value)} />
            </label>
          </div>
          <label style={{ marginTop: 8 }}>
            Supplier address
            <input value={address} maxLength={300} placeholder="e.g. 123 Rizal Ave, Quezon City" onChange={(e) => setAddress(e.target.value)} />
          </label>
          {tried && firstBad && <div className="banner fail small">{firstBad}</div>}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="primary" disabled={busy} onClick={save}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button className="ghost" disabled={busy} onClick={reset}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {err && <div className="banner fail small">{err}</div>}
      {done && (
        <div className="banner pass small">
          {done}{' '}
          {embedded ? 'It is checked against the design below.' : 'Open the client\u2019s Sizing and press \u201cRedesign with latest equipment\u201d or pick it in the equipment list.'}
        </div>
      )}

      {items.length > 0 && <TypedList db={db} companyId={companyId} items={items} reload={loadItems} />}
    </section>
  );
}

function TypedList({ db, companyId, items, reload }: { db: SupabaseClient; companyId: string; items: TypedItem[]; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const target = useRef<TypedItem | null>(null);
  const pickFor = (it: TypedItem) => {
    target.current = it;
    fileInput.current?.click();
  };
  const upload = async (it: TypedItem, file: File | undefined) => {
    if (!file) return;
    setBusy(it.id);
    setMsg(null);
    try {
      await attachTypedDatasheet(db, companyId, it.id, file);
      await reload();
      setMsg({
        ok: true,
        text: `Datasheet added to ${it.name}. The ARMINO4 team will check it and list the product for everyone.`,
      });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const open = async (path: string) => {
    try {
      window.open(await supplierFileUrl(db, path), '_blank', 'noopener');
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <div className="typed-step">
      <strong>Your typed equipment</strong>
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,image/png,image/jpeg"
        hidden
        aria-label="Choose the datasheet"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (target.current) void upload(target.current, f);
        }}
      />
      <ul className="listed-list">
        {items.map((it) => (
          <li key={it.id}>
            <div className="listed-name">{it.name}</div>
            <div className="listed-facts small">
              <span className="pill">{KIND_NAME[it.type]}</span>
              <span className={`pill ${it.specsReview === 'checked' ? 'pass' : 'warn'}`}>
                {it.specsReview === 'checked' ? 'Specs checked' : 'Typed specs, not checked'}
              </span>
              <span className={`pill ${it.hasDatasheet ? 'pass' : 'warn'}`}>{it.hasDatasheet ? 'Datasheet: added' : 'Datasheet: to follow'}</span>
            </div>
            <div className="small">
              {it.pricePhp != null ? peso(it.pricePhp) : 'No price'} · {it.supplierName ?? '—'}
              {it.supplierAddress ? `, ${it.supplierAddress}` : ''} · {shortDate(it.priceDate)}
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              {it.datasheetPath && (
                <button className="ghost small" onClick={() => open(it.datasheetPath!)}>
                  Open datasheet
                </button>
              )}
              <button className="ghost small" disabled={busy === it.id} onClick={() => pickFor(it)}>
                {busy === it.id ? 'Uploading…' : it.hasDatasheet ? 'Replace datasheet' : 'Add its datasheet'}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'} small`}>{msg.text}</div>}
    </div>
  );
}

/** ARMINO4 team: what installers typed in, those with a datasheet first, to add to the shared list. */
export function TypedEquipmentQueue({ db }: { db: SupabaseClient }) {
  const [rows, setRows] = useState<TypedQueueRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    typedEquipmentQueue(db)
      .then(setRows)
      .catch((e: Error) => setErr(e.message));
  }, [db]);
  if (err) return null;
  if (!rows || !rows.length) return null;
  const open = async (path: string) => {
    try {
      window.open(await supplierFileUrl(db, path), '_blank', 'noopener');
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <section className="card">
      <h2>Equipment typed in by installers</h2>
      <More>
        Private to each installer, with typed specs (not checked). When one has its datasheet, download it and add the product with &ldquo;Add a
        product&rdquo; so every installer gets checked specs.
      </More>
      <div className="table-wrap">
        <table className="bom">
          <thead>
            <tr>
              <th>Product</th>
              <th>Installer</th>
              <th>Added</th>
              <th>Datasheet</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.name} <span className="muted">({KIND_NAME[r.type]})</span>
                </td>
                <td>{r.companyName}</td>
                <td>{shortDate(r.createdAt)}</td>
                <td>
                  {r.datasheetPath ? (
                    <button className="link" onClick={() => open(r.datasheetPath!)}>
                      Open
                    </button>
                  ) : (
                    <span className="muted">to follow</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
