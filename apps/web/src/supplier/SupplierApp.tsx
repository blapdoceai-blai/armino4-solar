import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  acceptSupplierLink,
  CATALOG_TYPES,
  isExpired,
  manilaToday,
  mySupplierPrices,
  priceProblem,
  registerSupplier,
  removeMyPrice,
  rememberSupplierToken,
  saveMyPrice,
  STOCK,
  submitProduct,
  supplierCatalog,
  supplierInviteInfo,
  updateMySupplier,
  withVat,
  type CatalogEntry,
  type CatalogType,
  type InviteInfo,
  type MyPrice,
  type MySupplier,
  type Stock,
  type SupplierDetails,
  SameDatasheetError,
  type DuplicateProduct,
  areaText,
  supplierAreas,
  type SupplierAreaInfo,
} from '../cloud/suppliers';
import { SupplierAreaEditor } from '../SupplierAreaEditor';
import { ListedCheck } from '../screens/ListedCheck';
import { SameFileNotice, SameModelNotice, useSameModel } from '../screens/DuplicateNotice';
import { TypedDatasheet } from '../screens/TypedDatasheet';
import { SupplierClaims } from './SupplierClaims';
import { HelpBox, SUPPLIER_ANSWERS } from '../HelpBox';
import { PriceListUpload } from './PriceListUpload';
import { DatasheetReviewList, intakeText } from '../screens/DatasheetReview';
import { intakeDatasheet, readSeries, seriesReadText, seriesToRead, type SeriesModel } from '../cloud/datasheets';
import { More } from '../More';
import { Select } from '../Select';

const peso = (n: number) => '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const blank: SupplierDetails = { name: '', address: '', contact: '', phone: '', email: '', tin: '', website: '', fullName: '' };

function DetailsFields({ d, set, disabled }: { d: SupplierDetails; set: (d: SupplierDetails) => void; disabled?: boolean }) {
  const f = (k: keyof SupplierDetails, label: string, placeholder = '', max = 200) => (
    <label>
      {label}
      <input value={d[k]} maxLength={max} placeholder={placeholder} disabled={disabled} onChange={(e) => set({ ...d, [k]: e.target.value })} />
    </label>
  );
  return (
    <div className="supplier-fields">
      {f('name', 'Company name', 'As it appears on your price list', 120)}
      {f('fullName', 'Your name', '', 100)}
      {f('address', 'Address', 'City or full address', 300)}
      {f('phone', 'Phone / Viber', '0917 …', 60)}
      {f('email', 'Email for orders', 'sales@…')}
      {f('contact', 'Contact person or note', 'e.g. Ask for Joy, sales')}
      {f('tin', 'TIN', '000-000-000-000', 30)}
      {f('website', 'Website or Facebook page', '')}
    </div>
  );
}

/** First visit with a link: register the supplier company (or link another installer to an existing one). */
export function SupplierRegister({ db, token, isSupplier, onDone, signOut }: { db: SupabaseClient; token: string; isSupplier: boolean; onDone: () => void; signOut: () => void }) {
  const [info, setInfo] = useState<InviteInfo | null | undefined>(undefined);
  const [d, setD] = useState<SupplierDetails>(blank);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supplierInviteInfo(db, token)
      .then(setInfo)
      .catch((e: Error) => {
        setErr(e.message);
        setInfo(null);
      });
  }, [db, token]);
  const done = () => {
    rememberSupplierToken(null);
    window.history.replaceState(null, '', '/');
    onDone();
  };
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (isSupplier) await acceptSupplierLink(db, token);
      else await registerSupplier(db, token, d);
      done();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (info === undefined) return <div className="center muted">Loading…</div>;
  const open = info?.status === 'open';
  return (
    <div className="auth card supplier-auth">
      <h2>{isSupplier ? 'Link another installer' : 'Register your supply company'}</h2>
      {info ? (
        <p className="muted">
          {info.companyName} invited you to keep your price list on ARMINO4 Solar Edition. It's free for suppliers. {info.companyName} and the installers you
          link see your prices; you never see their clients or quotes.
        </p>
      ) : (
        <div className="banner fail">This supplier link is not valid. Ask the installer for a new one.</div>
      )}
      {info && !open && <div className="banner fail">This link was {info.status}. Ask {info.companyName} for a new one.</div>}
      {open && !isSupplier && <DetailsFields d={d} set={setD} disabled={busy} />}
      {err && <div className="banner fail">{err}</div>}
      {open && (
        <button className="primary" disabled={busy || (!isSupplier && (d.name.trim().length < 2 || d.fullName.trim().length < 2))} onClick={go}>
          {isSupplier ? `Link ${info!.companyName}` : 'Register company'}
        </button>
      )}
      {isSupplier && (
        <button className="link" onClick={done}>
          Go to my price list
        </button>
      )}
      <button
        className="link"
        onClick={() => {
          rememberSupplierToken(null);
          signOut();
        }}
      >
        Sign out
      </button>
    </div>
  );
}

