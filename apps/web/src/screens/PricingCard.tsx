/**
 * Doc 07 turnkey pricing (3 Dec 2026): the company's pricing defaults (Company tab) and, on the Quote
 * tab, the contractor's build-up, profit panel, client price breakdown and payment milestones.
 * Contractor screens only: the client PDF and proposal show the selling price, categories and milestones.
 */
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_PRICING, MOBILIZATION_TIERS, clientPricing, type MobilizationTier, type PricingTerms, type TurnkeyPricing } from '@armino4/solar-engine';
import { peso, peso2 } from '../format';
import { NumberField } from '../NumberField';
import { savePricingDefaults } from '../cloud/api';
import { More } from '../More';
import { Select } from '../Select';

const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10); // Manila
const pc = (x: number) => Math.round(x * 10000) / 100; // fraction → % with 2 decimals
const pctTxt = (x: number) => `${Math.round(x * 1000) / 10}%`;

function Num({ label, value, onChange, unit, step = 1, disabled }: { label: string; value: number; onChange: (v: number) => void; unit: string; step?: number; disabled?: boolean }) {
  return (
    <label>
      {label}
      <div className="with-unit">
        <NumberField min={0} step={step} disabled={disabled} value={value} onChange={onChange} />
        <span>{unit}</span>
      </div>
    </label>
  );
}

const Pct = (p: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean; max?: number }) => (
  <Num label={p.label} value={pc(p.value)} onChange={(v) => p.onChange(Math.min(p.max ?? 100, v) / 100)} unit="%" step={0.5} disabled={p.disabled} />
);
const Php = (p: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean; step?: number }) => (
  <Num label={p.label} value={p.value} onChange={p.onChange} unit="₱" step={p.step ?? 1000} disabled={p.disabled} />
);

/** What the tax setting means, in plain words (Company tab), or which one this quote uses (Quote tab). */
export function TaxNote({ p, perQuote }: { p: PricingTerms; perQuote?: boolean }) {
  const mode = p.taxMode ?? (p.vatPct > 0 ? 'vat' : 'non-vat');
  if (perQuote)
    return (
      <p className="muted small">
        Tax:{' '}
        {mode === 'vat'
          ? `VAT-registered, ${pctTxt(p.vatPct)} VAT added to the price.`
          : `non-VAT, no VAT line; ${pctTxt(p.percentageTaxPct ?? 0)} percentage tax is built into the price.`}{' '}
        Set once for the company on the Company tab (it follows your BIR registration, not the client).
      </p>
    );
  return (
    <div className="muted small tax-note">
      <p>
        <strong>VAT-registered:</strong> the law makes you charge {pctTxt(p.vatPct > 0 ? p.vatPct : 0.12)} VAT on every sale (NIRC Sec. 106), so the quote shows
        a VAT line. You cannot drop it because a client asks: if you do, you still owe BIR the VAT out of your own pocket.
      </p>
      <p>
        <strong>Non-VAT:</strong> only if you are not VAT-registered (gross sales up to ₱3,000,000 a year). No VAT line on the quote; you pay {pctTxt(p.percentageTaxPct ?? 0.03)}{' '}
        percentage tax on gross sales instead (NIRC Sec. 116), which the app builds into the price so your margin stays the same. Set it to 0% only if you
        chose the 8% income-tax option, which replaces percentage tax. Confirm with your accountant.
      </p>
    </div>
  );
}

