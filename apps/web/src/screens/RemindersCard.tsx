import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Profile } from '../cloud/api';
import { roleName } from '../cloud/company';
import {
  DEFAULT_REMINDERS,
  getReminderSettings,
  hourLabel,
  parseEmails,
  previewReminders,
  RECIPIENT_ROLES,
  recentReminderLog,
  saveReminderSettings,
  sendTestReminder,
  SEND_HOURS,
  STATUS_TEXT,
  webhookProblem,
  type DigestPreview,
  type LogRow,
  type ReminderSettings,
} from '../cloud/reminders';
import { More } from '../More';
import { Select } from '../Select';

const peso = (n: number | null) => (n == null ? '' : `₱${Math.round(n).toLocaleString('en-PH')}`);
const when = (iso: string) => new Date(iso).toLocaleString('en-PH', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Company tab: one email each morning with maintenance due, quotes about to expire, late permits and open tickets. */
export function RemindersCard({ db, profile }: { db: SupabaseClient; profile: Profile }) {
  const isOwner = profile.role === 'owner';
  const canSee = profile.role === 'owner' || profile.role === 'engineer' || profile.role === 'sales';
  const [saved, setSaved] = useState<ReminderSettings | null>(null);
  const [s, setS] = useState<ReminderSettings>(DEFAULT_REMINDERS);
  const [emailsText, setEmailsText] = useState('');
  const [log, setLog] = useState<LogRow[]>([]);
  const [preview, setPreview] = useState<DigestPreview | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [st, lg] = await Promise.all([getReminderSettings(db, profile.companyId), canSee ? recentReminderLog(db, profile.companyId) : Promise.resolve([])]);
      setSaved(st);
      setS(st);
      setEmailsText(st.extraEmails.join(', '));
      setLog(lg);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }, [db, profile.companyId, canSee]);
  useEffect(() => {
    load();
  }, [load]);

  if (!canSee) return null;

  const emails = parseEmails(emailsText);
  const next = { ...s, extraEmails: emails.emails };
  const changed = !!saved && JSON.stringify(next) !== JSON.stringify(saved);
  const problem = emails.bad ? `"${emails.bad}" is not an email address` : emails.emails.length > 10 ? 'At most 10 extra addresses' : webhookProblem(s.webhookUrl);
  const set = (patch: Partial<ReminderSettings>) => setS({ ...s, ...patch });

  const save = async () => {
    setBusy('save');
    setMsg(null);
    try {
      await saveReminderSettings(db, profile.companyId, next);
      await load();
      setMsg({ ok: true, text: next.enabled ? `Saved. The next email goes out at ${hourLabel(next.sendHour)} (Philippine time) when something is due.` : 'Saved. Daily reminders are off.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const showPreview = async () => {
    setBusy('preview');
    setMsg(null);
    try {
      setPreview(await previewReminders(db));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const test = async () => {
    setBusy('test');
    setMsg(null);
    try {
      const r = await sendTestReminder(db);
      setMsg({
        ok: !r.error,
        text: `Test sent to ${r.recipients.join(', ') || 'the webhook'} with ${r.items} item${r.items === 1 ? '' : 's'}.${r.error ? ` Note: ${r.error}` : ' Check your inbox (and the spam folder the first time).'}`,
      });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const check = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <label className="row">
      <input type="checkbox" checked={value} disabled={!isOwner} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );

  return (
    <section className="card">
      <div className="row-between">
        <h2>Daily reminders</h2>
        {isOwner && (
          <button className="ghost small" disabled={!changed || !!problem || busy === 'save'} onClick={save}>
            Save reminders
          </button>
        )}
      </div>
      <More>
        One email each morning listing what to follow up: maintenance due within {s.maintenanceDays} days or overdue, quotes expiring within {s.quoteDays}{' '}
        days (or expired in the last week) that are not signed, permits past their legal deadline, and service tickets that are urgent or open a week. Nothing due, no
        email. Test clients are left out.
      </More>

      {check('Send daily reminders', s.enabled, (v) => set({ enabled: v }))}

      <div className="grid4">
        <label>
          Send at (Philippine time)
          <Select value={s.sendHour} disabled={!isOwner || !s.enabled} onChange={(e) => set({ sendHour: Number(e.target.value) })}>
            {SEND_HOURS.map((h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Maintenance “due soon”
          <div className="with-unit">
            <input type="number" min={0} max={60} value={s.maintenanceDays} disabled={!isOwner || !s.enabled} onChange={(e) => set({ maintenanceDays: Math.min(60, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
            <span>days</span>
          </div>
        </label>
        <label>
          Quote “expires soon”
          <div className="with-unit">
            <input type="number" min={0} max={30} value={s.quoteDays} disabled={!isOwner || !s.enabled} onChange={(e) => set({ quoteDays: Math.min(30, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
            <span>days</span>
          </div>
        </label>
      </div>

      <h3>What to include</h3>
      <div className="grid4">
        {check('Maintenance due', s.includeMaintenance, (v) => set({ includeMaintenance: v }))}
        {check('Quotes about to expire', s.includeQuotes, (v) => set({ includeQuotes: v }))}
        {check('Permits running late', s.includePermits, (v) => set({ includePermits: v }))}
        {check('Open service tickets', s.includeTickets, (v) => set({ includeTickets: v }))}
      </div>
      {check('Also send on days with nothing due', s.sendWhenEmpty, (v) => set({ sendWhenEmpty: v }))}

      <h3>Who gets it</h3>
      <div className="grid4">
        {RECIPIENT_ROLES.map((r) =>
          check(roleName(r), s.roles.includes(r), (v) => set({ roles: v ? [...s.roles, r] : s.roles.filter((x) => x !== r) })),
        )}
      </div>
      <div className="grid2">
        <label>
          Other email addresses
          <textarea value={emailsText} disabled={!isOwner} onChange={(e) => setEmailsText(e.target.value)} placeholder="office@yourcompany.ph, engineer@gmail.com" maxLength={2000} />
          <small>Up to 10, separated by commas. Team members get it at the email they sign in with.</small>
        </label>
        <label>
          Webhook for Messenger, Viber or Telegram (optional)
          <input value={s.webhookUrl} disabled={!isOwner} onChange={(e) => set({ webhookUrl: e.target.value })} placeholder="https://your-n8n/webhook/reminders" maxLength={500} />
          <More>The same list is posted here as JSON (with a ready-to-send “text”), e.g. an n8n workflow that forwards it to your Messenger page or a Viber group.</More>
        </label>
      </div>
      {problem && <div className="banner warn">{problem}</div>}

      <div className="row">
        <button className="ghost small" disabled={busy === 'preview'} onClick={showPreview}>
          {busy === 'preview' ? 'Loading…' : "Show today's list"}
        </button>
        {isOwner && (
          <button className="ghost small" disabled={busy === 'test'} onClick={test}>
            {busy === 'test' ? 'Sending…' : 'Send me a test now'}
          </button>
        )}
      </div>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}

      {preview && <PreviewList p={preview} />}

      {log.length > 0 && (
        <>
          <h3>Recent sends</h3>
          <table className="small">
            <thead>
              <tr>
                <th>When</th>
                <th>What</th>
                <th>Items</th>
                <th>To</th>
              </tr>
            </thead>
            <tbody>
              {log.map((l, i) => (
                <tr key={i}>
                  <td>{when(l.createdAt)}</td>
                  <td>
                    {l.kind === 'test' ? 'Test: ' : ''}
                    {STATUS_TEXT[l.status] ?? l.status}
                    {l.error && <div className="muted">{l.error}</div>}
                  </td>
                  <td>{l.items}</td>
                  <td>{[...l.recipients, ...(l.channels.includes('webhook') ? ['webhook'] : [])].join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function PreviewList({ p }: { p: DigestPreview }) {
  if (p.count === 0) return <div className="banner pass">Nothing to follow up today ({p.today}).</div>;
  const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  return (
    <div className="stack">
      <p className="small">
        Today ({p.today}): {p.count} thing{p.count === 1 ? '' : 's'} to follow up.
      </p>
      {p.maintenance.length > 0 && (
        <div>
          <h3>Maintenance due ({p.maintenance.length})</h3>
          <ul className="small">
            {p.maintenance.map((m, i) => (
              <li key={i} className={m.overdue ? 'danger' : undefined}>
                {m.client}: {m.task}, {m.overdue ? `overdue ${days(-m.days_left)}` : m.days_left === 0 ? 'due today' : `due ${m.due_on} (in ${days(m.days_left)})`}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.quotes.length > 0 && (
        <div>
          <h3>Quotes about to expire ({p.quotes.length})</h3>
          <ul className="small">
            {p.quotes.map((q, i) => (
              <li key={i}>
                {q.client}: {q.quote_no ?? 'Quote'} {peso(q.total_php)}, {q.expired ? `expired ${days(-q.days_left)} ago` : q.days_left === 0 ? 'expires today' : `expires ${q.valid_until}`}
                {q.proposal_status === 'open' ? (q.proposal_views > 0 ? `; proposal opened ${q.proposal_views}×` : '; proposal not opened yet') : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.permits.length > 0 && (
        <div>
          <h3>Permits running late ({p.permits.length})</h3>
          <ul className="small">
            {p.permits.map((x, i) => (
              <li key={i}>
                {x.client}: {x.step}, {days(x.days_late)} past {x.due_on}. {x.what_to_do}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.tickets.length > 0 && (
        <div>
          <h3>Service tickets still open ({p.tickets.length})</h3>
          <ul className="small">
            {p.tickets.map((t, i) => (
              <li key={i}>
                {t.client}: {t.priority === 'urgent' ? 'URGENT ' : ''}“{t.title}”, {t.age_days === 0 ? 'reported today' : `open ${days(t.age_days)}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
