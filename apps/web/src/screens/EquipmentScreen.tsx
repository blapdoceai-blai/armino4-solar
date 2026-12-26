import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { peso } from '../format';
import { More } from '../More';
import { listEquipment } from '../cloud/equipment-monitor';
import { TEAM_FOLDER, readDatasheetFull, replaceDatasheet } from '../cloud/datasheets';
import { SameDatasheetError, supplierFileUrl, type DuplicateProduct } from '../cloud/suppliers';
import { SameFileNotice } from './DuplicateNotice';
import { TypedValuesOnProduct } from './TypedDatasheet';
import { PriceOnProduct } from './PriceOnProduct';
import { ensurePrices, resetPrices } from '../cloud/prices';
import {
  DATASHEET_TEXT,
  KIND_TEXT,
  NO_FILTER,
  SHOWN_TEXT,
  countEquipment,
  datasheetState,
  filterEquipment,
  shownState,
  sortEquipment,
  usedText,
  whatItNeeds,
  type EquipmentFilter,
  type EquipmentRow,
} from '../equipment-monitor';
import { Select } from '../Select';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Manila' });

/**
 * ARMINO4 team only (platform admins; the server refuses everyone else, migration 85): every shared panel, inverter
 * and battery, hidden ones too, with price, datasheet and use. When a datasheet comes in, Billy finds the item here
 * and decides whether it is still needed, then uploads it from the row.
 */
