/**
 * Daily reminders (migration 36): settings on the Company tab, today's list as a preview, the send
 * log, and "Send me a test now" through the daily-reminders Edge Function. The owner changes the
 * settings; owner, engineers and sales see the preview and log.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Role } from './api';

export interface ReminderSettings {
  enabled: boolean;
  /** Manila hour, 5 to 21. */
  sendHour: number;
  roles: Role[];
  extraEmails: string[];
  maintenanceDays: number;
  quoteDays: number;
  includeMaintenance: boolean;
  includeQuotes: boolean;
  includePermits: boolean;
  includeTickets: boolean;
  sendWhenEmpty: boolean;
  webhookUrl: string;
}

/** Same defaults as the database (no settings row = these). */
export const DEFAULT_REMINDERS: ReminderSettings = {
  enabled: true,
  sendHour: 7,
  roles: ['owner'],
  extraEmails: [],
  maintenanceDays: 14,
  quoteDays: 3,
  includeMaintenance: true,
  includeQuotes: true,
  includePermits: true,
  includeTickets: true,
  sendWhenEmpty: false,
  webhookUrl: '',
};

export const RECIPIENT_ROLES: Role[] = ['owner', 'engineer', 'sales', 'crew'];
export const SEND_HOURS = Array.from({ length: 17 }, (_, i) => i + 5);
export const hourLabel = (h: number) => `${h === 12 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;

/** Splits typed addresses (commas, spaces or new lines); returns the clean list or the first bad one. */
export function parseEmails(text: string): { emails: string[]; bad: string | null } {
  const parts = text.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const bad = parts.find((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)) ?? null;
  return { emails: [...new Set(parts)], bad };
}

export const webhookProblem = (url: string): string | null =>
  !url.trim() ? null : /^https:\/\/[^\s/]+\.[^\s/]+(\/\S*)?$/.test(url.trim()) ? null : 'The webhook must be an https:// link';

type Row = Record<string, unknown>;
const fromRow = (r: Row): ReminderSettings => ({
  enabled: r.enabled !== false,
  sendHour: typeof r.send_hour === 'number' ? r.send_hour : 7,
  roles: Array.isArray(r.roles) ? (r.roles as Role[]) : ['owner'],
  extraEmails: Array.isArray(r.extra_emails) ? (r.extra_emails as string[]) : [],
  maintenanceDays: typeof r.maintenance_days === 'number' ? r.maintenance_days : 14,
  quoteDays: typeof r.quote_days === 'number' ? r.quote_days : 3,
  includeMaintenance: r.include_maintenance !== false,
  includeQuotes: r.include_quotes !== false,
  includePermits: r.include_permits !== false,
  includeTickets: r.include_tickets !== false,
  sendWhenEmpty: r.send_when_empty === true,
  webhookUrl: typeof r.webhook_url === 'string' ? r.webhook_url : '',
});

const notSetUp = (msg: string) => /reminder_settings|reminder_log|my_reminder_digest/.test(msg) && /does not exist|schema cache|Could not find/.test(msg);
export const NOT_SET_UP = 'Daily reminders are not set up on the server yet (migration 36).';

export async function getReminderSettings(db: SupabaseClient, companyId: string): Promise<ReminderSettings> {
  const { data, error } = await db.from('reminder_settings').select('*').eq('company_id', companyId).maybeSingle();
  if (error) throw new Error(notSetUp(error.message) ? NOT_SET_UP : error.message);
  return data ? fromRow(data as Row) : { ...DEFAULT_REMINDERS };
}

export async function saveReminderSettings(db: SupabaseClient, companyId: string, s: ReminderSettings): Promise<void> {
  const { error } = await db.from('reminder_settings').upsert(
    {
      company_id: companyId,
      enabled: s.enabled,
      send_hour: s.sendHour,
      roles: s.roles,
      extra_emails: s.extraEmails,
      maintenance_days: s.maintenanceDays,
      quote_days: s.quoteDays,
      include_maintenance: s.includeMaintenance,
      include_quotes: s.includeQuotes,
      include_permits: s.includePermits,
      include_tickets: s.includeTickets,
      send_when_empty: s.sendWhenEmpty,
      webhook_url: s.webhookUrl.trim() || null,
    },
    { onConflict: 'company_id' },
  );
  if (error) throw new Error(notSetUp(error.message) ? NOT_SET_UP : /row-level security/.test(error.message) ? 'Only the owner can change the reminders.' : error.message);
}

export interface DigestPreview {
  today: string;
  count: number;
  maintenance: { client: string; task: string; due_on: string; days_left: number; overdue: boolean }[];
  quotes: { client: string; quote_no: string | null; total_php: number | null; valid_until: string; days_left: number; expired: boolean; proposal_status: string | null; proposal_views: number }[];
  permits: { client: string; step: string; submitted_on: string; due_on: string; days_late: number; what_to_do: string }[];
  tickets: { client: string; title: string; priority: string; reported_on: string; age_days: number }[];
}

export async function previewReminders(db: SupabaseClient): Promise<DigestPreview> {
  const { data, error } = await db.rpc('my_reminder_digest');
  if (error) throw new Error(notSetUp(error.message) ? NOT_SET_UP : error.message);
  return data as DigestPreview;
}

export interface LogRow { day: string; kind: 'daily' | 'test'; status: string; channels: string[]; recipients: string[]; items: number; error: string | null; createdAt: string }

export async function recentReminderLog(db: SupabaseClient, companyId: string, limit = 7): Promise<LogRow[]> {
  const { data, error } = await db
    .from('reminder_log')
    .select('day, kind, status, channels, recipients, items, error, created_at')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(notSetUp(error.message) ? NOT_SET_UP : error.message);
  return (data ?? []).map((r) => ({
    day: r.day, kind: r.kind, status: r.status, channels: r.channels ?? [], recipients: r.recipients ?? [], items: r.items, error: r.error, createdAt: r.created_at,
  }));
}

export const STATUS_TEXT: Record<string, string> = {
  sending: 'Sending…',
  sent: 'Sent',
  empty: 'Nothing due, no email',
  no_recipients: 'Nobody to send to',
  failed: 'Failed',
};

/** Sends today's list to the signed-in owner only. */
export async function sendTestReminder(db: SupabaseClient): Promise<{ status: string; recipients: string[]; items: number; error?: string }> {
  const { data, error } = await db.functions.invoke('daily-reminders', { body: { action: 'test' } });
  if (error) {
    let msg = error.message;
    try {
      const body = await (error as { context?: Response }).context?.json();
      if (body?.error) msg = body.error;
    } catch {
      /* keep the generic message */
    }
    if (/Failed to send a request|not found|404/i.test(msg)) msg = 'The daily-reminders function is not deployed yet.';
    throw new Error(msg);
  }
  return data;
}
