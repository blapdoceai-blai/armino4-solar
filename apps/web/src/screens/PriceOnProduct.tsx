/**
 * ARMINO4 team, Equipment tab card: add a shared supplier price to one product (Billy, 2026-12-18: IAN Solar
 * IAN660-144BCDG "Hidden: no price"). Same save as the team's price list upload (team_save_supplier_price,
 * migration 61), so it works for suppliers typed in by the team (no supplier account); a supplier with an account
 * keeps its own prices. A saved price that isn't out of stock shows a "Hidden: no price" product again (migration 84).
 */
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { adminSuppliers, manilaToday, priceProblem, teamAddSupplier, teamSaveSupplierPrice, type Stock } from '../cloud/suppliers';
import { Select } from '../Select';

const NEW = '__new__';

export function PriceOnProduct({ db, itemId, onSaved, onClose }: { db: SupabaseClient; itemId: string; onSaved: () => void; onClose: () => void }) {
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[] | null>(null);
  const [supplier, setSupplier] = useState('');
  const [newName, setNewName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [price, setPrice] = useState('');
  const [vat, setVat] = useState<'' | 'yes' | 'no'>('');
  const [stock, setStock] = useState<Stock>('in_stock');
  const [priceDate, setPriceDate] = useState(manilaToday());
  const [validUntil, setValidUntil] = useState('');
  const [minQty, setMinQty] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    adminSuppliers(db).then(
      // Suppliers with an account keep their own price lists; the team prices only typed-in ones.
      (rows) => setSuppliers(rows.filter((s) => !s.registeredAt).map((s) => ({ id: s.id, name: s.name })).sort((a, b) => a.name.localeCompare(b.name))),
      (e: Error) => {
        setSuppliers([]);
        setMsg({ ok: false, text: e.message });
      },
    );
  }, [db]);

  const save = async () => {
    setMsg(null);
    const input = {
      itemId,
      forCompanyId: null,
      price: Number(price.replace(/[₱,\s]/g, '')),
      vatIncluded: vat === 'yes',
      minQty: minQty.trim() ? Number(minQty) : null,
      stock,
      priceDate,
      validUntil: validUntil || null,
      description: '',
    };
    const bad = !supplier ? 'Pick the supplier.' : supplier === NEW && newName.trim().length < 2 ? "Type the new supplier's name." : !vat ? 'Say whether the price includes 12% VAT.' : priceProblem(input);
    if (bad) {
      setMsg({ ok: false, text: bad });
      return;
    }
    setBusy(true);
    try {
      const supplierId = supplier === NEW ? await teamAddSupplier(db, newName.trim(), newAddress.trim(), '', '') : supplier;
      await teamSaveSupplierPrice(db, supplierId, input);
      setMsg({ ok: true, text: `Price saved.${stock === 'out_of_stock' ? ' Out of stock, so it stays hidden.' : ' Installers see it in their next designs and quotes.'}` });
      onSaved();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="typed-prices typed-datasheet">
      <strong>Add a price</strong>
      <fieldset className="typed-price-row">
        <legend className="small">Supplier price for one piece</legend>
        <label className="small typed-model">
          Supplier *
          <Select value={supplier} disabled={busy || !suppliers} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">{suppliers ? '—' : 'Loading…'}</option>
            {suppliers?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value={NEW}>+ New supplier…</option>
          </Select>
        </label>
        {supplier === NEW && (
          <>
            <label className="small typed-model">
              New supplier's name *
              <input value={newName} maxLength={120} disabled={busy} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. IAN Solar" />
            </label>
            <label className="small typed-model">
              Address
              <input value={newAddress} maxLength={300} disabled={busy} onChange={(e) => setNewAddress(e.target.value)} />
            </label>
          </>
        )}
        <label className="small">
          Unit price (₱) *
          <input value={price} inputMode="decimal" disabled={busy} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. 6500" />
        </label>
        <label className="small">
          Includes 12% VAT? *
          <Select value={vat} disabled={busy} onChange={(e) => setVat(e.target.value as '' | 'yes' | 'no')}>
            <option value="">—</option>
            <option value="yes">Yes – includes 12% VAT</option>
            <option value="no">No – 12% VAT will be added</option>
          </Select>
        </label>
        <label className="small">
          Stock
          <Select value={stock} disabled={busy} onChange={(e) => setStock(e.target.value as Stock)}>
            <option value="in_stock">In stock</option>
            <option value="low">Low stock</option>
            <option value="on_order">On order</option>
            <option value="out_of_stock">Out of stock</option>
          </Select>
        </label>
        <label className="small">
          Price date *
          <input type="date" value={priceDate} max={manilaToday()} disabled={busy} onChange={(e) => setPriceDate(e.target.value)} />
        </label>
        <label className="small">
          Valid until
          <input type="date" value={validUntil} disabled={busy} onChange={(e) => setValidUntil(e.target.value)} />
        </label>
        <label className="small">
          Minimum order (pcs)
          <input value={minQty} inputMode="numeric" disabled={busy} onChange={(e) => setMinQty(e.target.value)} />
        </label>
      </fieldset>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'} small`}>{msg.text}</div>}
      <div className="row">
        <button className="primary small" disabled={busy || !suppliers} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save price'}
        </button>
        <button className="link small" disabled={busy} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
