export interface QuoteInputs {
  equipmentPhp: number; // BOM total at cost
  markupPct: number; // on equipment
  laborPhp: number;
  permitsPhp: number;
  contingencyPct: number; // on (equipment + markup + labor + permits)
  /** Display/validity. */
  validityDays?: number;
  issuedOn?: string; // ISO date
}

export interface QuoteTotals {
  equipmentPhp: number;
  markupPhp: number;
  laborPhp: number;
  permitsPhp: number;
  subtotalPhp: number;
  contingencyPhp: number;
  totalPhp: number;
  validUntil?: string;
  /**
   * Doc 07 turnkey pricing (3 Dec 2026), when the quote uses it. The fields above are then filled for
   * the screens and job costing that read them: equipment = materials + extra BOS + structures;
   * labour = installation labour + hauling + mobilization + first-year maintenance + warranty reserve;
   * permits = PEE plans + LGU permit/CFEI + Meralco processing; markup = overhead + profit;
   * vatPhp = VAT; totalPhp = the selling price (incl. VAT).
   */
  vatPhp?: number;
  turnkey?: import('./pricing.js').TurnkeyPricing;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function quoteTotals(q: QuoteInputs): QuoteTotals {
  const markupPhp = q.equipmentPhp * q.markupPct;
  const subtotalPhp = q.equipmentPhp + markupPhp + q.laborPhp + q.permitsPhp;
  const contingencyPhp = subtotalPhp * q.contingencyPct;
  let validUntil: string | undefined;
  if (q.issuedOn && q.validityDays != null) {
    const d = new Date(q.issuedOn + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + q.validityDays);
    validUntil = d.toISOString().slice(0, 10);
  }
  return {
    equipmentPhp: round2(q.equipmentPhp),
    markupPhp: round2(markupPhp),
    laborPhp: round2(q.laborPhp),
    permitsPhp: round2(q.permitsPhp),
    subtotalPhp: round2(subtotalPhp),
    contingencyPhp: round2(contingencyPhp),
    totalPhp: round2(subtotalPhp + contingencyPhp),
    validUntil,
  };
}

/** Required on every drawing or permit output (project rule 3). */
export const PEE_DISCLAIMER = 'Prepared for review — must be signed and sealed by a licensed PEE before permit submission.';
