import { useEffect, useState } from 'react';
import { takeBomFocus } from '../bom-focus';
import type { BomLine, BomSection } from '@armino4/solar-engine';
import type { OptionView } from '../compute';
import { peso, peso2 } from '../format';
import type { ProjectState } from '../state';
import { printMaterialsList, printPricedMaterialsList } from '../materials-list';
import { More } from '../More';
import { Select } from '../Select';

interface Props {
  v: OptionView;
  set: (fn: (p: ProjectState) => ProjectState) => void;
  goto: (tab: 'checks') => void;
  clientName: string;
  companyName?: string;
  logoUrl?: string;
  /** Items whose supplier price is old or past valid-until (old-prices.ts): tagged on their row. */
  oldIds?: Set<string>;
}

const SECTIONS: { id: BomSection; name: string }[] = [
  { id: 'panels', name: 'Panels' },
  { id: 'inverter', name: 'Inverter' },
  { id: 'battery', name: 'Battery' },
  { id: 'mounting', name: 'Mounting' },
  { id: 'dc', name: 'DC cabling' },
  { id: 'protection', name: 'Protection' },
  { id: 'ac', name: 'AC side' },
  { id: 'earthing', name: 'Earthing' },
  { id: 'other', name: 'Other' },
];

export function BomScreen({ v, set, goto, clientName, companyName, logoUrl, oldIds }: Props) {
  const listInput = () => ({ lines: v.bom.lines, clientName, option: v.option.label, companyName, logoUrl, date: new Date().toISOString().slice(0, 10) });
  const label = v.option.label;
  const editKey = (l: BomLine) => `${label}:${l.itemId}`;

  const edit = (l: BomLine, patch: { qty?: number; unitPricePhp?: number | null }) => {
    if (l.source === 'manual' && l.itemId.startsWith('extra-')) {
      set((s) => ({
        ...s,
        bomExtra: { ...s.bomExtra, [label]: (s.bomExtra[label] ?? []).map((x) => (x.itemId === l.itemId ? { ...x, ...patch } : x)) },
      }));
      return;
    }
    set((s) => ({ ...s, bomEdits: { ...s.bomEdits, [editKey(l)]: { ...s.bomEdits[editKey(l)], ...patch } } }));
  };

  // Opened from "Add your price" on a Sizing card: put the cursor in that item's Unit price box.
  const [focused, setFocused] = useState<string | null>(null);
  useEffect(() => {
    const id = takeBomFocus();
    if (!id) return;
    setFocused(id);
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLInputElement>(`input[data-price-item="${CSS.escape(id)}"]`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus();
    });
  }, []);
  const focusedLine = focused ? v.bom.lines.find((l) => l.itemId === focused) : undefined;

  const reset = () =>
    set((s) => {
      const bomEdits = Object.fromEntries(Object.entries(s.bomEdits).filter(([k]) => !k.startsWith(`${label}:`)));
      const bomExtra = { ...s.bomExtra };
      delete bomExtra[label];
      return { ...s, bomEdits, bomExtra };
    });

  return (
    <div className="stack">
      {focusedLine && focusedLine.unitPricePhp == null && (
        <div className="banner warn">
          Type your price for <strong>{focusedLine.description}</strong> in its Unit price box below (₱ each, from your own supplier), then Save. {label}'s quote total
          then shows on Sizing and the Quote tab. The price is for this client only.
        </div>
      )}
      {v.blocked && (
        <div className="banner fail">
          This design has red safety checks. You can price it, but the quote stays blocked.{' '}
          <button className="link" onClick={() => goto('checks')}>
            See checks
          </button>
        </div>
      )}
      <section className="card">
        <div className="row-between">
          <h2>Purchasing list · {label}</h2>
          <div className="row">
            <button
              className="small"
              title="Items, quantities and suppliers for your purchasing staff. No prices."
              onClick={() => printMaterialsList(listInput())}
            >
              Print materials list (no prices)
            </button>
            <button
              className="small"
              title="Internal copy: quantities, unit prices, line totals, supplier and price date, subtotals and totals per supplier."
              onClick={() => printPricedMaterialsList(listInput())}
            >
              Print materials list (with prices)
            </button>
            <button className="ghost small" onClick={reset}>
              Reset to engine
            </button>
          </div>
        </div>
        <div className="totals">
          <div>
            <span className="muted">Priced total</span>
            <strong>{peso2(v.bom.totalPhp)}</strong>
          </div>
          {Object.entries(v.bom.bySupplier).map(([sup, t]) => (
            <div key={sup}>
              <span className="muted">{sup}</span>
              <strong>{peso(t)}</strong>
            </div>
          ))}
          <div>
            <span className="muted">Buy elsewhere (not priced)</span>
            <strong>{v.bom.unpricedLines.length} items</strong>
          </div>
        </div>
        <More>Every quantity and price can be changed. Prices carry their supplier and date; lines you changed are tagged “edited”. Set a quantity to 0 to drop a line.</More>
      </section>

      {SECTIONS.map((sec) => {
        const lines = v.bom.lines.filter((l) => l.section === sec.id);
        if (!lines.length) return null;
        return (
          <section className="card" key={sec.id}>
            <div className="row-between">
              <h3>{sec.name}</h3>
              <strong>{peso2(v.bom.sectionTotals[sec.id] ?? 0)}</strong>
            </div>
            <div className="table-wrap">
              <table className="bom">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Qty</th>
                    <th className="num">Unit price</th>
                    <th className="num">Line total</th>
                    <th>Supplier · date</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.itemId} className={[l.source === 'manual' ? 'edited' : '', l.itemId === focused && l.unitPricePhp == null ? 'needs-price' : ''].join(' ').trim()}>
                      <td>
                        {l.description}
                        {l.source === 'manual' && <span className="tag">edited</span>}
                        {l.note && <small className="note warn">{l.note}</small>}
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Quantity of ${l.description}`}
                          value={l.qty}
                          onChange={(e) => {
                            const q = parseFloat(e.target.value);
                            if (Number.isFinite(q) && q >= 0) edit(l, { qty: q });
                          }}
                        />
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          placeholder="—"
                          aria-label={`Unit price of ${l.description}`}
                          data-price-item={l.itemId}
                          value={l.unitPricePhp ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            if (raw === '') return edit(l, { unitPricePhp: null });
                            const x = parseFloat(raw);
                            if (Number.isFinite(x) && x >= 0) edit(l, { unitPricePhp: x });
                          }}
                        />
                      </td>
                      <td className="num">{l.unitPricePhp == null ? <span className="muted">—</span> : peso2(l.qty * l.unitPricePhp)}</td>
                      <td>
                        <small className="muted">
                          {l.supplier ?? 'buy elsewhere'}
                          {l.priceDate ? ` · ${l.priceDate}` : ''}
                        </small>
                        {oldIds?.has(l.itemId) && (
                          <span className="tag warn" title="This supplier price is older than your company's limit or past its valid-until date. Type today's price in Unit price, or upload the supplier's new list.">
                            old price
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <AddLine label={label} set={set} />
    </div>
  );
}

function AddLine({ label, set }: { label: string; set: Props['set'] }) {
  const [description, setDescription] = useState('');
  const [section, setSection] = useState<BomSection>('other');
  const [qty, setQty] = useState('1');
  const [price, setPrice] = useState('');
  const [supplier, setSupplier] = useState('');
  const q = parseFloat(qty);
  const ok = description.trim().length > 0 && Number.isFinite(q) && q > 0;
  return (
    <section className="card">
      <h3>Add a line</h3>
      <div className="add-line">
        <input placeholder="Description" value={description} onChange={(e) => setDescription(e.target.value)} aria-label="New line description" />
        <Select value={section} onChange={(e) => setSection(e.target.value as BomSection)} aria-label="Section">
          {SECTIONS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <input type="number" min={0} value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Quantity" />
        <input type="number" min={0} placeholder="Unit ₱ (blank = buy elsewhere)" value={price} onChange={(e) => setPrice(e.target.value)} aria-label="Unit price" />
        <input placeholder="Supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} aria-label="Supplier" />
        <button
          className="primary"
          disabled={!ok}
          onClick={() => {
            const pr = parseFloat(price);
            const line: BomLine = {
              itemId: `extra-${Date.now().toString(36)}`,
              description: description.trim(),
              section,
              qty: q,
              unitPricePhp: Number.isFinite(pr) ? pr : null,
              supplier: supplier.trim() || null,
              source: 'manual',
              priceDate: new Date().toISOString().slice(0, 10),
            };
            set((s) => ({ ...s, bomExtra: { ...s.bomExtra, [label]: [...(s.bomExtra[label] ?? []), line] } }));
            setDescription('');
            setPrice('');
            setQty('1');
          }}
        >
          Add
        </button>
      </div>
    </section>
  );
}
