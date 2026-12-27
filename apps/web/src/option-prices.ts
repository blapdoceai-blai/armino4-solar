/**
 * The quote price of each option, worked out exactly as the Quote tab and the quote PDF do
 * (engine optionTotals on the same terms), so the price beside each option name on Sizing
 * is the number the client sees on the quote (Billy 2026-12-06).
 */
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_PRICING, optionTotals, quoteOptionFromProject, unresolvedReds, type OptionLabel, type PricingTerms, type QuoteTotals } from '@armino4/solar-engine';
import type { Computed } from './compute';
import type { ProjectState, QuoteTermsInput } from './state';
import { companyTerms, effectiveTerms, type CompanyRates } from './quote-terms';
import { getPricingDefaults, getQuoteRates } from './cloud/api';

export const manilaToday = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

/** The company's quote rates (Company tab) and turnkey pricing defaults. Null until loaded; no cloud = app defaults. */
export function useCompanyQuoteRates(cloud?: { db: SupabaseClient; companyId: string }) {
  const [rates, setRates] = useState<CompanyRates | null>(null);
  const [companyPricing, setCompanyPricing] = useState<PricingTerms>(DEFAULT_PRICING);
  const [loaded, setLoaded] = useState(!cloud);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!cloud) return;
    let live = true;
    Promise.all([
      getQuoteRates(cloud.db, cloud.companyId).then((r) => live && setRates(r)).catch((e: Error) => live && setError(e.message)),
      getPricingDefaults(cloud.db, cloud.companyId).then((d) => live && setCompanyPricing(d.pricing)).catch(() => undefined),
    ]).finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [cloud?.db, cloud?.companyId]);
  return { rates, setRates, companyPricing, setCompanyPricing, loaded, error };
}

/**
 * The terms a quote for this client uses: its own terms, else the company's defaults; labour/permit
 * rates and turnkey pricing merged in; net metering follows the design's export mode.
 */
export function clientQuoteTerms(p: ProjectState, rates: CompanyRates | null, companyPricing: PricingTerms) {
  const base = companyTerms(rates);
  const t: QuoteTermsInput = p.quoteTerms ?? base;
  const nmOn = p.assumptions.exportMode === 'net-metering';
  const eff0 = effectiveTerms(t, rates, companyPricing);
  const eff = eff0.pricing ? { ...eff0, pricing: { ...eff0.pricing, netMetering: nmOn } } : eff0;
  return { base, t, eff, terms: { ...eff, issuedOn: manilaToday() } };
}

/**
 * Billy 2026-12-06 ("put with vat always"): the price beside each option name always includes 12% VAT,
 * even when the company is set to Non-VAT on the Company tab (the quote PDF then shows the Non-VAT total).
 * Only turnkey pricing has a tax step; the older markup method is left as quoted.
 */
export function withVat<T extends { pricing?: PricingTerms }>(terms: T): T {
  if (!terms.pricing) return terms;
  return { ...terms, pricing: { ...terms.pricing, taxMode: 'vat', vatPct: terms.pricing.vatPct > 0 ? terms.pricing.vatPct : 0.12 } };
}

export type MainKind = 'panels' | 'inverter' | 'battery';

/**
 * The panel, inverter or battery itself with no price. Brackets, lugs, bolts and cables sit in the same sections of
 * the purchasing list, but like on the Quote tab they don't hold back the price (Billy, 27 Dec 2026).
 */
export function unpricedMainLines(v: Computed['options'][number]): { kind: MainKind; itemId: string; description: string }[] {
  const kinds = new Map<string, MainKind>([
    [v.option.panel.id, 'panels'],
    [v.option.inverter.id, 'inverter'],
    [v.option.battery.id, 'battery'],
  ]);
  const seen = new Set<string>();
  return v.bom.lines.flatMap((l) => {
    const kind = kinds.get(l.itemId);
    if (!kind || seen.has(l.itemId) || l.qty <= 0 || l.unitPricePhp != null) return [];
    seen.add(l.itemId);
    return [{ kind, itemId: l.itemId, description: l.description }];
  });
}

/** Everything else on the purchasing list with no price: counted in one short line, listed only on the Purchasing list. */
export function unpricedSmallCount(v: Computed['options'][number]): number {
  const main = new Set([v.option.panel.id, v.option.inverter.id, v.option.battery.id]);
  return v.bom.lines.filter((l) => !main.has(l.itemId) && l.qty > 0 && l.unitPricePhp == null).length;
}

/** "panels and battery" */
export const kindList = (xs: { kind: MainKind }[]): string => xs.map((x) => x.kind).join(' and ');

export interface OptionQuoteRow {
  label: OptionLabel;
  kWp: number;
  totals: QuoteTotals;
  totalPhp: number;
  turnkey: QuoteTotals['turnkey'];
  saving: number;
  blocked: boolean;
  /** Total with VAT (withVat terms): what Sizing shows. Equals totalPhp for a VAT-registered company. */
  totalWithVatPhp: number;
  /** VAT inside totalWithVatPhp (0 = markup method, no tax step). */
  vatPhp: number;
  /** Panels, inverter or battery with no price: the total would be far too low, so don't show it. */
  unpricedMain: string[];
  /** The same items as BOM item ids, for "Add your price" (first one is focused on the Purchasing list). */
  unpricedMainIds: string[];
}

export function optionQuoteRows(p: ProjectState, c: Computed, terms: ReturnType<typeof clientQuoteTerms>['terms']): OptionQuoteRow[] {
  return c.options.map((v) => {
    const q = quoteOptionFromProject(
      { option: v.option, bom: v.bom, savings: v.savings },
      { designId: '', panel: v.option.panel, batteryName: v.option.battery.model, overrides: p.overrides },
    );
    const totals = optionTotals(q, terms);
    const vatTotals = optionTotals(q, withVat(terms));
    const main = unpricedMainLines(v);
    return {
      label: v.option.label,
      kWp: q.kWp,
      totals,
      totalPhp: totals.totalPhp,
      totalWithVatPhp: vatTotals.totalPhp,
      vatPhp: vatTotals.vatPhp ?? 0,
      turnkey: totals.turnkey,
      saving: v.savings.monthlySavingPhp,
      blocked: unresolvedReds(q).length > 0,
      unpricedMain: main.map((l) => l.description),
      unpricedMainIds: main.map((l) => l.itemId),
    };
  });
}
