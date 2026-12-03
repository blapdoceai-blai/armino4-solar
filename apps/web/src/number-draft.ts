/**
 * What a number box holds while someone is typing in it.
 *
 * A number box that only shows the saved value cannot be cleared: deleting the last digit gives an
 * empty box, which is not a number, so the saved value comes straight back and the next digit is
 * added to it ("4" -> backspace -> still "4" -> type 8 -> "48"). On a phone there is no way around
 * that (Billy, Dec 3 2026: "I cannot edit the number of panels"). So the box keeps its own text, and
 * only text that reads as an allowed number is passed on.
 */
export interface DraftRules {
  min?: number;
  max?: number;
  /** Whole numbers only (panel counts, months). */
  integer?: boolean;
}

/** The number the text stands for, or null while it is empty, half-typed or out of range. */
export function parseDraft(text: string, rules: DraftRules = {}): number | null {
  const t = text.trim().replace(',', '.');
  if (t === '' || !/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const v = Number(t);
  if (!Number.isFinite(v)) return null;
  if (rules.integer && !Number.isInteger(v)) return null;
  if (rules.min != null && v < rules.min) return null;
  if (rules.max != null && v > rules.max) return null;
  return v;
}

/** How a saved value is shown in the box. */
export function formatDraft(value: number): string {
  return Number.isFinite(value) ? String(value) : '';
}

/**
 * Whether the box should show the saved value again after it changed. It does when the value changed
 * somewhere else (a Reload, the site survey, a reset), and not when the change came from this text,
 * so "4." or "0.50" are not rewritten under the person's thumb.
 */
export function shouldResync(text: string, value: number, rules: DraftRules = {}): boolean {
  return parseDraft(text, rules) !== value;
}
