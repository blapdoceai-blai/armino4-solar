/**
 * "Type the datasheet values here (no file needed)": a panel, inverter or battery added by typing its datasheet
 * values, like typing prices on the price list. Used in the ARMINO4 team's "Add products from a datasheet" and
 * the supplier's "Add a product". The values get the same checks as a datasheet read before anything is saved.
 */
import { useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addTypedDatasheetProduct, readTyped, typedBlocking, typedFields, type TypedKind } from '../cloud/typedDatasheet';
import { SameDatasheetError, type DuplicateProduct } from '../cloud/suppliers';
import { SameFileNotice, SameModelNotice, useSameModel } from './DuplicateNotice';

const KINDS: { id: TypedKind; name: string }[] = [
  { id: 'panel', name: 'Solar panel' },
  { id: 'inverter', name: 'Inverter' },
  { id: 'battery', name: 'Battery' },
];

export function TypedDatasheet({
  db,
  team,
  folder,
  supplierId,
  disabled,
  onAdded,
  onAddPrice,
}: {
  db: SupabaseClient;
  /** The ARMINO4 team (shared product) or a supplier account (waits for the team). */
  team: boolean;
  /** Storage folder for the optional datasheet file: 'armino4' or the supplier's id. */
  folder: string;
  /** Team: the supplier picked above (who sells it). */
  supplierId?: string | null;
  disabled?: boolean;
  onAdded: (id: string, name: string) => void;
  /** Supplier: the product is already listed, add a price to it instead. */
  onAddPrice?: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TypedKind>('panel');
  const [values, setValues] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sameFile, setSameFile] = useState<DuplicateProduct[] | null>(null);

  const fields = useMemo(() => typedFields(kind), [kind]);
  const line = useMemo(() => readTyped(kind, values), [kind, values]);
  const blocking = typedBlocking(line);
  const notes = line.problems.filter((p) => p.level === 'check');
  const same = useSameModel(db, values.brand ?? '', values.model ?? '');
  const filled = fields.some((f) => f.key !== 'brand' && f.key !== 'model' && (values[f.key] ?? '').trim());
  const bad = new Set(blocking.map((p) => p.field));

  if (!open) {
    return (
      <p>
        <button className="primary small" disabled={disabled} onClick={() => setOpen(true)}>
          ✎ Type the datasheet values here (no file needed)
        </button>
      </p>
    );
  }

  const reset = () => {
    setValues({});
    setFile(null);
    setFileKey((k) => k + 1);
    setNote('');
    setChecked(false);
    setShown(false);
    setSameFile(null);
  };

  const add = async (allowSameFile: boolean) => {
    setShown(true);
    setMsg(null);
    setSameFile(null);
    if (blocking.length) {
      setMsg({ ok: false, text: `Fix the ${blocking.length} value${blocking.length > 1 ? 's' : ''} marked in red first.` });
      return;
    }
    setBusy(true);
    try {
      const name = `${line.brand} ${line.model}`;
      const id = await addTypedDatasheetProduct(db, { team, folder, supplierId: supplierId ?? null, line, file, note, checked, allowSameFile });
      reset();
      setMsg({
        ok: true,
        text: team
          ? `${name} added for every installer${checked ? ' with its values checked: ready for designs' : '. Designs show “specs not checked” until you check its values'}${file ? '.' : '. Upload its datasheet on the product when you have it.'}`
          : `${name} added. Our team checks the values${file ? ' against the datasheet' : ' (send the datasheet on the product when you have it)'} before installers can pick it. Then add your price in your Price list.`,
      });
      onAdded(id, name);
    } catch (e) {
      if (e instanceof SameDatasheetError) setSameFile(e.products);
      else setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="typed-prices typed-datasheet">
      <strong>Type the datasheet values</strong>
      <p className="small muted">
        Copy them from the datasheet or the nameplate, one box each. Boxes marked * are needed for the safety checks (string voltage on a cold morning, MPPT
        range, current per MPPT, battery voltage). We check them as you type: values that are missing, impossible or swapped are marked in red.
      </p>
      <label className="small">
        What is it?
        <select
          value={kind}
          disabled={busy}
          onChange={(e) => {
            setKind(e.target.value as TypedKind);
            setValues((v) => ({ brand: v.brand ?? '', model: v.model ?? '' }));
            setShown(false);
            setMsg(null);
          }}
        >
          {KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="typed-price-row">
        <legend className="small">{KINDS.find((k) => k.id === kind)!.name}</legend>
        {fields.map((f) => (
          <label key={f.key} className={`small typed-${f.key === 'model' || f.key === 'remarks' || f.key === 'compatibleBatteries' || f.key === 'inverterBrandsListed' ? 'model' : f.key}${shown && bad.has(f.key) ? ' typed-bad' : ''}`} title={f.help}>
            {f.label}
            {f.unit ? ` (${f.unit})` : ''}
            {f.required ? ' *' : ''}
            {f.options ? (
              <select value={values[f.key] ?? ''} disabled={busy} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}>
                <option value="">—</option>
                {f.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : (
              <input
                value={values[f.key] ?? ''}
                disabled={busy}
                autoComplete="off"
                inputMode={f.numeric ? 'decimal' : undefined}
                placeholder={f.example ? `e.g. ${f.example}` : ''}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              />
            )}
          </label>
        ))}
      </fieldset>
      {same && (
        <SameModelNotice
          same={same}
          action={!team && same.status === 'approved' && onAddPrice ? 'Add your price to it' : undefined}
          onAction={!team && same.status === 'approved' && onAddPrice ? () => onAddPrice(same.name) : undefined}
        />
      )}
      {(shown || filled) && blocking.length > 0 && (
        <div className={`banner ${shown ? 'fail' : 'warn'} small`}>
          {shown ? 'Fix these first:' : 'Still needed:'}
          <ul>
            {blocking.map((p, i) => (
              <li key={i}>{p.message}</li>
            ))}
          </ul>
        </div>
      )}
      {filled && notes.length > 0 && (
        <div className="banner warn small">
          Double-check (does not stop the save):
          <ul>
            {notes.map((p, i) => (
              <li key={i}>{p.message}</li>
            ))}
          </ul>
        </div>
      )}
      {filled && blocking.length === 0 && <div className="banner pass small">Every value passes the checks.</div>}
      <div className="supplier-fields">
        <label>
          Datasheet (PDF or photo, optional)
          <input
            key={fileKey}
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            disabled={busy}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setSameFile(null);
            }}
          />
        </label>
        {!team && (
          <label>
            Note for our team (optional)
            <input value={note} maxLength={200} disabled={busy} onChange={(e) => setNote(e.target.value)} placeholder="e.g. PH distributor, 12-year warranty" />
          </label>
        )}
      </div>
      {team && (
        <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={checked} disabled={busy || blocking.length > 0} onChange={(e) => setChecked(e.target.checked)} /> I copied these from
          the maker's datasheet: mark them checked (ready for designs at once)
        </label>
      )}
      {sameFile && <SameFileNotice products={sameFile} busy={busy} label="Add anyway" onAddAnyway={() => void add(true)} />}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'} small`}>{msg.text}</div>}
      <div className="row">
        <button className="primary small" disabled={busy || disabled || !!same} onClick={() => void add(false)}>
          {busy ? 'Saving…' : team ? 'Add product with these values' : 'Send for review'}
        </button>
        <button
          className="link small"
          disabled={busy}
          onClick={() => {
            reset();
            setMsg(null);
            setOpen(false);
          }}
        >
          Close
        </button>
      </div>
    </div>
  );
}