/** Every rate of the build-up. `perQuote` adds the mobilization tier and structures. */
export function PricingFields({ p, set, disabled, perQuote }: { p: PricingTerms; set: (p: PricingTerms) => void; disabled?: boolean; perQuote?: boolean }) {
  const u = (patch: Partial<PricingTerms>) => set({ ...p, ...patch });
  return (
    <>
      <h3>Costs</h3>
      <div className="grid4">
        {perQuote && (
          <label>
            Mobilization tier
            <Select value={p.mobilizationTier} disabled={disabled} onChange={(e) => u({ mobilizationTier: e.target.value as MobilizationTier })}>
              {MOBILIZATION_TIERS.map((m) => (
                <option key={m.tier} value={m.tier}>
                  {m.tier} {m.label} ({peso(p.mobilizationPhp[m.tier])})
                </option>
              ))}
            </Select>
          </label>
        )}
        {perQuote && <Php label="Structures (carport, raised frames)" value={p.structuresPhp} onChange={(v) => u({ structuresPhp: v })} disabled={disabled} />}
        <Pct label="Extra BOS not in the list (% of materials)" value={p.extraBosPct} onChange={(v) => u({ extraBosPct: v })} disabled={disabled} />
        <Num label="Installation labour" value={p.laborPerKwpPhp} onChange={(v) => u({ laborPerKwpPhp: v })} unit="₱/kWp" step={500} disabled={disabled} />
        <Php label="PEE plans, signing & sealing" value={p.peePlansPhp} onChange={(v) => u({ peePlansPhp: v })} disabled={disabled} />
        <Php label="LGU electrical permit + CFEI" value={p.lguPermitCfeiPhp} onChange={(v) => u({ lguPermitCfeiPhp: v })} disabled={disabled} />
        <Php label="Net-metering processing (Meralco or the utility)" value={p.meralcoNmPhp} onChange={(v) => u({ meralcoNmPhp: v })} disabled={disabled} />
        <Php label="Hauling, delivery, scaffolding" value={p.haulingPhp} onChange={(v) => u({ haulingPhp: v })} disabled={disabled} />
        {!perQuote &&
          MOBILIZATION_TIERS.map((m) => (
            <Php
              key={m.tier}
              label={`Mobilization ${m.tier} ${m.label}`}
              value={p.mobilizationPhp[m.tier]}
              onChange={(v) => u({ mobilizationPhp: { ...p.mobilizationPhp, [m.tier]: v } })}
              disabled={disabled}
            />
          ))}
        <Php label="First-year maintenance" value={p.firstYearMaintenancePhp} onChange={(v) => u({ firstYearMaintenancePhp: v })} disabled={disabled} />
        <Pct label="Warranty reserve (% of materials + labour)" value={p.warrantyReservePct} onChange={(v) => u({ warrantyReservePct: v })} disabled={disabled} />
        <Pct label="Contingency" value={p.contingencyPct} onChange={(v) => u({ contingencyPct: v })} disabled={disabled} />
      </div>
      <label className="check">
        <input type="checkbox" checked={p.firstYearMaintenanceFree} disabled={disabled} onChange={(e) => u({ firstYearMaintenanceFree: e.target.checked })} /> First-year maintenance is FREE to the client (still counted in cost)
      </label>
      <h3>Price</h3>
      <div className="grid4">
        <Pct label="Overhead (% of total cost)" value={p.overheadPct} onChange={(v) => u({ overheadPct: v })} disabled={disabled} />
        <Pct label="Profit margin (% of price before VAT)" value={p.marginPct} onChange={(v) => u({ marginPct: v })} disabled={disabled} max={90} />
        {!perQuote && (
          <label>
            Tax registration (BIR)
            <Select
              value={p.taxMode ?? (p.vatPct > 0 ? 'vat' : 'non-vat')}
              disabled={disabled}
              onChange={(e) =>
                u(
                  e.target.value === 'non-vat'
                    ? { taxMode: 'non-vat', percentageTaxPct: p.percentageTaxPct ?? 0.03 }
                    : { taxMode: 'vat', vatPct: p.vatPct > 0 ? p.vatPct : 0.12 },
                )
              }
            >
              <option value="vat">VAT-registered (adds VAT)</option>
              <option value="non-vat">Non-VAT (percentage tax)</option>
            </Select>
          </label>
        )}
        {!perQuote && (p.taxMode ?? (p.vatPct > 0 ? 'vat' : 'non-vat')) === 'vat' && (
          <Pct label="VAT" value={p.vatPct} onChange={(v) => u({ vatPct: v })} disabled={disabled} />
        )}
        {!perQuote && (p.taxMode ?? (p.vatPct > 0 ? 'vat' : 'non-vat')) === 'non-vat' && (
          <Pct
            label="Percentage tax (built into the price)"
            value={p.percentageTaxPct ?? 0.03}
            onChange={(v) => u({ percentageTaxPct: v })}
            disabled={disabled}
          />
        )}
        <Pct label="Maintenance plan from year 2 (% of price/yr)" value={p.maintenanceAnnualPct} onChange={(v) => u({ maintenanceAnnualPct: v })} disabled={disabled} />
      </div>
      <TaxNote p={p} perQuote={perQuote} />
      <h3>Payments</h3>
      <div className="grid4">
        <Php label="1. Deposit at signing" value={p.depositPhp} onChange={(v) => u({ depositPhp: v })} disabled={disabled} />
        <Pct label="2. Pre-installation (% of system price)" value={p.preInstallPct} onChange={(v) => u({ preInstallPct: v })} disabled={disabled} />
        <Pct label="3. Energized (% of net metering service)" value={p.energizedNmPct} onChange={(v) => u({ energizedNmPct: v })} disabled={disabled} />
      </div>
      {!perQuote && (
        <>
          <h3>Warnings and guarantee</h3>
          <div className="grid4">
            <Num
              label="Minimum margin"
              value={p.minMarginPct != null ? pc(p.minMarginPct) : 0}
              onChange={(v) => u({ minMarginPct: v > 0 ? Math.min(90, v) / 100 : undefined })}
              unit="%"
              step={0.5}
              disabled={disabled}
            />
            <Num
              label="Price per kWp from"
              value={p.pricePerKwpMinPhp ?? 0}
              onChange={(v) => u({ pricePerKwpMinPhp: v > 0 ? v : undefined })}
              unit="₱/kWp"
              step={1000}
              disabled={disabled}
            />
            <Num
              label="Price per kWp up to"
              value={p.pricePerKwpMaxPhp ?? 0}
              onChange={(v) => u({ pricePerKwpMaxPhp: v > 0 ? v : undefined })}
              unit="₱/kWp"
              step={1000}
              disabled={disabled}
            />
          </div>
        </>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={p.guarantee?.enabled === true}
          disabled={disabled}
          onChange={(e) => u({ guarantee: { days: p.guarantee?.days ?? 30, refundPctPerDay: p.guarantee?.refundPctPerDay ?? 0.001, enabled: e.target.checked } })}
        />{' '}
        Installation guarantee (must also be in the contract)
      </label>
      {p.guarantee?.enabled && (
        <div className="grid4">
          <Num label="Guaranteed days" value={p.guarantee.days} onChange={(v) => u({ guarantee: { ...p.guarantee!, days: Math.max(1, Math.round(v)) } })} unit="days" disabled={disabled} />
          <Num
            label="Refund per day of delay"
            value={pc(p.guarantee.refundPctPerDay)}
            onChange={(v) => u({ guarantee: { ...p.guarantee!, refundPctPerDay: Math.min(10, v) / 100 } })}
            unit="% of price"
            step={0.05}
            disabled={disabled}
          />
        </div>
      )}
    </>
  );
}

/** Company tab: the turnkey pricing every new quote starts from. */
export function PricingDefaultsCard({
  db,
  companyId,
  isOwner,
  start,
  onSaved,
}: {
  db: SupabaseClient;
  companyId: string;
  isOwner: boolean;
  start: { pricing: PricingTerms; updatedOn: string | null; set: boolean };
  onSaved: (p: PricingTerms) => void;
}) {
  const [p, setP] = useState(start.pricing);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setP(start.pricing), [start]);
  const changed = !start.set || JSON.stringify(p) !== JSON.stringify(start.pricing);
  const save = async () => {
    setMsg(null);
    try {
      if (!(await savePricingDefaults(db, companyId, p, today()))) throw new Error('Only the owner can change the pricing.');
      onSaved(p);
      setMsg({ ok: true, text: 'Saved. New quotes price with these; each quote can still change them.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <section className="card">
      <div className="row-between">
        <h2>Quote pricing build-up</h2>
        {isOwner && (
          <button className="ghost small" disabled={!changed} onClick={save}>
            Save pricing
          </button>
        )}
      </div>
      <More>
        Materials are your cost. The quote adds these costs, then overhead, then your margin (price before VAT = (cost + overhead) ÷ (1 − margin)), then VAT. Clients see
        only the selling price split into Inverter, Battery, Net metering, Mobilization, Solar &amp; installation and VAT.
        {start.set ? (start.updatedOn ? ` Last set ${start.updatedOn}.` : '') : ' Shown: starting placeholders, not market prices. Change them and save to make them yours.'}
      </More>
      <PricingFields p={p} set={setP} disabled={!isOwner} />
      <p className="muted small">
        <button className="link" disabled={!isOwner} onClick={() => setP(DEFAULT_PRICING)}>
          Reset to the placeholders
        </button>
      </p>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </section>
  );
}

/** Quote tab: build-up, profit panel, client breakdown and payments for the selected option. */
export function TurnkeyPanel({
  label,
  tk,
  pricing,
  workmanship,
  recent,
}: {
  label: string;
  tk: TurnkeyPricing;
  pricing: PricingTerms;
  workmanship?: string;
  /** ₱/kWp of the company's last 10 issued turnkey quotes. */
  recent: number[];
}) {
  const cp = clientPricing(tk, pricing, workmanship);
  const avg = recent.length ? recent.reduce((s, x) => s + x, 0) / recent.length : null;
  const pr = tk.profit;
  return (
    <>
      <section className="card">
        <h2>Profit · {label}</h2>
        <p className="muted small">Only you see this. The client PDF and proposal never show cost, overhead or margin.</p>
        <div className="grid4">
          <div>
            <div className="muted small">Gross profit (price before VAT − cost)</div>
            <strong>
              {peso(pr.grossProfitPhp)} · {pctTxt(pr.grossProfitPct)}
            </strong>
          </div>
          <div>
            <div className="muted small">Margin after overhead</div>
            <strong>
              {peso(pr.netProfitPhp)} · {pctTxt(pr.netProfitPct)}
            </strong>
          </div>
          <div>
            <div className="muted small">Price per kWp</div>
            <strong>{peso(pr.pricePerKwpPhp)}</strong>
            {pr.kwpRange && <span className={`pill ${pr.kwpRange === 'inside' ? 'pass' : 'warn'}`}>{pr.kwpRange} your range</span>}
          </div>
          <div>
            <div className="muted small">Price per kWh of battery</div>
            <strong>{pr.pricePerBatteryKwhPhp != null ? peso(pr.pricePerBatteryKwhPhp) : 'no battery'}</strong>
          </div>
        </div>
        <p className="muted small">
          {avg != null
            ? `Your last ${recent.length} issued quote${recent.length > 1 ? 's' : ''}: ${peso(avg)}/kWp on average (${peso(Math.min(...recent))} to ${peso(Math.max(...recent))}). This one is ${pr.pricePerKwpPhp >= avg ? peso(pr.pricePerKwpPhp - avg) + ' above' : peso(avg - pr.pricePerKwpPhp) + ' below'}.`
            : 'No issued quotes with this pricing yet to compare with.'}
        </p>
        {pr.warnings.map((w) => (
          <div key={w} className="banner warn">
            {w}
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Pricing build-up · {label}</h2>
        <div className="table-wrap">
          <table className="quotes">
            <thead>
              <tr>
                <th>Line</th>
                <th>Basis</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {tk.costLines
                .filter((l) => l.amountPhp !== 0 || l.key === 'materials')
                .map((l) => (
                  <tr key={l.key}>
                    <td>{l.label}</td>
                    <td className="muted small">{l.basis}</td>
                    <td className="num">{peso2(l.amountPhp)}</td>
                  </tr>
                ))}
              <tr>
                <td>
                  <strong>Total cost</strong>
                </td>
                <td />
                <td className="num">
                  <strong>{peso2(tk.totalCostPhp)}</strong>
                </td>
              </tr>
              <tr>
                <td>Overhead</td>
                <td className="muted small">{pctTxt(pricing.overheadPct)} of total cost</td>
                <td className="num">{peso2(tk.overheadPhp)}</td>
              </tr>
              <tr>
                <td>Profit margin</td>
                <td className="muted small">{pctTxt(pricing.marginPct)} of price before VAT{tk.discountPhp > 0 ? ', less the discount' : ''}</td>
                <td className="num">{peso2(tk.profitPhp)}</td>
              </tr>
              {tk.percentageTaxPhp > 0 && (
                <tr>
                  <td>Percentage tax (you pay BIR)</td>
                  <td className="muted small">{pctTxt(pricing.percentageTaxPct ?? 0)} of the price, built in (non-VAT)</td>
                  <td className="num">{peso2(tk.percentageTaxPhp)}</td>
                </tr>
              )}
              {tk.discountPhp > 0 && (
                <>
                  <tr>
                    <td>List price before VAT</td>
                    <td />
                    <td className="num">{peso2(tk.listPriceBeforeVatPhp)}</td>
                  </tr>
                  <tr>
                    <td>Special discount</td>
                    <td className="muted small">Comes out of your profit</td>
                    <td className="num">−{peso2(tk.discountPhp)}</td>
                  </tr>
                </>
              )}
              <tr>
                <td>{tk.taxMode === 'non-vat' ? 'Price' : 'Price before VAT'}</td>
                <td />
                <td className="num">{peso2(tk.priceBeforeVatPhp)}</td>
              </tr>
              {tk.taxMode !== 'non-vat' && (
                <tr>
                  <td>VAT</td>
                  <td className="muted small">{pctTxt(pricing.vatPct)} of price before VAT</td>
                  <td className="num">{peso2(tk.vatPhp)}</td>
                </tr>
              )}
              <tr>
                <td>
                  <strong>Selling price</strong>
                </td>
                <td />
                <td className="num">
                  <strong>{peso2(tk.sellingPricePhp)}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" id="client-price">
        <h2>What the client sees · {label}</h2>
        <div className="grid2">
          <div className="table-wrap">
            <table className="quotes" style={{ minWidth: 0 }}>
              <tbody>
                {cp.categories.map((c) => (
                  <tr key={c.key}>
                    <td>{c.label}</td>
                    <td className="num">{peso2(c.amountPhp)}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>Total price</strong>
                  </td>
                  <td className="num">
                    <strong>{peso2(cp.sellingPricePhp)}</strong>
                  </td>
                </tr>
                {cp.included.map((i) => (
                  <tr key={i.label}>
                    <td className="muted">{i.label}</td>
                    <td className="num">{i.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-wrap">
            <table className="quotes" style={{ minWidth: 0 }}>
              <tbody>
                {cp.milestones.map((m) => (
                  <tr key={m.no}>
                    <td>
                      {m.no}. {m.label}
                      <div className="muted small">{m.due}</div>
                    </td>
                    <td className="num">{peso2(m.amountPhp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={`small ${tk.cashFlow.ok ? 'muted' : 'danger'}`}>
              Cash flow: payments 1 + 2 = {peso(tk.cashFlow.paidBeforeInstallPhp)}; materials bought before installation = {peso(tk.cashFlow.neededPhp)}.{' '}
              {tk.cashFlow.ok ? 'Covered.' : tk.cashFlow.message}
            </p>
            <p className="muted small">Maintenance plan: {cp.maintenance.text}</p>
            {cp.guarantee && <p className="muted small">Guarantee: {cp.guarantee.text}</p>}
          </div>
        </div>
      </section>
    </>
  );
}