type View = 'prices' | 'products' | 'claims' | 'add' | 'company';

/** The supplier's whole app: its price list, products to add, company details. Nothing of the installers. */
const SUPPLIER_TAB_NAMES: Record<View, string> = { prices: 'Price list', products: 'My products', claims: 'Warranty claims', add: 'Add a product', company: 'Company' };

export function SupplierApp({ db, supplier, signOut, refresh }: { db: SupabaseClient; supplier: MySupplier; signOut: () => void; refresh: () => Promise<void> }) {
  const [view, setView] = useState<View>('prices');
  // The product just added, opened on "My products" after its datasheet is read.
  const [openProduct, setOpenProduct] = useState<string | null>(null);
  // "Add your price to it" from the duplicate alert: the price list opens searched for that product.
  const [priceSearch, setPriceSearch] = useState('');
  // New claims waiting for an answer, for the tab label (migration 46; zero when not set up).
  const [newClaims, setNewClaims] = useState(0);
  // Where the supplier delivers (migration 62); undefined while loading, null when not set.
  const [area, setArea] = useState<SupplierAreaInfo | null | undefined>(undefined);
  const loadArea = useCallback(() => supplierAreas(db).then((m) => setArea(m.get(supplier.id) ?? null)), [db, supplier.id]);
  useEffect(() => {
    void loadArea();
  }, [loadArea]);
  useEffect(() => {
    let live = true;
    db.rpc('supplier_claims').then(({ data }) => live && setNewClaims(((data ?? []) as { status: string }[]).filter((c) => c.status === 'filed').length));
    return () => {
      live = false;
    };
  }, [db]);
  return (
    <div className="app">
      <header>
        <div className="header-brand">
          <img className="app-logo" src="/icons/app-logo-96.png" width={40} height={40} alt="ARMINO4 Solar Edition" />
          <div>
            <h1>ARMINO4 Solar Edition</h1>
            <span className="muted">{supplier.name} · supplier price list</span>
          </div>
        </div>
        <div className="row">
          <HelpBox db={db} page={`Supplier · ${SUPPLIER_TAB_NAMES[view]}`} answers={SUPPLIER_ANSWERS} />
          <button className="ghost small" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>
      {!supplier.listed && (
        <div className="banner warn">
          Your prices now reach {supplier.linked.map((l) => l.name).join(', ') || 'the installers who invited you'}. They reach every installer on ARMINO4 once our
          team has checked your company details.
        </div>
      )}
      {area !== undefined && !area?.island && !area?.nationwide && (
        <div className="banner warn">
          Set where you deliver: installers' quotes use the suppliers that serve each job's region first.{' '}
          <button className="link" onClick={() => setView('company')}>
            Set your delivery area
          </button>
        </div>
      )}
      <nav role="tablist">
        {(
          [
            ['prices', 'Price list'],
            ['products', 'My products'],
            ['claims', newClaims ? `Warranty claims (${newClaims})` : 'Warranty claims'],
            ['add', 'Add a product'],
            ['company', 'Company'],
          ] as [View, string][]
        ).map(([id, name]) => (
          <button key={id} role="tab" aria-selected={view === id} className={view === id ? 'active' : ''} onClick={() => setView(id)}>
            {name}
          </button>
        ))}
      </nav>
      <main>
        {view === 'prices' && <PriceList key={priceSearch} db={db} supplier={supplier} search={priceSearch} onAddDatasheet={() => setView('add')} />}
        {view === 'claims' && <SupplierClaims db={db} supplier={supplier} onCount={setNewClaims} />}
        {view === 'products' && (
          <DatasheetReviewList
            db={db}
            supplierId={supplier.id}
            openId={openProduct}
            title="My products"
            intro="Panels, inverters and batteries you added. We read each datasheet and check the values automatically: when every value passes, the product is ready for installers at once. Anything that doesn't add up waits for our team. Nothing for you to mark."
          />
        )}
        {view === 'add' && (
          <AddProduct
            db={db}
            supplier={supplier}
            onAdded={(id, read) => {
              setOpenProduct(read ? id : null);
              setView(read ? 'products' : 'prices');
            }}
            onAddPrice={(name) => {
              setPriceSearch(name);
              setView('prices');
            }}
          />
        )}
        {view === 'company' && (
          <>
            <section className="card">
              <h2>Where you deliver</h2>
              <More>
                Installers' quotes take prices from suppliers that serve the job's region. A job outside your area uses your price only when no local
                supplier has the item. Now: {areaText(area ?? undefined)}.
              </More>
              {area !== undefined && <SupplierAreaEditor db={db} supplierId={supplier.id} area={area ?? undefined} onSaved={loadArea} />}
            </section>
            <CompanyCard db={db} supplier={supplier} refresh={refresh} />
          </>
        )}
      </main>
    </div>
  );
}

