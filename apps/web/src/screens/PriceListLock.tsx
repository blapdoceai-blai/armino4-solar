import { useState } from 'react';
import type { OptionView } from '../compute';
import { num, peso } from '../format';
import type { PriceListStatus, RoughRates } from '../cloud/price-list';
import { roughRange } from '../rough-price';
import { SOLO_QUOTES_PER_MONTH } from '../plan-limits';

interface Props {
  options: OptionView[];
  status: PriceListStatus;
  rates: RoughRates;
  clientName: string;
  /** Opens the list (counts 1 quote). Absent for roles that cannot open it. */
  onOpen?: () => Promise<void>;
  goto: (tab: 'billing') => void;
  /** 'card' on Sizing (summary above the options), 'screen' in place of the purchasing list and quote. */
  variant?: 'card' | 'screen';
}

const COUNT_TEXT: Record<string, string> = {
  plan: `This uses 1 of your ${SOLO_QUOTES_PER_MONTH} Solo quotes this month. Its quote is then free.`,
  trial: 'This uses 1 of your free trial quotes.',
  credit: 'This uses 1 of your prepaid quotes.',
  reissue: 'Free: this client was already opened or quoted.',
};

/**
 * Migration 77 (Billy 8 Dec 2026): the itemised purchasing list and prices for a client count as 1 quote.
 * Before that the installer sees the system size and a rough price range only. Opening it again for
 * this client, and issuing the quote, are free afterwards.
 */
export function PriceListLock({ options, status, rates, clientName, onOpen, goto, variant = 'screen' }: Props) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const refused = !status.wouldCountAs;
  const open = async () => {
    if (!onOpen) return;
    setBusy(true);
    setErr(null);
    try {
      await onOpen();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card price-lock">
      <h2>{variant === 'card' ? 'Price range (estimate)' : 'Purchasing list and prices are not open yet'}</h2>
      <p>
        Free: the system size, safety checks and a rough price range for {clientName || 'this client'}. The itemised purchasing list (every item, quantity and
        supplier price) and the quote open together and count as 1 quote. After that, opening it again and issuing the quote for this client are free.
      </p>
      {options.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Option</th>
                <th className="num">System size</th>
                <th className="num">Battery</th>
                <th className="num">Rough price range</th>
              </tr>
            </thead>
            <tbody>
              {options.map((o) => {
                const r = roughRange(o.option.production.kWp, o.option.batteryKwh, rates);
                return (
                  <tr key={o.option.label}>
                    <td>{o.option.label}</td>
                    <td className="num">{num(o.option.production.kWp, 2)} kWp</td>
                    <td className="num">{o.option.batteryKwh > 0 ? `${num(o.option.batteryKwh, 1)} kWh` : 'None'}</td>
                    <td className="num">{r ? `${peso(r.low)} – ${peso(r.high)}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="small">
        Estimate only, not a quote and not from supplier prices. {rates.own ? "Your company's rates" : 'ARMINO4 default rates'} (owner can change them in
        Company settings): {peso(rates.perKwpLow)}–{peso(rates.perKwpHigh)} per kWp of panels plus{' '}
        {peso(rates.perBatteryKwhLow)}–{peso(rates.perBatteryKwhHigh)} per kWh of battery, installed. Before opening, the options are sized without supplier
        prices, so the equipment picked for each option can change once the prices are in.
      </p>
      {onOpen ? (
        <div className="row">
          <button className="primary" disabled={busy || refused} onClick={open}>
            {busy ? 'Opening…' : 'Open purchasing list and prices'}
          </button>
          <span>{refused ? (status.reason ?? 'No quotes left.') : COUNT_TEXT[status.wouldCountAs!]}</span>
          {refused && (
            <button className="link" onClick={() => goto('billing')}>
              Plan &amp; billing
            </button>
          )}
        </div>
      ) : (
        <p>Ask the owner, an engineer or sales to open the purchasing list for this client.</p>
      )}
      {err && <div className="banner fail">{err}</div>}
    </section>
  );
}

/**
 * Billy 8 Dec 2026: once the free trial quotes are used (or the trial ended) and nothing is left, a client whose
 * list was never opened shows only the system size. No equipment, safety-check details, drawings, purchasing
 * list, prices or price range, so a quote cannot be typed by hand from the app.
 */
export function UpgradeCard({ options, status, clientName, onSolo = false, goto }: { options: OptionView[]; status: PriceListStatus; clientName: string; onSolo?: boolean; goto: (tab: 'billing') => void }) {
  return (
    <section className="card price-lock">
      <h2>{onSolo ? 'Buy an extra quote to see the full design' : 'Upgrade to see the full design'}</h2>
      <p>
        {status.reason ?? 'Your free quotes are used up.'} For {clientName || 'this client'} you can still see the system size. The equipment, safety checks,
        drawings, purchasing list, prices and quote open with a plan or a prepaid quote.
      </p>
      {options.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Option</th>
                <th className="num">System size</th>
                <th className="num">Battery</th>
              </tr>
            </thead>
            <tbody>
              {options.map((o) => (
                <tr key={o.option.label}>
                  <td>{o.option.label}</td>
                  <td className="num">{num(o.option.production.kWp, 2)} kWp</td>
                  <td className="num">{o.option.batteryKwh > 0 ? `${num(o.option.batteryKwh, 1)} kWh` : 'None'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="row">
        <button className="primary" onClick={() => goto('billing')}>
          {onSolo ? 'Buy extra quotes' : 'Upgrade to Solo'}
        </button>
        <span>
          {onSolo
            ? 'Extra quotes are ₱150 each, or wait for the 1st of the month. Team has no monthly limit.'
            : `Solo: ₱1,990 a month, ${SOLO_QUOTES_PER_MONTH} quotes a month. Or buy 1 quote for this client under Plan & billing.`}
        </span>
      </div>
    </section>
  );
}
