/**
 * "Check the client's own equipment" on Sizing (Billy 13 Dec 2026): the installer types the brand and model of the
 * panel, inverter and battery they can actually get; each is matched against the equipment the app knows (built-in,
 * supplier datasheets, and the company's own typed equipment), then the engine's checkOwnEquipment runs the design
 * with them.
 */
import { listedQueryTokens } from './listed-check';

export type OwnKind = 'panel' | 'inverter' | 'battery';

export interface Named {
  id: string;
  brand: string;
  model: string;
  specsUnverified?: boolean;
}

/** Letters and digits only, lower case: "SUN-12K-SG01LP1" -> "sun12ksg01lp1". */
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Brand + model as shown, without repeating the brand ("Deye Deye SUN-..." -> "Deye SUN-..."). */
export const equipmentName = (x: Named) => (x.model.toLowerCase().startsWith(x.brand.toLowerCase()) ? x.model : `${x.brand} ${x.model}`);

/**
 * The products whose brand + model hold every typed word (same word rules as "Is it already listed?"),
 * the closest first: the most of the model code typed, then the shortest name. At most `max`.
 */
export function matchEquipment<T extends Named>(query: string, list: T[], max = 6): T[] {
  const tokens = listedQueryTokens(query);
  if (!tokens.length) return [];
  const typed = squash(query);
  const scored = list
    .map((x) => ({ x, hay: squash(`${x.brand} ${x.model}`) }))
    .filter(({ hay }) => tokens.every((t) => hay.includes(t)))
    .map(({ x, hay }) => ({ x, exact: hay.includes(typed) ? 1 : 0, len: hay.length }));
  scored.sort((a, b) => b.exact - a.exact || a.len - b.len);
  return scored.slice(0, max).map((s) => s.x);
}

export const VERDICT_PILL: Record<'works' | 'changes' | 'confirm' | 'no', { cls: 'pass' | 'warn' | 'fail'; text: string }> = {
  works: { cls: 'pass', text: 'Works' },
  changes: { cls: 'warn', text: 'Works, with changes' },
  confirm: { cls: 'warn', text: 'Confirm first' },
  no: { cls: 'fail', text: 'Does not work' },
};
