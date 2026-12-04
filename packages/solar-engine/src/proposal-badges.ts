/**
 * Doc 08 §7 "Your system": one card per main item (panels, inverter, battery) with its warranty and the
 * badges the client sees: Tier 1, Verified compatible, PH warranty confirmed.
 *
 * A badge is only shown when dated data backs it. No data means no badge (never a guess):
 * - Tier 1: the panel brand is on the dated BloombergNEF list below. The catalog's own tier1 flag is
 *   not enough on its own (it came from older lists; TCL was flagged but is not on the Q4 2026 list).
 * - Verified compatible: the design's BATTERY_COMPAT check passed, i.e. the battery is on the inverter's
 *   compatibility list confirmed in writing. A battery datasheet that only names the inverter brand
 *   (check = warn) or an engineer's override does not count.
 * - PH warranty confirmed: PH_WARRANTY says 'yes' for the brand (a dated check by the ARMINO4 team).
 */
import { phWarrantyOf } from './catalog/ph-warranty.js';
import { clientText } from './quote-doc.js';
import type { PhWarranty } from './project.js';

/**
 * BloombergNEF "PV Module Maker Tier 1 List", Q4 2026 (document dated 18 Nov 2026). BNEF's list is paid;
 * read from public reports of it on 4 Dec 2026 (vicoexport.com Q4 2026 table, published 2 Dec 2026).
 * Only brands that were looked up are here: a brand missing from this list gets no badge, it is not
 * a claim that the brand is not Tier 1. Not found on 4 Dec 2026: TCL / TCL Zhonghuan, DAH Solar,
 * IAN Solar, Seraphim. Replace this list (with its date) every quarter.
 */
export const TIER1_LIST = {
  name: 'BloombergNEF Tier 1 PV module makers',
  edition: 'Q4 2026',
  listDate: '2026-11-18',
  checkedOn: '2026-12-04',
  /** Lower-case brand names and the names the list uses for them. */
  brands: {
    jinko: 'Jinko Solar',
    jinkosolar: 'Jinko Solar',
    'jinko solar': 'Jinko Solar',
    longi: 'LONGi',
    'trina solar': 'Trina Solar',
    trina: 'Trina Solar',
    trinasolar: 'Trina Solar',
    'ja solar': 'JA Solar',
    astronergy: 'Chint / Astronergy',
    chint: 'Chint / Astronergy',
    'canadian solar': 'Canadian Solar',
    aiko: 'AIKO Solar',
    'aiko solar': 'AIKO Solar',
    'ae solar': 'AESolar',
    aesolar: 'AESolar',
    suntech: 'Suntech',
  } as Record<string, string>,
} as const;

/** The list's name for this brand, or null when the brand was not found on it. */
export function tier1ListName(brand: string): string | null {
  return TIER1_LIST.brands[brand.trim().toLowerCase().replace(/\s+/g, ' ')] ?? null;
}

export type BadgeKey = 'tier1' | 'compatible' | 'ph-warranty';
export interface EquipmentBadge {
  key: BadgeKey;
  label: string;
  /** One plain sentence on what backs it, with its date. */
  detail: string;
}

export interface EquipmentCard {
  item: 'panels' | 'inverter' | 'battery';
  title: string;
  /** Client-facing name (no supplier notes). */
  name: string;
  qty: number;
  /** "620 W each, 14.88 kWp in total" etc. */
  size: string;
  /** Product / performance warranty, or the installer's wording, or "Per manufacturer's warranty". */
  warranty: string;
  badges: EquipmentBadge[];
}

export interface EquipmentFacts {
  panel?: { brand: string; model: string; watts: number; productWarrantyYears?: number; performanceWarrantyYears?: number } | null;
  panels: number;
  kWp: number;
  inverter?: { brand: string; model: string; acKw?: number; warrantyYears?: number } | null;
  battery?: { brand: string; model: string; kwh?: number; warrantyYears?: number } | null;
  batteryCount: number;
  batteryKwh: number;
  /** The design's saved checks (code + status + whether an engineer overrode a fail). */
  checks: { code?: string; status: string; override?: unknown }[];
  /** The quote's warranty rows (installer's wording), by label: Solar panels / Inverter / Battery. */
  warranties?: { label: string; value: string }[];
}

