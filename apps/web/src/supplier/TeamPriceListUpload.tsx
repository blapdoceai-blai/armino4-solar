/**
 * ARMINO4 team: read a typed-in supplier's price list (migration 61), from the Suppliers tab or from a price list
 * dropped into "Add products from a datasheet" (PriceListFromFile, 9 Dec 2026).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PriceListUpload } from './PriceListUpload';
import { supplierCatalog, teamSupplierPrices, type CatalogEntry, type MyPrice } from '../cloud/suppliers';
import { matchSupplier, supplierFile, teamAddSupplier } from '../cloud/priceListHandoff';

export function TeamPriceListUpload({
  db,
  supplier,
  onSaved,
  initialFile,
}: {
  db: SupabaseClient;
  supplier: { id: string; name: string };
  onSaved: () => Promise<void>;
  initialFile?: File;
}) {
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null);
  const [prices, setPrices] = useState<Map<string, MyPrice>>(new Map());
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const [c, p] = await Promise.all([supplierCatalog(db), teamSupplierPrices(db, supplier.id)]);
      setCatalog(c);
      setPrices(new Map(p.map((x) => [x.itemId, x])));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [db, supplier.id]);
  useEffect(() => {
    void reload();
  }, [reload]);
  if (err) return <div className="banner fail small">{/migration|team_supplier_prices/i.test(err) ? 'Paste migration 61 in the SQL Editor first.' : err}</div>;
  if (!catalog) return <p className="small">Loading…</p>;
  return (
    <PriceListUpload
      db={db}
      team
      supplier={supplier}
      catalog={catalog}
      prices={prices}
      initialFile={initialFile}
      reload={async () => {
        await reload();
        await onSaved();
      }}
    />
  );
}

export interface TeamSupplierOption {
  id: string;
  name: string;
  /** Has its own account: keeps its own price list, the team can't upload for it. */
  registered: boolean;
}

const NEW = '__new__';

/**
 * A price list put into the datasheet upload: pick (or add) the supplier it is from, then the usual price list
 * read and review, panels, inverters and batteries first. `file` is the chosen file, or `path` a held upload.
 */
export function PriceListFromFile({
  db,
  suppliers,
  supplierName,
  file,
  path,
  onClose,
  onSuppliersChanged,
}: {
  db: SupabaseClient;
  suppliers: TeamSupplierOption[];
  /** The supplier printed on the list, as the reader saw it. */
  supplierName: string;
  file?: File;
  path?: string;
  onClose?: () => void;
  onSuppliersChanged?: () => void;
}) {
  const typedIn = useMemo(() => suppliers.filter((s) => !s.registered), [suppliers]);
  const guess = useMemo(() => matchSupplier(supplierName, suppliers), [supplierName, suppliers]);
  const [pick, setPick] = useState<string>(guess && !guess.registered ? guess.id : supplierName ? NEW : '');
  const [newName, setNewName] = useState(supplierName);
  const [chosen, setChosen] = useState<{ id: string; name: string } | null>(null);
  const [theFile, setTheFile] = useState<File | null>(file ?? null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setMsg(null);
    try {
      let s: { id: string; name: string };
      if (pick === NEW) {
        const name = newName.trim();
        s = { id: await teamAddSupplier(db, name), name };
        onSuppliersChanged?.();
      } else {
        const x = typedIn.find((t) => t.id === pick);
        if (!x) throw new Error('Pick the supplier this price list is from.');
        s = x;
      }
      if (!theFile) {
        if (!path) throw new Error('The file is missing. Upload it again.');
        setTheFile(await supplierFile(db, path));
      }
      setChosen(s);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (chosen && theFile)
    return (
      <div className="price-from-file">
        <TeamPriceListUpload db={db} supplier={chosen} initialFile={theFile} onSaved={async () => undefined} />
        {onClose && (
          <button className="ghost small" onClick={onClose}>
            Close
          </button>
        )}
      </div>
    );

  return (
    <div className="price-from-file">
      <div className="banner warn small">
        This file is a price list{supplierName ? ` from ${supplierName}` : ''}, not a datasheet. Its panel, inverter and battery prices can be read instead: each
        line is matched to the products in the list, and you check them before anything is saved.
      </div>
      {guess?.registered && (
        <div className="banner fail small">
          {guess.name} has its own account and keeps its own price list in the app. Ask them to upload it on their Price list tab.
        </div>
      )}
      <div className="supplier-fields">
        <label>
          Supplier the list is from
          <select value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose…</option>
            <option value={NEW}>Add a new supplier…</option>
            {typedIn.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {pick === NEW && (
          <label>
            New supplier's company name
            <input value={newName} maxLength={120} onChange={(e) => setNewName(e.target.value)} />
          </label>
        )}
      </div>
      {msg && <div className="banner fail small">{msg}</div>}
      <div className="row">
        <button className="primary" disabled={busy || !pick || (pick === NEW && newName.trim().length < 3)} onClick={() => void start()}>
          {busy ? 'Opening…' : 'Read its prices'}
        </button>
        {onClose && (
          <button className="ghost" disabled={busy} onClick={onClose}>
            Not now
          </button>
        )}
      </div>
    </div>
  );
}
