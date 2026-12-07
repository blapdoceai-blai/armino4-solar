/**
 * "Client says the price is too high" (3 Dec 2026). The honest ways to bring a turnkey quote down, with
 * what each one costs the client or the installer, then a revised quote (Rev 2, 3 …) and a new proposal
 * link that replaces the old one:
 *   1. drop net metering (zero export): no Meralco processing and no 4th payment, but no export credit either;
 *   2. a cheaper option already designed (Good / Better), or a smaller battery on Sizing;
 *   3. a special discount, taken off before VAT (comes out of the installer's profit).
 * VAT is not a switch here: a VAT-registered installer must charge it; non-VAT is a Company tab setting.
 */
import type { PricingTerms, TurnkeyPricing } from '@armino4/solar-engine';
import { paybackYears } from '@armino4/solar-engine';
import { peso } from '../format';
import { NumberField } from '../NumberField';
import type { QuoteRow } from '../cloud/api';

export interface ReviseRow {
  label: string;
  totalPhp: number;
  saving: number;
  blocked: boolean;
  turnkey?: TurnkeyPricing;
}

interface Props {
  rows: ReviseRow[];
  selected: string;
  pricing: PricingTerms;
  netMetering: boolean;
  setNetMetering: (on: boolean) => void;
  setDiscount: (php: number) => void;
  selectOption: (label: string) => void;
  /** Newest first. */
  quotes: QuoteRow[];
  exportCreditPhpPerKwh: number;
  /** The client's utility, short name (2026-12-07); missing = Meralco. */
  utility?: string;
  gotoSizing: () => void;
  gotoCompany?: () => void;
}

const diff = (now: number, before: number) => (now < before ? `${peso(before - now)} less` : now > before ? `${peso(now - before)} more` : 'same');