const MANUF = "Per manufacturer's warranty";
const yrs = (n: number) => `${n} year${n === 1 ? '' : 's'}`;
const longDate = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function warrantyText(datasheet: string | null, installer: string | undefined): string {
  if (datasheet) return datasheet;
  const t = installer?.trim();
  return t && t !== MANUF ? t : MANUF;
}

function phBadge(brand: string, phWarranty: (brand: string) => PhWarranty): EquipmentBadge[] {
  return phWarranty(brand) === 'yes'
    ? [{ key: 'ph-warranty', label: 'PH warranty confirmed', detail: `${brand} warranty claims are handled in the Philippines (local office or distributor), confirmed by our team.` }]
    : [];
}

export function equipmentCards(f: EquipmentFacts, phWarranty: (brand: string) => PhWarranty = phWarrantyOf): EquipmentCard[] {
  const installer = (label: string) => f.warranties?.find((r) => r.label === label)?.value;
  const cards: EquipmentCard[] = [];

  if (f.panel && f.panels > 0) {
    const p = f.panel;
    const badges: EquipmentBadge[] = [];
    const listed = tier1ListName(p.brand);
    if (listed)
      badges.push({
        key: 'tier1',
        label: 'Tier 1',
        detail: `${listed} is on the ${TIER1_LIST.name} list, ${TIER1_LIST.edition} (dated ${longDate(TIER1_LIST.listDate)}; checked ${longDate(TIER1_LIST.checkedOn)}).`,
      });
    badges.push(...phBadge(p.brand, phWarranty));
    const ds = [p.productWarrantyYears && `${yrs(p.productWarrantyYears)} product`, p.performanceWarrantyYears && `${yrs(p.performanceWarrantyYears)} performance`].filter(Boolean).join(' / ');
    cards.push({
      item: 'panels',
      title: 'Solar panels',
      name: clientText(p.model),
      qty: f.panels,
      size: `${p.watts} W each, ${f.kWp.toFixed(2)} kWp in total`,
      warranty: warrantyText(ds || null, installer('Solar panels')),
      badges,
    });
  }

  const compat = f.checks.find((c) => c.code === 'BATTERY_COMPAT');
  // Written confirmation only: a passed check. An override of a failed one is an engineer's call, not a confirmation.
  const verified = !!compat && compat.status === 'pass' && !compat.override;

  if (f.inverter) {
    const v = f.inverter;
    cards.push({
      item: 'inverter',
      title: 'Inverter',
      name: clientText(v.model),
      qty: 1,
      size: v.acKw ? `${v.acKw} kW` : '',
      warranty: warrantyText(v.warrantyYears ? `${yrs(v.warrantyYears)} product` : null, installer('Inverter')),
      badges: phBadge(v.brand, phWarranty),
    });
  }

  if (f.battery && f.batteryCount > 0) {
    const b = f.battery;
    const badges: EquipmentBadge[] = [];
    if (verified && f.inverter)
      badges.push({
        key: 'compatible',
        label: 'Verified compatible',
        detail: `Confirmed in writing to work with the ${clientText(f.inverter.model)}.`,
      });
    badges.push(...phBadge(b.brand, phWarranty));
    cards.push({
      item: 'battery',
      title: 'Battery',
      name: clientText(b.model),
      qty: f.batteryCount,
      size: `${f.batteryKwh.toFixed(1)} kWh in total`,
      warranty: warrantyText(b.warrantyYears ? `${yrs(b.warrantyYears)} product` : null, installer('Battery')),
      badges,
    });
  }
  return cards;
}
