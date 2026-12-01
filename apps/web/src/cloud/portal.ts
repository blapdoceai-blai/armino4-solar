/** Client portal: the client's page calls the `portal` function by token; staff manage the link through the table (RLS). */
import type { SupabaseClient } from '@supabase/supabase-js';
import { newPortalToken, type PortalData, type PortalSummary, type PortalTicket } from '../portal/view';
import { shrinkPhoto } from './installation';

async function call<T>(db: SupabaseClient, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.functions.invoke('portal', { body });
  if (error) {
    let msg = error.message;
    try {
      const b = await (error as { context?: Response }).context?.json();
      if (b?.error) msg = b.error as string;
    } catch {
      /* keep the generic message */
    }
    if (/Failed to send a request|not found/i.test(msg) && !/link|report/i.test(msg)) msg = `${msg}. Is the "portal" function deployed (Verify JWT off)?`;
    throw new Error(msg);
  }
  return data as T;
}

export const viewPortal = (db: SupabaseClient, token: string) => call<PortalData>(db, { action: 'view', token });

export const reportProblem = (
  db: SupabaseClient,
  token: string,
  r: { category: string; title: string; description: string; name: string; contact: string; urgent: boolean },
) => call<{ ticket: PortalTicket }>(db, { action: 'report', token, ...r });

const dataUrl = (blob: Blob) =>
  new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(new Error('Could not read the photo'));
    fr.readAsDataURL(blob);
  });

/** Phone photos are shrunk to 1600 px JPEG first, so they upload quickly on mobile data. */
export async function sendPhoto(db: SupabaseClient, token: string, ticketId: string, file: File, caption: string): Promise<void> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name)) throw new Error(`${file.name} is not a photo`);
  const blob = await shrinkPhoto(file, 1600, 0.8);
  if (blob.size > 5 * 1024 * 1024) throw new Error(`${file.name} is larger than 5 MB. Take the photo again at a smaller size.`);
  await call(db, { action: 'photo', token, ticket_id: ticketId, image: await dataUrl(blob), caption });
}

// ---------------------------------------------------------------- staff side

export interface PortalLink {
  id: string;
  token: string;
  enabled: boolean;
  allowTickets: boolean;
  summary: unknown;
  monitoringApp: string | null;
  monitoringUrl: string | null;
  supportContact: string | null;
  welcomeNote: string | null;
  firstViewedAt: string | null;
  lastViewedAt: string | null;
  viewCount: number;
}

export const PORTAL_NOT_SET_UP = 'The client portal is not set up yet: run migration 30 (client portal) in the Supabase SQL Editor.';
const missing = (msg: string) => /client_portals/.test(msg) && /does not exist|schema cache/.test(msg);
const COLS = 'id, token, enabled, allow_tickets, summary, monitoring_app, monitoring_url, support_contact, welcome_note, first_viewed_at, last_viewed_at, view_count';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toLink = (x: any): PortalLink => ({
  id: x.id,
  token: x.token,
  enabled: x.enabled,
  allowTickets: x.allow_tickets,
  summary: x.summary,
  monitoringApp: x.monitoring_app,
  monitoringUrl: x.monitoring_url,
  supportContact: x.support_contact,
  welcomeNote: x.welcome_note,
  firstViewedAt: x.first_viewed_at,
  lastViewedAt: x.last_viewed_at,
  viewCount: x.view_count,
});

/** The client's link, null if none yet, or a "not set up" error before migration 30. */
export async function loadPortalLink(db: SupabaseClient, clientId: string): Promise<PortalLink | null> {
  const { data, error } = await db.from('client_portals').select(COLS).eq('client_id', clientId).maybeSingle();
  if (error) throw new Error(missing(error.message) ? PORTAL_NOT_SET_UP : error.message);
  return data ? toLink(data) : null;
}

export async function createPortalLink(db: SupabaseClient, clientId: string, summary: PortalSummary): Promise<PortalLink> {
  const { data, error } = await db.from('client_portals').insert({ client_id: clientId, token: newPortalToken(), summary }).select(COLS).single();
  if (error) throw new Error(missing(error.message) ? PORTAL_NOT_SET_UP : /row-level security/.test(error.message) ? 'Only the owner, an engineer or sales can make the client link.' : error.message);
  return toLink(data);
}

export interface PortalPatch {
  enabled?: boolean;
  allowTickets?: boolean;
  summary?: PortalSummary;
  monitoringApp?: string | null;
  monitoringUrl?: string | null;
  supportContact?: string | null;
  welcomeNote?: string | null;
  /** A new token: the old link stops working. */
  newToken?: boolean;
}

const clean = (s: string | null | undefined, max: number) => s?.trim().slice(0, max) || null;

/** "home.solarmanpv.com" → "https://home.solarmanpv.com"; anything else that is not https is refused. */
export function monitoringLink(s: string | null | undefined): string | null | 'bad' {
  const t = s?.trim();
  if (!t) return null;
  const u = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  return /^https:\/\/[^\s]{4,}$/.test(u) && u.length <= 500 ? u : 'bad';
}

export async function updatePortalLink(db: SupabaseClient, id: string, p: PortalPatch): Promise<PortalLink> {
  const row: Record<string, unknown> = {};
  if (p.enabled !== undefined) row.enabled = p.enabled;
  if (p.allowTickets !== undefined) row.allow_tickets = p.allowTickets;
  if (p.summary !== undefined) row.summary = p.summary;
  if (p.monitoringApp !== undefined) row.monitoring_app = clean(p.monitoringApp, 80);
  if (p.monitoringUrl !== undefined) {
    const u = monitoringLink(p.monitoringUrl);
    if (u === 'bad') throw new Error('The monitoring link must be a web address starting with https://');
    row.monitoring_url = u;
  }
  if (p.supportContact !== undefined) row.support_contact = clean(p.supportContact, 200);
  if (p.welcomeNote !== undefined) row.welcome_note = clean(p.welcomeNote, 1000);
  if (p.newToken) row.token = newPortalToken();
  const { data, error } = await db.from('client_portals').update(row).eq('id', id).select(COLS);
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Only the owner, an engineer or sales can change the client link.');
  return toLink(data[0]);
}
