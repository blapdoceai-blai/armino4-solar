import { DEFAULT_FINANCING_PLANS, FINANCING_AS_OF, financingRows, type FinancingPlan } from '@armino4/solar-engine';
import { peso } from '../format';
import { More } from '../More';
import { Select } from '../Select';

interface Props {
  plans: FinancingPlan[] | undefined;
  onChange: (plans: FinancingPlan[] | undefined) => void;
  /** Client price and monthly saving per option (from the price table). */
  options: { label: string; totalPhp: number; saving: number }[];
  selected: string;
}

const pctIn = (x: number) => Math.round(x * 10000) / 100;

/**
 * Ways to pay: each option's monthly payment under cash, bank loans and 0% card installment, next to its
 * monthly saving. Rates are assumptions the installer edits per quote (project rule 4); the quote PDF prints the same plans.
 */
export function FinancingCard({ plans, onChange, options, selected }: Props) {
  const list = plans ?? DEFAULT_FINANCING_PLANS;
  // A changed rate or term is no longer the bank's published offer, so its source changes too.
  const FIN = ['rate', 'rateBasis', 'termMonths', 'downPaymentPct', 'feePct'];
  const upd = (i: number, patch: Partial<FinancingPlan>) =>
    onChange(
      list.map((p, k) =>
        k === i ? { ...p, ...patch, ...(Object.keys(patch).some((x) => FIN.includes(x)) ? { source: `${p.name}: terms typed by the installer for this client` } : {}) } : p,
      ),
    );
  const on = list.filter((p) => p.enabled !== false);
  const table = options.map((o) => ({ ...o, rows: financingRows(o.totalPhp, o.saving, list) }));
  const add = () =>
    onChange([...list, { id: `plan${Date.now()}`, name: 'Other bank loan', kind: 'loan', rate: 0.08, rateBasis: 'annual', termMonths: 60, downPaymentPct: 0, enabled: true }]);

  return (
    <section className="card">
      <div className="row-between">
        <h2>Ways to pay</h2>
        <div className="row">
          <button className="ghost small" onClick={add}>
            Add a plan
          </button>
          {plans && (
            <button className="ghost small" onClick={() => onChange(undefined)}>
              Reset to bank offers ({FINANCING_AS_OF})
            </button>
          )}
        </div>
      </div>
      <More>
        Monthly payment per option next to its electric bill saving. A green number means the saving pays the whole instalment. Ticked plans print on the PDF quote.
      </More>
      <div className="table-wrap">
        <table className="quotes">
          <thead>
            <tr>
              <th>Option</th>
              <th className="num">Saving/month</th>
              {on.map((p) => (
                <th key={p.id} className="num">
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.map((o) => (
              <tr key={o.label} className={o.label === selected ? 'selected' : ''}>
                <td>{o.label}</td>
                <td className="num">{peso(o.saving)}</td>
                {o.rows.map((r) => (
                  <td key={r.planId} className="num" title={`Total paid ${peso(r.totalPaidPhp)}; interest and fees ${peso(r.costOfCreditPhp)}`}>
                    {r.termMonths === 0 ? (
                      <>{peso(r.downPaymentPhp)} once</>
                    ) : (
                      <span className={r.netMonthlyPhp <= 0 ? 'pass-text' : undefined}>
                        {r.downPaymentPhp > 0 ? `${peso(r.downPaymentPhp)} + ` : ''}
                        {peso(r.monthlyPaymentPhp)}/mo
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Rates and terms (edit for this client)</h3>
      <div className="table-wrap">
        <table className="quotes financing-plans">
          <thead>
            <tr>
              <th>Print</th>
              <th>Plan</th>
              <th>Rate</th>
              <th>Rate type</th>
              <th>Months</th>
              <th>Down payment</th>
              <th>Bank fees</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((p, i) => (
              <tr key={p.id}>
                <td>
                  <input type="checkbox" checked={p.enabled !== false} onChange={(e) => upd(i, { enabled: e.target.checked })} aria-label={`Print ${p.name}`} />
                </td>
                <td>
                  <input value={p.name} onChange={(e) => upd(i, { name: e.target.value })} />
                </td>
                {p.kind === 'cash' ? (
                  <td colSpan={5} className="muted small">
                    Full price upfront
                  </td>
                ) : (
                  <>
                    <td>
                      <div className="with-unit">
                        <input type="number" min={0} step={0.01} value={pctIn(p.rate)} onChange={(e) => upd(i, { rate: Math.max(0, parseFloat(e.target.value) || 0) / 100 })} />
                        <span>%</span>
                      </div>
                    </td>
                    <td>
                      <Select value={p.rateBasis} onChange={(e) => upd(i, { rateBasis: e.target.value as FinancingPlan['rateBasis'] })}>
                        <option value="annual">per year (amortised)</option>
                        <option value="addOnMonthly">per month add-on</option>
                      </Select>
                    </td>
                    <td>
                      <input type="number" min={1} max={360} step={1} value={p.termMonths} onChange={(e) => upd(i, { termMonths: Math.max(1, Math.round(parseFloat(e.target.value) || 1)) })} />
                    </td>
                    <td>
                      <div className="with-unit">
                        <input type="number" min={0} max={100} step={5} value={pctIn(p.downPaymentPct)} onChange={(e) => upd(i, { downPaymentPct: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)) / 100 })} />
                        <span>%</span>
                      </div>
                    </td>
                    <td>
                      <div className="with-unit">
                        <input type="number" min={0} max={50} step={0.5} value={pctIn(p.feePct ?? 0)} onChange={(e) => upd(i, { feePct: Math.min(50, Math.max(0, parseFloat(e.target.value) || 0)) / 100 })} />
                        <span>%</span>
                      </div>
                    </td>
                  </>
                )}
                <td>
                  {p.kind !== 'cash' && (
                    <button className="ghost small" onClick={() => onChange(list.filter((_, k) => k !== i))}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="muted small">
        {list
          .filter((p) => p.source && p.kind !== 'cash')
          .map((p) => (
            <li key={p.id}>
              <strong>{p.name}:</strong> {p.source}
            </li>
          ))}
      </ul>
      <More>
        "Per year" is a bank loan on the declining balance (housing and equity loans). "Per month add-on" is the flat rate PH personal loans and card instalments quote:
        payment = amount × (1 ÷ months + rate). Bank fees are added to the amount financed. Banks set the final rate on approval; the PDF says so.
      </More>
    </section>
  );
}