const priceKey = (itemId: string, forCompanyId: string | null) => `${itemId}|${forCompanyId ?? ''}`;

function PriceList({
  db,
  supplier,
  search = '',
  onAddDatasheet,
}: {
  db: SupabaseClient;
  supplier: MySupplier;
  search?: string;
  /** Opens "Add a product" (a panel, inverter or battery on the uploaded list isn't listed yet). */
  onAddDatasheet: () => void;
}) {
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null);
  const [prices, setPrices] = useState<Map<string, MyPrice>>(new Map());
  const [audience, setAudience] = useState<string>('');
  const [type, setType] = useState<CatalogType | ''>('');
  const [q, setQ] = useState(search);
  const [onlyPriced, setOnlyPriced] = useState(false);
  const [priceDate, setPriceDate] = useState(manilaToday());
  const [validUntil, setValidUntil] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([supplierCatalog(db), mySupplierPrices(db)]);
    setCatalog(c);
    setPrices(new Map(p.map((x) => [priceKey(x.itemId, x.forCompanyId), x])));
  }, [db]);
  useEffect(() => {
    load().catch((e: Error) => setErr(e.message));
  }, [load]);

  const forCompany = audience || null;
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (catalog ?? []).filter(
      (c) =>
        c.status !== 'rejected' &&
        (!type || c.type === type) &&
        words.every((w) => `${c.brand} ${c.model}`.toLowerCase().includes(w)) &&
        (!onlyPriced || prices.has(priceKey(c.id, forCompany))),
    );
  }, [catalog, type, q, onlyPriced, prices, forCompany]);
  const count = [...prices.values()].filter((p) => p.forCompanyId === forCompany).length;
  const expired = [...prices.values()].filter((p) => isExpired(p.validUntil)).length;

  return (
    <section className="card">
      <div className="row-between">
        <h2>Price list</h2>
        <span className="muted small">
          {count} priced{expired ? ` · ${expired} past valid-until` : ''}
        </span>
      </div>
      <More>
        Upload your price list below, or type your price, say if it includes VAT, and save each line. Installers' quotes include VAT, so a price without VAT gets 12% added. Out-of-stock items are
        not picked for quotes. Can't find a product? Use “Add a product”.
      </More>
      <div className="row supplier-filters">
        <label>
          Prices for
          <Select value={audience} onChange={(e) => setAudience(e.target.value)}>
            <option value="">Every installer (public price)</option>
            {supplier.linked.map((l) => (
              <option key={l.id} value={l.id}>
                Dealer price for {l.name} only
              </option>
            ))}
          </Select>
        </label>
        <label>
          Type
          <Select value={type} onChange={(e) => setType(e.target.value as CatalogType | '')}>
            <option value="">All</option>
            {CATALOG_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Search
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Brand or model" />
        </label>
        <label>
          Price date
          <input type="date" value={priceDate} max={manilaToday()} onChange={(e) => setPriceDate(e.target.value)} />
        </label>
        <label>
          Valid until
          <input type="date" value={validUntil} min={priceDate} onChange={(e) => setValidUntil(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={onlyPriced} onChange={(e) => setOnlyPriced(e.target.checked)} /> Only my priced items
        </label>
      </div>
      {catalog && !forCompany && (
        <PriceListUpload
          db={db}
          supplier={supplier}
          catalog={catalog}
          prices={new Map([...prices.values()].filter((p) => p.forCompanyId === null).map((p) => [p.itemId, p]))}
          reload={load}
          onAddDatasheet={onAddDatasheet}
        />
      )}
      {forCompany && <div className="banner warn small">Dealer prices: only {supplier.linked.find((l) => l.id === forCompany)?.name} sees these. Quotes take the lower of your public and dealer price.</div>}
      {err && <div className="banner fail">{err}</div>}
      {!catalog && !err && <p className="muted">Loading…</p>}
      {catalog && (
        <div className="table-wrap">
          <table className="bom supplier-prices">
            <thead>
              <tr>
                <th>Product</th>
                <th>Your price</th>
                <th>VAT</th>
                <th>Min. order</th>
                <th>Stock</th>
                <th>Your description (optional)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <PriceRow
                  key={priceKey(c.id, forCompany)}
                  db={db}
                  item={c}
                  forCompanyId={forCompany}
                  saved={prices.get(priceKey(c.id, forCompany)) ?? null}
                  priceDate={priceDate}
                  validUntil={validUntil || null}
                  reload={load}
                />
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p className="muted">Nothing matches.</p>}
        </div>
      )}
    </section>
  );
}

function PriceRow({
  db,
  item,
  forCompanyId,
  saved,
  priceDate,
  validUntil,
  reload,
}: {
  db: SupabaseClient;
  item: CatalogEntry;
  forCompanyId: string | null;
  saved: MyPrice | null;
  priceDate: string;
  validUntil: string | null;
  reload: () => Promise<void>;
}) {
  const [price, setPrice] = useState(saved ? String(saved.enteredPrice) : '');
  const [vatIncluded, setVatIncluded] = useState(saved ? saved.vatIncluded : true);
  const [minQty, setMinQty] = useState(saved?.minQty ? String(saved.minQty) : '');
  const [stock, setStock] = useState<Stock>(saved?.stock ?? 'in_stock');
  const [desc, setDesc] = useState(saved?.description?.replace(/ \(₱[\d,.]+ \+ 12% VAT\)$/, '') ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const n = Number(price.replace(/,/g, ''));
  const changed =
    !saved ||
    n !== saved.enteredPrice ||
    vatIncluded !== saved.vatIncluded ||
    (minQty ? Number(minQty) : null) !== saved.minQty ||
    stock !== saved.stock ||
    desc.trim() !== (saved.description?.replace(/ \(₱[\d,.]+ \+ 12% VAT\)$/, '') ?? '');

  const save = async () => {
    const input = { itemId: item.id, forCompanyId, price: n, vatIncluded, minQty: minQty ? Number(minQty) : null, stock, priceDate, validUntil, description: desc };
    const bad = priceProblem(input);
    if (bad) return setMsg({ ok: false, text: bad });
    setBusy(true);
    setMsg(null);
    try {
      await saveMyPrice(db, input);
      await reload();
      setMsg({ ok: true, text: 'Saved' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!window.confirm(`Remove your price for ${item.brand} ${item.model}?`)) return;
    setBusy(true);
    try {
      await removeMyPrice(db, item.id, forCompanyId);
      setPrice('');
      await reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr>
      <td>
        <strong>{item.brand}</strong> {item.model}
        {item.status === 'pending' && <span className="tag">Waiting for review</span>}
        {saved && (
          <small className={isExpired(saved.validUntil) ? 'danger' : 'muted'}>
            Saved {peso(saved.pricePhp)} incl. VAT · dated {saved.priceDate}
            {saved.validUntil ? ` · valid until ${saved.validUntil}` : ''}
            {isExpired(saved.validUntil) ? ' (expired: update it)' : ''}
          </small>
        )}
      </td>
      <td>
        <input inputMode="decimal" aria-label="Price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="₱" />
        {n > 0 && !vatIncluded && <small className="muted">{peso(withVat(n, false))} with VAT</small>}
      </td>
      <td>
        <Select aria-label="VAT" value={vatIncluded ? 'in' : 'out'} onChange={(e) => setVatIncluded(e.target.value === 'in')}>
          <option value="in">VAT included</option>
          <option value="out">+ 12% VAT</option>
        </Select>
      </td>
      <td>
        <input inputMode="numeric" aria-label="Minimum order" value={minQty} onChange={(e) => setMinQty(e.target.value.replace(/\D/g, ''))} placeholder="1" />
      </td>
      <td>
        <Select aria-label="Stock" value={stock} onChange={(e) => setStock(e.target.value as Stock)}>
          {STOCK.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </td>
      <td>
        <input aria-label="Description" value={desc} maxLength={160} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. per meter, per pair" />
      </td>
      <td className="row">
        <button className="primary small" disabled={busy || !(n > 0) || (!changed && !!saved && saved.priceDate === priceDate && saved.validUntil === validUntil)} onClick={save}>
          Save
        </button>
        {saved && (
          <button className="link danger" disabled={busy} onClick={remove}>
            Remove
          </button>
        )}
        {msg && <small className={msg.ok ? 'muted' : 'danger'}>{msg.text}</small>}
      </td>
    </tr>
  );
}

type AddKind = 'datasheet' | Exclude<CatalogType, 'panel' | 'inverter' | 'battery'>;
const ADD_KINDS: { id: AddKind; name: string }[] = [
  { id: 'datasheet', name: 'Panel, inverter or battery (from its datasheet)' },
  ...(CATALOG_TYPES.filter((t) => t.id !== 'panel' && t.id !== 'inverter' && t.id !== 'battery') as { id: AddKind; name: string }[]),
];

function AddProduct({
  db,
  supplier,
  onAdded,
  onAddPrice,
}: {
  db: SupabaseClient;
  supplier: MySupplier;
  onAdded: (id: string | null, read: boolean) => void;
  /** Opens the price list at an existing product (duplicate alert). */
  onAddPrice: (name: string) => void;
}) {
  const [kind, setKind] = useState<AddKind>('datasheet');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [others, setOthers] = useState<SeriesModel[]>([]);
  const fromSheet = kind === 'datasheet';
  const same = useSameModel(db, fromSheet ? '' : brand, fromSheet ? '' : model);
  const [sameFile, setSameFile] = useState<DuplicateProduct[] | null>(null);
  // Panels, inverters and batteries: "is it already listed?" first; the upload opens only when it is not.
  const [uploadOpen, setUploadOpen] = useState(false);
  const showFile = !fromSheet || uploadOpen;

  const reset = () => {
    setBrand('');
    setModel('');
    setNote('');
    setFile(null);
    setFileKey((k) => k + 1);
  };

  // Panels, inverters and batteries: only the file. The reader finds the kind, brand and every model (migration 58).
  const sendSheet = async (allowSameFile: boolean) => {
    if (!file) return;
    const r = await intakeDatasheet(db, supplier.id, file, { note }, allowSameFile);
    reset();
    const head = intakeText(r);
    if (r.status !== 'added') {
      setMsg({ ok: false, text: `${head} It is listed under My products, where you can read it again or remove it and upload the right file.` });
      return;
    }
    const mine = seriesToRead(r.products);
    const theirs = r.products.filter((m) => m.action === 'other');
    setOthers(theirs);
    if (!mine.length) {
      setMsg({ ok: true, text: theirs.length ? `${head} Add your price to it in your Price list.` : head });
      return;
    }
    setMsg({ ok: true, text: `${head} Reading the values… (about a minute)` });
    const rr = await readSeries(db, r.products, (d, t) => setMsg({ ok: true, text: `${head} Reading the values: ${d} of ${t} done…` }));
    setMsg({
      ok: rr.failed.length === 0,
      text: `${head} ${seriesReadText(rr)}${theirs.length ? ' Add your price to the others in your Price list.' : ' Add your prices in your Price list.'}`,
    });
  };

  const sendOther = async (allowSameFile: boolean) => {
    const id = await submitProduct(db, supplier.id, { type: kind as CatalogType, brand, model, note }, file, allowSameFile);
    reset();
    onAdded(id, false);
  };

  const send = async (allowSameFile: boolean) => {
    setBusy(true);
    setMsg(null);
    setSameFile(null);
    setOthers([]);
    try {
      await (fromSheet ? sendSheet(allowSameFile) : sendOther(allowSameFile));
    } catch (e) {
      if (e instanceof SameDatasheetError) setSameFile(e.products);
      else setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const fileFields = (
    <>
      <label>
        Datasheet (PDF or photo, up to 10 MB){fromSheet ? ', required' : ', optional'}
        <input
          key={fileKey}
          type="file"
          accept="application/pdf,image/png,image/jpeg"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setSameFile(null);
            setMsg(null);
          }}
        />
      </label>
      <label>
        Note for our team (optional)
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="e.g. PH distributor, 12-year warranty" />
      </label>
    </>
  );

  return (
    <section className="card">
      <h2>Add a product</h2>
      <More>
        For a product that isn't in the price list yet. Our team checks it first. For panels, inverters and batteries just upload the datasheet: we work out the
        brand and every model on it and read the values, because every design runs safety checks on the real voltages and currents. You then check them. If we
        can't tell what the sheet is, it is held for our team instead of guessing. Brands we don't know yet are flagged to installers until their Philippine
        warranty support is confirmed.
      </More>
      <div className="supplier-fields">
        <label>
          What are you adding?
          <Select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as AddKind);
              setMsg(null);
              setSameFile(null);
            }}
          >
            {ADD_KINDS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </label>
        {!fromSheet && (
          <>
            <label>
              Brand
              <input value={brand} maxLength={60} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Schneider" />
            </label>
            <label>
              Model (full model code)
              <input value={model} maxLength={120} onChange={(e) => setModel(e.target.value)} placeholder="e.g. iC60N 2P 32A" />
            </label>
          </>
        )}
        {!fromSheet && fileFields}
      </div>
      {fromSheet && (
        <ListedCheck db={db} team={false} uploadOpen={uploadOpen} onUpload={() => setUploadOpen(true)} onAddPrice={onAddPrice} />
      )}
      {fromSheet && uploadOpen && <div className="supplier-fields">{fileFields}</div>}
      {same && (
        <SameModelNotice
          same={same}
          action={same.status === 'approved' ? 'Add your price to it' : undefined}
          onAction={same.status === 'approved' ? () => onAddPrice(same.name) : undefined}
        />
      )}
      {sameFile && <SameFileNotice products={sameFile} busy={busy} label={fromSheet ? 'Read it anyway' : 'Add anyway'} onAddAnyway={() => void send(true)} />}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
      {others.length > 0 && (
        <p className="small">
          Add your price to:{' '}
          {others.map((m) => (
            <button key={m.id} className="link" onClick={() => onAddPrice(m.model)}>
              {m.model}
            </button>
          ))}
        </p>
      )}
      {showFile && (
        <button
          className="primary"
          disabled={busy || (fromSheet ? !file : !!same || brand.trim().length < 2 || model.trim().length < 2)}
          onClick={() => void send(false)}
        >
          {busy && fromSheet ? 'Reading the datasheet…' : fromSheet ? 'Upload and read' : 'Send for review'}
        </button>
      )}
      {fromSheet && uploadOpen && (
        <>
          <p className="small muted">Or, when the file can't be read or you only have the numbers:</p>
          <TypedDatasheet db={db} team={false} folder={supplier.id} disabled={busy} onAdded={(id) => onAdded(id, true)} onAddPrice={onAddPrice} />
        </>
      )}
    </section>
  );
}

function CompanyCard({ db, supplier, refresh }: { db: SupabaseClient; supplier: MySupplier; refresh: () => Promise<void> }) {
  const [d, setD] = useState<SupplierDetails>({ ...supplier });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <section className="card">
      <h2>Company</h2>
      <p className="muted small">Installers see these details next to your prices.</p>
      <DetailsFields d={d} set={setD} disabled={busy} />
      <h3>Installers linked to you</h3>
      <p className="small">{supplier.linked.map((l) => l.name).join(', ') || 'None yet'}</p>
      <More>Another installer can send you their own link; open it while signed in to link them too. You can then give them a dealer price.</More>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
      <button
        className="primary"
        disabled={busy || d.name.trim().length < 2}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          try {
            await updateMySupplier(db, d);
            await refresh();
            setMsg({ ok: true, text: 'Saved.' });
          } catch (e) {
            setMsg({ ok: false, text: (e as Error).message });
          } finally {
            setBusy(false);
          }
        }}
      >
        Save
      </button>
    </section>
  );
}

