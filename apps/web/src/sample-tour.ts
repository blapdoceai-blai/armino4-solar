/** The sample client's pages in the order a job runs, and when the sample opens by itself. */
import type { SetupFacts } from './onboarding';

export type SampleTab = 'setup' | 'sizing' | 'checks' | 'schematic' | 'drawings' | 'bom' | 'quote';

/** `show`: the part of the page worth seeing first; the page opens there instead of at its settings. */
export const SAMPLE_TOUR: { tab: SampleTab; title: string; hint: string; show?: string }[] = [
  { tab: 'sizing', title: 'System size', hint: 'A finished sample, sized from the electric bill. Prices are examples.', show: '.option.selected' },
  { tab: 'checks', title: 'Safety checks', hint: 'Checked for you. Red stops the quote, amber means confirm first.' },
  { tab: 'schematic', title: 'Schematic diagram', hint: 'Every breaker, fuse and wire size, ready to print.', show: '.schematic' },
  { tab: 'drawings', title: 'Permit drawings', hint: 'Seven sheets for a licensed PEE to review, sign and seal.', show: '.sheet-tabs' },
  { tab: 'bom', title: 'Purchasing list', hint: 'Every part to buy. Your own clients use real supplier prices.' },
  { tab: 'quote', title: 'Quote', hint: 'Your costs, margin and tax become the client’s price.', show: '#client-price' },
  { tab: 'setup', title: 'Where it starts', hint: 'It all came from an electric bill and two roofs.' },
];

export const nextTour = (view: string) => {
  const i = SAMPLE_TOUR.findIndex((s) => s.tab === view);
  return i < 0 ? null : (SAMPLE_TOUR[i + 1] ?? null);
};

const key = (companyId: string) => `armino4.sample.${companyId}`;

/** Opened once on this device already. When storage is blocked, count it as seen so it can't open every time. */
export function sampleSeen(companyId: string): boolean {
  try {
    return localStorage.getItem(key(companyId)) === '1';
  } catch {
    return true;
  }
}

export function markSampleSeen(companyId: string): void {
  try {
    localStorage.setItem(key(companyId), '1');
  } catch {
    /* private mode */
  }
}

/** The sample opens by itself the first time an owner whose company has no clients signs in. */
export const autoOpenSample = (isOwner: boolean, f: Pick<SetupFacts, 'clients'>, seen: boolean): boolean => isOwner && f.clients === 0 && !seen;