export function ReviseCard(p: Props) {
  const sel = p.rows.find((r) => r.label === p.selected) ?? p.rows[0];
  const du = p.utility ?? 'Meralco';
  if (!sel) return null;
  const last = p.quotes[0];
  const nextRev = p.quotes.length + 1;
  const tk = sel.turnkey;
  const nmPart = tk?.categories.find((c) => c.key === 'netMetering');
  const vatMode = p.pricing.taxMode ?? (p.pricing.vatPct > 0 ? 'vat' : 'non-vat');
  const cheaper = p.rows.filter((r) => r.label !== sel.label && r.totalPhp < sel.totalPhp - 1);
  const pb = (r: ReviseRow) => paybackYears(r.totalPhp, r.saving);
  const discount = p.pricing.discountPhp ?? 0;

  return (
    <section className="card revise">
      <h2>Client says the price is too high?</h2>
      <p className="muted small">
        {last ? (
          <>
            Change what the client asked for below, then make the PDF again: it becomes <strong>Rev {nextRev}</strong>
            {last.quoteNo ? ` and says it replaces ${last.quoteNo}` : ''}. Send a new proposal link from it: the old link closes and points the client to the new
            one.
          </>
        ) : (
          'The honest ways to bring the price down. After you send a quote, making the PDF again issues Rev 2 and a new proposal link replaces the old one.'
        )}
      </p>
      {last && (
        <div className="revise-now">
          <div>
            <div className="muted small">Last quote{last.quoteNo ? ` (${last.quoteNo}, ${last.option})` : ''}</div>
            <strong>{peso(last.totalPhp)}</strong>
          </div>
          <div>
            <div className="muted small">Now · {sel.label}</div>
            <strong>{peso(sel.totalPhp)}</strong>
            <div className={`small ${sel.totalPhp < last.totalPhp ? 'pass-text' : 'muted'}`}>{diff(sel.totalPhp, last.totalPhp)}</div>
          </div>
          <div>
            <div className="muted small">Saves / payback</div>
            <strong>{peso(sel.saving)}/mo</strong>
            <div className="small muted">{pb(sel) != null ? `${pb(sel)} years` : 'n/a'}</div>
          </div>
        </div>
      )}

      <h3>1. Net metering</h3>
      <label className="check">
        <input type="checkbox" checked={p.netMetering} onChange={(e) => p.setNetMetering(e.target.checked)} /> Client will apply for {du} net metering (two-way
        meter, export credit)
      </label>
      <div className="muted small">
        {p.netMetering ? (
          <p>
            Included: {nmPart ? `"Net metering" ${peso(nmPart.amountPhp)} on the quote (PEE plans, LGU permit + CFEI, ${du} processing)` : 'the net-metering service'}{' '}
            and a 4th payment when {du} approves. Untick if the client does not want it: the system becomes zero export.
          </p>
        ) : (
          <p>
            Zero export: the {du} net-metering processing and the 4th payment are off the quote, and the savings no longer count an export credit
            (₱{p.exportCreditPhpPerKwh.toFixed(2)}/kWh), so the monthly saving drops and payback gets longer. <strong>Permits stay</strong>: PEE-signed plans
            and the LGU permit are still needed, and {du} must still be told about the system (DOE DC2026-08-0017, Aug 2026). Set the inverter to zero
            export with its CT or meter. Save the design before making the PDF.
          </p>
        )}
      </div>

      <h3>2. A cheaper system</h3>
      {cheaper.length ? (
        <div className="table-wrap">
          <table className="quotes">
            <thead>
              <tr>
                <th>Option</th>
                <th className="num">Price</th>
                <th className="num">Saves/month</th>
                <th className="num">Payback</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cheaper.map((r) => (
                <tr key={r.label}>
                  <td>
                    {r.label}
                    {r.blocked && <span className="pill fail">red checks</span>}
                  </td>
                  <td className="num">
                    {peso(r.totalPhp)} <span className="pass-text small">({peso(sel.totalPhp - r.totalPhp)} less)</span>
                  </td>
                  <td className="num">{peso(r.saving)}</td>
                  <td className="num">{pb(r) != null ? `${pb(r)} y` : 'n/a'}</td>
                  <td>
                    <button className="ghost small" onClick={() => p.selectOption(r.label)}>
                      Quote {r.label}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted small">No cheaper option is designed for this client yet.</p>
      )}
      <p className="muted small">
        The battery is usually the biggest line{tk?.categories.find((c) => c.key === 'battery') ? ` (${peso(tk.categories.find((c) => c.key === 'battery')!.amountPhp)} here)` : ''}. A
        smaller battery, or one fewer module, brings the price down the most while keeping the daytime savings.{' '}
        <button className="link" onClick={p.gotoSizing}>
          Change the battery on Sizing
        </button>
      </p>

      <h3>3. VAT and discount</h3>
      {vatMode === 'vat' ? (
        <div className="muted small">
          <p>
            <strong>VAT cannot be removed.</strong> You are set as VAT-registered, and a VAT-registered seller must charge {Math.round(p.pricing.vatPct * 100)}% VAT on
            the sale (NIRC Sec. 106). Taking the VAT line off would not make it go away: you would still owe it to BIR from your own margin. If you want to
            meet the client halfway, give a special discount instead: it comes off before VAT, so VAT is charged on the lower price, and the quote shows it
            as its own line.
          </p>
          <p>
            If your business is really not VAT-registered, change it once on the Company tab (Non-VAT, percentage tax){p.gotoCompany ? ' ' : '.'}
            {p.gotoCompany && (
              <button className="link" onClick={p.gotoCompany}>
                Open the Company tab
              </button>
            )}
          </p>
        </div>
      ) : (
        <p className="muted small">
          You are set as non-VAT: there is no VAT line on this quote already ({Math.round((p.pricing.percentageTaxPct ?? 0) * 1000) / 10}% percentage tax is built
          into the price).
        </p>
      )}
      <div className="grid4">
        <label>
          Special discount
          <div className="with-unit">
            <NumberField min={0} step={1000} value={discount} onChange={(v) => p.setDiscount(Math.max(0, v))} />
            <span>₱</span>
          </div>
        </label>
        {tk && discount > 0 && (
          <div>
            <div className="muted small">Your profit after the discount</div>
            <strong className={tk.profitPhp < 0 ? 'danger' : ''}>{peso(tk.profitPhp)}</strong>
          </div>
        )}
      </div>
    </section>
  );
}
