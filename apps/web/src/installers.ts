/**
 * Installers tab (ARMINO4 team only): plan status and follow-up flags per installer company.
 * Pure functions so the rules are unit-tested; the data comes from list_installers (migration 72).
 */
import { regionOf } from '@armino4/solar-engine';
import type { PlanCode } from './cloud/billing';

export interface InstallerRow {
  companyId: string;
  companyName: string;
  region: string | null;
  createdAt: string;
  isTest: boolean;
  ownerEmail: string | null;
  plan: PlanCode;
  planUntil: string | null;
  trialUntil: string | null;
  trialQuotesLeft: number;
  quoteCredits: number;
  users: number;
  maxUsers: number | null;
  /** Latest of app use, sign-in and newest quote by anyone in the company (migration 73). */
  lastActive: string | null;
  clients: number;
  quotesThisMonth: number;
  quotesTotal: number;
  paidQuotesThisMonth: number;
  payments: number;
  paidPhp: number;
  lastPaidAt: string | null;
  paymentsWaiting: number;
}

/** Days before a trial or plan ends when the team should follow up. */
export const FOLLOW_UP_DAYS = 7;
/** No activity for this many days counts as gone quiet. */
export const QUIET_DAYS = 14;

const DAY = 86_400_000;
/** Whole days from now until `iso` (negative once past), rounded up so "ends later today" is 1. */
export const daysUntil = (iso: string, now: Date) => Math.ceil((new Date(iso).getTime() - now.getTime()) / DAY);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Region column: the region the owner picked on the Company tab, or 'Not set'. */
export function regionText(code: string | null): string {
  if (!code) return 'Not set';
  return regionOf(code)?.name ?? code;
}

export type PlanState = 'enterprise' | 'paid' | 'paid-ended' | 'trial' | 'trial-ended';

export function planState(r: Pick<InstallerRow, 'plan' | 'planUntil' | 'trialUntil'>, now: Date): PlanState {
  if (r.plan === 'enterprise' && !r.planUntil) return 'enterprise';
  if (r.plan !== 'trial') return r.planUntil && new Date(r.planUntil) > now ? 'paid' : 'paid-ended';
  return !r.trialUntil || new Date(r.trialUntil) > now ? 'trial' : 'trial-ended';
}

/** Short words for the Plan column. */
export function planText(r: InstallerRow, now: Date): string {
  const name: Record<PlanCode, string> = { trial: 'Free trial', solo: 'Solo', team: 'Team', enterprise: 'Enterprise' };
  switch (planState(r, now)) {
    case 'enterprise':
      return 'Enterprise (no end)';
    case 'paid':
      return `${name[r.plan]}, ${plural(daysUntil(r.planUntil!, now), 'day')} left`;
    case 'paid-ended':
      return `${name[r.plan]} ended`;
    case 'trial':
      return r.trialUntil ? `Free trial, ${plural(daysUntil(r.trialUntil, now), 'day')} left` : 'Free trial';
    case 'trial-ended':
      return 'Free trial ended';
  }
}

/** Reasons to contact this installer now, most urgent first. Empty when nothing needs doing. */
export function followUps(r: InstallerRow, now: Date): string[] {
  const out: string[] = [];
  if (r.paymentsWaiting > 0) out.push(`${plural(r.paymentsWaiting, 'payment')} waiting on the Payments tab`);
  const state = planState(r, now);
  const canQuote = r.quoteCredits > 0;
  if (state === 'trial') {
    const left = r.trialUntil ? daysUntil(r.trialUntil, now) : null;
    if (r.trialQuotesLeft === 0 && !canQuote) out.push('Free quotes used up');
    else if (left !== null && left <= FOLLOW_UP_DAYS) out.push(`Trial ends in ${plural(left, 'day')}`);
  } else if (state === 'trial-ended' && !canQuote) {
    out.push('Trial ended, no plan');
  } else if (state === 'paid') {
    const left = daysUntil(r.planUntil!, now);
    if (left <= FOLLOW_UP_DAYS) out.push(`Plan ends in ${plural(left, 'day')}`);
  } else if (state === 'paid-ended' && !canQuote) {
    out.push('Plan ended, not renewed');
  }
  if (r.lastActive) {
    const quiet = Math.floor((now.getTime() - new Date(r.lastActive).getTime()) / DAY);
    if (quiet >= QUIET_DAYS) out.push(`Not used for ${quiet} days`);
  } else {
    out.push('Never used the app');
  }
  return out;
}

export interface InstallerTotals {
  companies: number;
  paying: number;
  onTrial: number;
  needFollowUp: number;
  quotesThisMonth: number;
  paidPhp: number;
}

export function installerTotals(rows: InstallerRow[], now: Date): InstallerTotals {
  return {
    companies: rows.length,
    paying: rows.filter((r) => planState(r, now) === 'paid').length,
    onTrial: rows.filter((r) => planState(r, now) === 'trial').length,
    needFollowUp: rows.filter((r) => followUps(r, now).length > 0).length,
    quotesThisMonth: rows.reduce((s, r) => s + r.quotesThisMonth, 0),
    paidPhp: rows.reduce((s, r) => s + r.paidPhp, 0),
  };
}

/** Companies needing a follow-up first, then newest sign-up first. */
export function sortInstallers(rows: InstallerRow[], now: Date): InstallerRow[] {
  return [...rows].sort((a, b) => {
    const fa = followUps(a, now).length > 0 ? 0 : 1;
    const fb = followUps(b, now).length > 0 ? 0 : 1;
    return fa - fb || b.createdAt.localeCompare(a.createdAt);
  });
}
