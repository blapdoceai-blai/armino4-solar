import { exportCreditDefault, OTHER_UTILITY_ID, regionOf, utilitiesForRegion, utilityOf, utilityAssumptions, utilityOutsideRegion, utilityShort, type Assumptions } from '@armino4/solar-engine';
import { More } from './More';
import { Select } from './Select';

/**
 * The client's electric utility (2026-12-07): Meralco, another private utility, or an electric
 * cooperative. Picking one fills the rate, export credit and fixed charges with its dated defaults;
 * all stay editable, and scanning the client's bill replaces the rate.
 */
export function UtilityPicker({ a, region, onChange }: { a: Assumptions; region?: string; onChange: (patch: Partial<Assumptions>) => void }) {
  const u = utilityOf(a);
  const list = utilitiesForRegion(region);
  const credit = exportCreditDefault(u);
  const outside = utilityOutsideRegion(a, region);
  return (
    <>
      <label>
        Electric utility
        <Select aria-label="Electric utility" value={u.id} onChange={(e) => onChange(utilityAssumptions(e.target.value, a.utilityName))}>
          {list.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </Select>
        <More>
          Default rate ₱{u.ratePhpPerKwh.toFixed(2)}/kWh as of {u.rateDate} ({u.rateSource}). Picking it also sets the net-metering credit
          {credit.estimated ? ', estimated until you read it off the bill,' : ''} and the fixed charges. Scanning the client's bill gives the real rate.
        </More>
      </label>
      {u.id === OTHER_UTILITY_ID && (
        <label>
          Utility or cooperative name
          <input
            aria-label="Utility or cooperative name"
            placeholder="e.g. CEBECO II, BATELEC I, MORE Power"
            value={a.utilityName ?? ''}
            onChange={(e) => onChange({ utilityName: e.target.value })}
          />
          <small>Shown on the quote, proposal and drawings ("sent to {utilityShort(a)}").</small>
        </label>
      )}
      {outside && (
        <p className="note warn full" role="status">
          {u.short} does not serve {regionOf(region)?.name ?? region}. Pick the client's utility or electric cooperative (it is printed at the top of their bill).
        </p>
      )}
    </>
  );
}
