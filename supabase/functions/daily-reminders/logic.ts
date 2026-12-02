// Pure helpers for the daily-reminders function: the email (subject, HTML, plain text), the webhook
// body, and the request to the email provider. The list itself comes from reminder_digest() (migration 36).

type J = Record<string, unknown>;

export interface MaintenanceItem { client: string; task: string; due_on: string; days_left: number; overdue: boolean }
export interface QuoteItem {
  client: string; quote_no: string | null; option: string | null; total_php: number | null; valid_until: string; days_left: number;
  expired: boolean; proposal_status: string | null; proposal_views: number; proposal_last_viewed: string | null;
}
export interface PermitItem { client: string; step: string; submitted_on: string; due_on: string; days_late: number; reference_no: string | null; what_to_do: string }
export interface TicketItem { client: string; title: string; priority: string; status: string; reported_on: string; age_days: number; visit_on: string | null }
export interface Digest {
  company_id: string;
  company: string;
  today: string;
  maintenance: MaintenanceItem[];
  quotes: QuoteItem[];
  permits: PermitItem[];
  tickets: TicketItem[];
  count: number;
}

export const DEFAULT_APP_URL = 'https://armino4-solar.pages.dev';

/** Manila calendar date (yyyy-mm-dd). */
export const manilaDate = (d = new Date()) => new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 10);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** 2026-12-04 → "Fri 4 Dec". */
export function shortDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
export const peso = (n: number | null) => (n == null ? '' : `₱${Math.round(n).toLocaleString('en-US')}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

// ---------------------------------------------------------------- one line per item (shared by HTML and text)

export function maintenanceLine(m: MaintenanceItem): string {
  const when = m.overdue
    ? `overdue ${plural(-m.days_left, 'day')} (was due ${shortDate(m.due_on)})`
    : m.days_left === 0 ? 'due today' : `due ${shortDate(m.due_on)} (in ${plural(m.days_left, 'day')})`;
  return `${m.client}: ${m.task}, ${when}`;
}

export function quoteLine(q: QuoteItem): string {
  const no = q.quote_no ? `Quote ${q.quote_no}` : 'Quote';
  const amount = q.total_php != null ? ` ${peso(q.total_php)}` : '';
  const when = q.expired
    ? `expired ${shortDate(q.valid_until)} (${plural(-q.days_left, 'day')} ago)`
    : q.days_left === 0 ? 'expires today' : `expires ${shortDate(q.valid_until)} (in ${plural(q.days_left, 'day')})`;
  const link =
    q.proposal_status === 'open'
      ? q.proposal_views > 0 ? `; proposal link opened ${plural(q.proposal_views, 'time')}` : '; proposal link not opened yet'
      : '';
  return `${q.client}: ${no}${amount}, ${when}${link}`;
}

export function permitLine(p: PermitItem): string {
  const ref = p.reference_no ? ` (${p.reference_no})` : '';
  return `${p.client}: ${p.step}${ref}, submitted ${shortDate(p.submitted_on)}, ${plural(p.days_late, 'day')} past the ${shortDate(p.due_on)} deadline. ${p.what_to_do}`;
}

export function ticketLine(t: TicketItem): string {
  const urgent = t.priority === 'urgent' ? 'URGENT ' : '';
  const age = t.age_days === 0 ? 'reported today' : `open ${plural(t.age_days, 'day')}`;
  const visit = t.visit_on ? `, visit ${shortDate(t.visit_on)}` : ', no visit set';
  return `${t.client}: ${urgent}"${t.title}", ${age}${visit}`;
}

interface Section { key: 'maintenance' | 'quotes' | 'permits' | 'tickets'; title: string; tab: string; lines: string[]; hot: number }

export function sections(d: Digest): Section[] {
  return [
    { key: 'maintenance' as const, title: 'Maintenance due', tab: 'After-sales', lines: d.maintenance.map(maintenanceLine), hot: d.maintenance.filter((m) => m.overdue).length },
    { key: 'quotes' as const, title: 'Quotes about to expire', tab: 'Quote', lines: d.quotes.map(quoteLine), hot: d.quotes.filter((q) => q.expired).length },
    { key: 'permits' as const, title: 'Permits running late', tab: 'Permits', lines: d.permits.map(permitLine), hot: d.permits.length },
    { key: 'tickets' as const, title: 'Service tickets still open', tab: 'After-sales', lines: d.tickets.map(ticketLine), hot: d.tickets.filter((t) => t.priority === 'urgent').length },
  ].filter((s) => s.lines.length > 0);
}

export function subject(d: Digest): string {
  if (d.count === 0) return `${d.company}: nothing due today (${shortDate(d.today)})`;
  const parts = sections(d).map((s) => `${s.lines.length} ${s.key === 'maintenance' ? 'maintenance' : s.key === 'quotes' ? (s.lines.length === 1 ? 'quote' : 'quotes') : s.key === 'permits' ? (s.lines.length === 1 ? 'permit' : 'permits') : (s.lines.length === 1 ? 'ticket' : 'tickets')}`);
  return `${d.company}: ${parts.join(', ')} to follow up (${shortDate(d.today)})`;
}

export function emailText(d: Digest, appUrl = DEFAULT_APP_URL, test = false): string {
  const out: string[] = [];
  if (test) out.push('TEST: this is what the daily reminder looks like today.', '');
  out.push(`Good morning! ${d.company}, ${shortDate(d.today)}.`, '');
  if (d.count === 0) out.push('Nothing to follow up today.');
  for (const s of sections(d)) {
    out.push(`${s.title.toUpperCase()} (${s.lines.length})`, ...s.lines.map((l) => `- ${l}`), `Open the ${s.tab} tab for each client.`, '');
  }
  out.push(`Open ARMINO4 Solar Edition: ${appUrl}/signin`, '', 'You get this because you are on the reminder list in Company → Daily reminders. The owner can change who gets it, the hour or switch it off there.');
  return out.join('\n');
}

export function emailHtml(d: Digest, appUrl = DEFAULT_APP_URL, test = false): string {
  const block = (s: Section) => `
    <h2 style="font-size:16px;margin:24px 0 8px;color:#111">${esc(s.title)} <span style="color:${s.hot ? '#b42318' : '#555'};font-weight:normal">(${s.lines.length})</span></h2>
    <ul style="margin:0;padding-left:20px">${s.lines.map((l) => `<li style="margin:0 0 6px">${esc(l)}</li>`).join('')}</ul>
    <p style="margin:6px 0 0;color:#555;font-size:13px">Open the ${esc(s.tab)} tab for each client.</p>`;
  return `<!doctype html><html><body style="margin:0;background:#ffffff">
<div style="max-width:640px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222">
  ${test ? '<p style="background:#fff4e5;border:1px solid #f5c77e;padding:8px 12px;border-radius:6px">TEST: this is what the daily reminder looks like today.</p>' : ''}
  <p style="margin:0 0 4px;color:#555">${esc(shortDate(d.today))}</p>
  <h1 style="font-size:20px;margin:0 0 8px">Good morning, ${esc(d.company)}</h1>
  <p style="margin:0">${d.count === 0 ? 'Nothing to follow up today.' : `${plural(d.count, 'thing')} to follow up today.`}</p>
  ${sections(d).map(block).join('')}
  <p style="margin:28px 0"><a href="${esc(appUrl)}/signin" style="background:#0b5cad;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Open ARMINO4 Solar Edition</a></p>
  <p style="color:#777;font-size:12px">You get this because you are on the reminder list in Company → Daily reminders. The owner can change who gets it, the hour, or switch it off there.</p>
</div></body></html>`;
}

/** What the optional webhook (n8n → Messenger, Viber, Telegram …) receives. */
export function webhookBody(d: Digest, appUrl = DEFAULT_APP_URL, test = false) {
  return {
    event: test ? 'daily_reminders.test' : 'daily_reminders',
    company: d.company,
    company_id: d.company_id,
    date: d.today,
    count: d.count,
    subject: subject(d),
    text: emailText(d, appUrl, test),
    maintenance: d.maintenance,
    quotes: d.quotes,
    permits: d.permits,
    tickets: d.tickets,
  };
}

// ---------------------------------------------------------------- email providers

export type Provider = 'resend' | 'brevo';

export interface Mail { from: string; to: string[]; subject: string; html: string; text: string }

/** "ARMINO4 Solar <reminders@example.ph>" → name and address. */
export function parseFrom(from: string): { name: string | null; email: string } | null {
  const m = from.trim().match(/^(?:"?([^"<]*?)"?\s*<)?([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>?$/);
  if (!m) return null;
  return { name: m[1]?.trim() || null, email: m[2] };
}

export function providerRequest(provider: Provider, apiKey: string, mail: Mail): { url: string; init: RequestInit } {
  if (provider === 'resend') {
    return {
      url: 'https://api.resend.com/emails',
      init: {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: mail.from, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text }),
      },
    };
  }
  const f = parseFrom(mail.from)!;
  return {
    url: 'https://api.brevo.com/v3/smtp/email',
    init: {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: f.name ? { name: f.name, email: f.email } : { email: f.email },
        to: mail.to.map((email) => ({ email })),
        subject: mail.subject,
        htmlContent: mail.html,
        textContent: mail.text,
      }),
    },
  };
}

/** Which provider the secrets point at; Resend wins when both are set. */
export function pickProvider(env: { RESEND_API_KEY?: string; BREVO_API_KEY?: string }): { provider: Provider; key: string } | null {
  if (env.RESEND_API_KEY) return { provider: 'resend', key: env.RESEND_API_KEY };
  if (env.BREVO_API_KEY) return { provider: 'brevo', key: env.BREVO_API_KEY };
  return null;
}

/** Constant-time string compare for the cron secret. */
export function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

export function asDigest(raw: unknown): Digest {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as J;
  const arr = <T>(x: unknown) => (Array.isArray(x) ? (x as T[]) : []);
  const d: Digest = {
    company_id: String(o.company_id ?? ''),
    company: String(o.company ?? 'Your company'),
    today: String(o.today ?? manilaDate()),
    maintenance: arr<MaintenanceItem>(o.maintenance),
    quotes: arr<QuoteItem>(o.quotes),
    permits: arr<PermitItem>(o.permits),
    tickets: arr<TicketItem>(o.tickets),
    count: 0,
  };
  d.count = d.maintenance.length + d.quotes.length + d.permits.length + d.tickets.length;
  return d;
}
