import { peso } from '../format';
import { ageText, headline, shortDay, type OldPrice } from '../old-prices';

/**
 * "Old supplier prices" warning on Sizing, Purchasing list and Quote (Billy 2026-12-04). Shows every
 * item whose price is older than the company's limit or past valid-until, and how to fix it.
 * For owner, engineer and sales only (App passes nothing for crew); never printed for the client.
 */
export function OldPricesCard({
  old,
  maxDays,
  goto,
  where,
}: {
  old: OldPrice[];
  maxDays: number;
  goto: (tab: 'bom' | 'suppliers' | 'company') => void;
  where: 'sizing' | 'bom' | 'quote';
}) {
  if (!old.length) return null;
  const many = old.length > 4;
  const list = (
    <ul className="old-price-list">
      {old.map((o) => (
        <li key={o.itemId}>
          <strong>{o.description}</strong>
          <span>
            {' '}
            · {o.supplier} {peso(o.unitPricePhp)} · <span className="old-price-age">{ageText(o)}</span>
          </span>
          {o.options.length > 0 && where !== 'bom' && <small className="muted"> · {o.options.join(', ')}</small>}
          {o.newer && (
            <div className="small">
              Newer price: {o.newer.supplier} {peso(o.newer.unitPricePhp)} on {shortDay(o.newer.priceDate)}
              {o.newer.unitPricePhp > o.unitPricePhp ? ' (higher, which is why the older, cheaper price was picked)' : ''}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
  return (
    <section className="banner warn old-prices">
      <strong>{headline(old, maxDays)}</strong>
      <p className="small">
        The {where === 'quote' ? 'quote' : 'totals'} may be too low if these suppliers have raised their prices. Check them before you send a quote.
      </p>
      {many ? (
        <details>
          <summary>Show the {old.length} items</summary>
          {list}
        </details>
      ) : (
        list
      )}
      <div className="small old-price-fix">
        <strong>How to fix:</strong>
        <ol>
          <li>
            Get the supplier's latest price list and put it on the Suppliers tab (Upload price list, or ask a registered supplier to update theirs). Every job
            then uses the new prices.{' '}
            <button className="link small" onClick={() => goto('suppliers')}>
              Open Suppliers
            </button>
          </li>
          <li>
            For this job only: type today's price in the Unit price box on the Purchasing list, then Save. The quote uses your price and this warning goes away
            for that item.{' '}
            {where !== 'bom' && (
              <button className="link small" onClick={() => goto('bom')}>
                Open Purchasing list
              </button>
            )}
          </li>
          <li>
            The {maxDays}-day limit is set on the Company tab under Quote defaults.{' '}
            <button className="link small" onClick={() => goto('company')}>
              Change it
            </button>
          </li>
        </ol>
      </div>
    </section>
  );
}