export function EquipmentScreen({ db }: { db: SupabaseClient }) {
  const [rows, setRows] = useState<EquipmentRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // A price, typed values or a new datasheet can bring a hidden product back (or hide one): reload the app's
  // prices and equipment lists too, so the Sizing pickers show it without signing in again.
  const refresh = async () => {
    setTick((x) => x + 1);
    resetPrices();
    await ensurePrices(db).catch(() => 0);
  };
  const [f, setF] = useState<EquipmentFilter>(NO_FILTER);

  useEffect(() => {
    setErr(null);
    listEquipment(db)
      .then(setRows)
      .catch((e: Error) => setErr(e.message));
  }, [db, tick]);

  const counts = useMemo(() => (rows ? countEquipment(rows) : null), [rows]);
  const shown = useMemo(() => (rows ? sortEquipment(filterEquipment(rows, f)) : []), [rows, f]);
  const set = <K extends keyof EquipmentFilter>(k: K, v: EquipmentFilter[K]) => setF((x) => ({ ...x, [k]: v }));
  const filtered = JSON.stringify(f) !== JSON.stringify(NO_FILTER);

  return (
    <div className="stack sales equipment-monitor">
      <section className="card">
        <div className="row-between">
          <div>
            <h2>Equipment monitor</h2>
            <More>
              Every panel, inverter and battery in the shared catalog, hidden ones too. Installers only see items with a datasheet and a supplier price. Uploading a datasheet here brings
              back an item hidden for no datasheet; a supplier price (Suppliers tab) brings back one hidden for no price. Use counts leave out test companies and test clients.
            </More>
          </div>
          <button className="ghost small" onClick={() => setTick((x) => x + 1)}>
            Refresh
          </button>
        </div>
        {err && <div className="banner fail">{err}</div>}
        {!rows && !err && <p className="muted">Loading…</p>}
        {counts && (
          <div className="kpis">
            <Kpi
              label="All items"
              value={String(counts.total)}
              note={`${plural(counts.byKind.panel, 'panel')} · ${plural(counts.byKind.inverter, 'inverter')} · ${plural(counts.byKind.battery, 'battery', 'batteries')}`}
              onClick={() => setF(NO_FILTER)}
            />
            <Kpi label="Shown to installers" value={String(counts.shown)} note="Datasheet and price in" onClick={() => setF({ ...NO_FILTER, shown: 'shown' })} />
            <Kpi
              label="Hidden"
              value={String(counts.hiddenNoDatasheet + counts.hiddenNoPrice + counts.pending)}
              note={`${counts.hiddenNoDatasheet} no datasheet · ${counts.hiddenNoPrice} no price${counts.pending ? ` · ${counts.pending} waiting for review` : ''}`}
              onClick={() => setF({ ...NO_FILTER, shown: 'hidden' })}
            />
            <Kpi label="No price" value={String(counts.unpriced)} note={`${counts.priced} priced`} onClick={() => setF({ ...NO_FILTER, price: 'unpriced' })} />
            <Kpi
              label="No datasheet"
              value={String(counts.noDatasheet)}
              note={`${counts.pdf} PDF stored · ${counts.specsOnly} specs only`}
              onClick={() => setF({ ...NO_FILTER, datasheet: 'none' })}
            />
            <Kpi label="Used in designs or quotes" value={String(counts.used)} note={`${counts.total - counts.used} never used`} onClick={() => setF({ ...NO_FILTER, used: 'used' })} />
          </div>
        )}
      </section>

      {rows && (
        <section className="card">
          <div className="eq-filters">
            <input type="search" placeholder="Search brand or model (e.g. deye 12k)" value={f.search} onChange={(e) => set('search', e.target.value)} />
            <Select value={f.kind} onChange={(e) => set('kind', e.target.value as EquipmentFilter['kind'])} aria-label="Kind">
              <option value="all">All kinds</option>
              <option value="panel">Panels</option>
              <option value="inverter">Inverters</option>
              <option value="battery">Batteries</option>
            </Select>
            <Select value={f.shown} onChange={(e) => set('shown', e.target.value as EquipmentFilter['shown'])} aria-label="Shown or hidden">
              <option value="all">Shown and hidden</option>
              <option value="shown">Shown only</option>
              <option value="hidden">Hidden only</option>
            </Select>
            <Select value={f.price} onChange={(e) => set('price', e.target.value as EquipmentFilter['price'])} aria-label="Price">
              <option value="all">Priced or not</option>
              <option value="priced">Priced</option>
              <option value="unpriced">No price</option>
            </Select>
            <Select value={f.datasheet} onChange={(e) => set('datasheet', e.target.value as EquipmentFilter['datasheet'])} aria-label="Datasheet">
              <option value="all">Any datasheet state</option>
              <option value="any">Has a datasheet</option>
              <option value="pdf">PDF stored</option>
              <option value="specs">Specs only (no PDF)</option>
              <option value="none">No datasheet</option>
            </Select>
            <Select value={f.used} onChange={(e) => set('used', e.target.value as EquipmentFilter['used'])} aria-label="Used">
              <option value="all">Used or not</option>
              <option value="used">Used in designs/quotes</option>
              <option value="unused">Never used</option>
            </Select>
          </div>
          <p className="muted small">
            {shown.length} of {rows.length} items{' '}
            {filtered && (
              <button className="link" onClick={() => setF(NO_FILTER)}>
                Clear filters
              </button>
            )}
          </p>
          {shown.length === 0 ? (
            <p className="muted">Nothing matches these filters.</p>
          ) : (
            <ul className="eq-list">
              {shown.map((r) => (
                <EquipmentItem key={r.id} db={db} r={r} reload={() => void refresh()} />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function EquipmentItem({ db, r, reload }: { db: SupabaseClient; r: EquipmentRow; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sameFile, setSameFile] = useState<{ file: File; products: DuplicateProduct[] } | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [typing, setTyping] = useState(false);
  const [pricing, setPricing] = useState(false);
  const sh = shownState(r);
  const ds = datasheetState(r);
  const needs = whatItNeeds(r);

  const openPdf = async () => {
    if (!r.datasheetPath) return;
    try {
      window.open(await supplierFileUrl(db, r.datasheetPath), '_blank', 'noopener');
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  const upload = async (file: File, allowSameFile: boolean) => {
    setBusy(true);
    setMsg(null);
    setSameFile(null);
    try {
      await replaceDatasheet(db, TEAM_FOLDER, r, file, allowSameFile);
    } catch (e) {
      if (e instanceof SameDatasheetError) setSameFile({ file, products: e.products });
      else setMsg({ ok: false, text: (e as Error).message });
      setBusy(false);
      setFileKey((k) => k + 1);
      return;
    }
    setMsg({ ok: true, text: 'Uploaded. Reading the datasheet (about a minute)…' });
    const res = await readDatasheetFull(db, r.id);
    if (res.error) setMsg({ ok: false, text: `Uploaded, but the read failed: ${res.error} Open it on the Suppliers tab to type the values in.` });
    else if (res.series) setMsg({ ok: true, text: `Uploaded and read. It is a series sheet (${res.series.length} models): read each model on the Suppliers tab.` });
    else
      setMsg({
        ok: true,
        text: res.autoChecked ? 'Uploaded and read; every value passed the automatic check.' : 'Uploaded and read. Some values need a look on the Suppliers tab.',
      });
    setBusy(false);
    setFileKey((k) => k + 1);
    reload();
  };

  return (
    <li className="eq-item">
      <div className="row-between eq-head">
        <strong>{r.model.toLowerCase().startsWith(r.brand.toLowerCase()) ? r.model : `${r.brand} ${r.model}`}</strong>
        <span className={`pill ${sh === 'shown' ? 'pass' : sh === 'no-price' ? 'warn' : 'fail'}`}>{SHOWN_TEXT[sh]}</span>
      </div>
      <div className="small muted">
        {KIND_TEXT[r.type]}
        {r.engineKey ? ` · ${r.engineKey}` : ''}
        {r.tier1 && r.type === 'panel' ? ' · Tier 1' : ''}
      </div>
      <dl className="eq-facts">
        <dt>Price</dt>
        <dd>
          {r.pricePhp != null ? (
            <>
              {peso(r.pricePhp)} · {r.priceSupplier ?? 'supplier?'}
              {r.priceDate ? ` · ${day(r.priceDate)}` : ''}
              {r.pricedSuppliers > 1 && <span className="muted"> (cheapest of {r.pricedSuppliers} suppliers)</span>}
            </>
          ) : (
            <span className="muted">No price</span>
          )}
          {r.otherPrices > 0 && (
            <div className="small muted">
              {r.otherPrices} installer or dealer price{r.otherPrices === 1 ? '' : 's'} (private to them)
            </div>
          )}
        </dd>
        <dt>Datasheet</dt>
        <dd>
          {ds === 'pdf' ? (
            <button className="link" onClick={() => void openPdf()}>
              {DATASHEET_TEXT.pdf} (open)
            </button>
          ) : (
            <span className={ds === 'none' ? 'muted' : undefined}>{DATASHEET_TEXT[ds]}</span>
          )}
          {ds === 'specs' && r.specsSource && <div className="small muted">{r.specsSource}</div>}
          {r.specsReview !== 'checked' && ds !== 'none' && <div className="small muted">Specs not checked yet</div>}
        </dd>
        <dt>Used</dt>
        <dd>
          {usedText(r)}
          {r.lastQuotedAt && <span className="muted"> · last quoted {day(r.lastQuotedAt)}</span>}
        </dd>
      </dl>
      {needs && <div className="small eq-needs">{needs}</div>}
      <label className={`ghost small eq-upload${busy ? ' disabled' : ''}`}>
        {busy ? 'Working…' : ds === 'pdf' ? 'Upload a newer datasheet' : 'Upload datasheet'}
        <input
          key={fileKey}
          type="file"
          accept="application/pdf,image/png,image/jpeg"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file, false);
          }}
        />
      </label>
      {!pricing && (
        <button className="ghost small" disabled={busy} onClick={() => setPricing(true)}>
          ₱ {r.pricePhp != null ? 'Add or update a price' : 'Add a price'}
        </button>
      )}
      {pricing && <PriceOnProduct db={db} itemId={r.id} onSaved={() => reload()} onClose={() => setPricing(false)} />}
      {!typing && (
        <button className="ghost small" disabled={busy} onClick={() => setTyping(true)}>
          ✎ Type datasheet values
        </button>
      )}
      {typing && <TypedValuesOnProduct db={db} itemId={r.id} onSaved={() => reload()} onClose={() => setTyping(false)} />}
      {sameFile && <SameFileNotice products={sameFile.products} busy={busy} label="Upload anyway" onAddAnyway={() => void upload(sameFile.file, true)} />}
      {msg && <div className={`banner small ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </li>
  );
}

function Kpi({ label, value, note, onClick }: { label: string; value: string; note: string; onClick: () => void }) {
  return (
    <button type="button" className="kpi eq-kpi" onClick={onClick}>
      <span className="muted">{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </button>
  );
}
