import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  answerFeedback,
  askInstantAnswer,
  feedbackCounts,
  isTeam,
  KINDS,
  kindName,
  markRepliesSeen,
  MAX_MESSAGE,
  myFeedback,
  screenshotUrl,
  sendFeedback,
  STATUS_NAME,
  teamInbox,
  type FeedbackKind,
  type FeedbackMessage,
  type FeedbackStatus,
} from './cloud/feedback';

export interface QuickAnswer {
  q: string;
  a: string;
}

/** Short answers to what new installers ask most, shown above the form. */
export const INSTALLER_ANSWERS: QuickAnswer[] = [
  {
    q: 'How do I start a design for a new client?',
    a: "Open Clients and add the client. Add their Meralco bills (or the appliance list for a new house), then their roof, wall or carport surfaces on Site survey or Project & assumptions. Sizing then shows the Good, Better and Best options.",
  },
  {
    q: 'What do the red safety checks mean?',
    a: 'A red check means that option is not safe or not compatible as designed (for example string voltage too high for the inverter, or a battery the inverter does not support). Tap "What does this mean?" under the check, then change the equipment or the panels per string. Only an engineer or the owner can override a check, with a reason.',
  },
  {
    q: 'How do I send a quote to my client?',
    a: 'Save the design, then open the Quote tab. Make the quote PDF or copy the proposal link and send it to the client. If the client says it is too high, use Revise quote.',
  },
  {
    q: 'Where do the equipment prices come from?',
    a: "From the supplier price lists on the Suppliers tab. Each price shows its supplier and date, and the page footer lists every price list used. You can invite your own suppliers or add your dealer prices.",
  },
  {
    q: "Why can't my crew see prices?",
    a: 'On purpose: crew accounts see the client, design, drawings and installation work, but never supplier costs, quotes or prices. Owners, engineers and sales see everything.',
  },
  {
    q: 'Can I submit the drawings for a permit as they are?',
    a: 'No. The drawings are prepared for review and must be signed and sealed by a licensed PEE before permit submission.',
  },
];

export const SUPPLIER_ANSWERS: QuickAnswer[] = [
  {
    q: 'How do I update my prices?',
    a: 'Type them on the Price list tab, or upload your price list file (PDF, photo or Excel). Check the old and new prices on the review screen, then Save.',
  },
  {
    q: 'A product I sell is not on the list. How do I add it?',
    a: "Open Add a product and upload its datasheet. The app reads the brand, model and specs from it. You can then add your price to it.",
  },
  {
    q: 'Which installers see my prices?',
    a: 'The installers who invited you right away. Every installer on ARMINO4 sees them once our team has checked your company details. Dealer prices reach only the installer you set them for.',
  },
];

type View = 'ask' | 'mine' | 'team';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });

/**
 * "Help" button for the header. Opens a panel to ask a question or send a suggestion, problem or comment to the
 * ARMINO4 team, read the team's replies, and (for the ARMINO4 team) answer everyone's messages.
 */
export function HelpBox({ db, page, answers }: { db: SupabaseClient; page: string; answers: QuickAnswer[] }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('ask');
  const [counts, setCounts] = useState({ unreadReplies: 0, teamNew: 0 });
  const [team, setTeam] = useState(false);
  // The question just sent, while its instant answer is on the way.
  const [asking, setAsking] = useState<string | null>(null);

  const reloadCounts = useCallback(() => void feedbackCounts(db).then(setCounts), [db]);
  useEffect(() => {
    reloadCounts();
    void isTeam(db).then(setTeam);
    const t = window.setInterval(reloadCounts, 120_000);
    return () => window.clearInterval(t);
  }, [db, reloadCounts]);

  // Esc closes the panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const badge = counts.unreadReplies + (team ? counts.teamNew : 0);
  const show = (v: View) => {
    setView(v);
    setOpen(true);
  };

  return (
    <>
      <button
        className="ghost small help-button"
        title="Ask a question or send a suggestion to the ARMINO4 team"
        onClick={() => show(counts.unreadReplies ? 'mine' : team && counts.teamNew ? 'team' : 'ask')}
      >
        Help
        {badge > 0 && (
          <span className="help-badge" aria-label={`${badge} new`}>
            {badge}
          </span>
        )}
      </button>
      {open && (
        <div className="help-overlay" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <aside className="help-panel" role="dialog" aria-modal="true" aria-label="Help and feedback">
            <div className="help-head">
              <h2>Help & feedback</h2>
              <button className="ghost small" onClick={() => setOpen(false)} aria-label="Close">
                Close
              </button>
            </div>
            <div className="sheet-tabs" role="tablist">
              <button role="tab" aria-selected={view === 'ask'} className={view === 'ask' ? 'primary small' : 'small'} onClick={() => setView('ask')}>
                Ask or suggest
              </button>
              <button role="tab" aria-selected={view === 'mine'} className={view === 'mine' ? 'primary small' : 'small'} onClick={() => setView('mine')}>
                My messages{counts.unreadReplies ? ` (${counts.unreadReplies} new)` : ''}
              </button>
              {team && (
                <button role="tab" aria-selected={view === 'team'} className={view === 'team' ? 'primary small' : 'small'} onClick={() => setView('team')}>
                  Team inbox{counts.teamNew ? ` (${counts.teamNew})` : ''}
                </button>
              )}
            </div>
            {view === 'ask' && (
              <AskForm
                db={db}
                page={page}
                answers={answers}
                sent={(id, kind) => {
                  setAsking(kind === 'question' ? id : null);
                  reloadCounts();
                  setView('mine');
                }}
              />
            )}
            {view === 'mine' && <MyMessages db={db} seen={reloadCounts} asking={asking} doneAsking={() => setAsking(null)} />}
            {view === 'team' && team && <TeamInbox db={db} changed={reloadCounts} />}
          </aside>
        </div>
      )}
    </>
  );
}

function AskForm({ db, page, answers, sent }: { db: SupabaseClient; page: string; answers: QuickAnswer[]; sent: (id: string, kind: FeedbackKind) => void }) {
  const [kind, setKind] = useState<FeedbackKind>('question');
  const [message, setMessage] = useState('');
  const [shot, setShot] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const id = await sendFeedback(db, { kind, message, page, screenshot: shot });
      setMessage('');
      setShot(null);
      sent(id, kind);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      {answers.length > 0 && (
        <div className="help-answers">
          <h3>Quick answers</h3>
          {answers.map((x) => (
            <details key={x.q}>
              <summary>{x.q}</summary>
              <p>{x.a}</p>
            </details>
          ))}
        </div>
      )}
      <div className="stack help-form">
        <h3>Ask the ARMINO4 team</h3>
        <div className="help-kinds" role="radiogroup" aria-label="Type of message">
          {KINDS.map((k) => (
            <button key={k.id} role="radio" aria-checked={kind === k.id} className={kind === k.id ? 'primary small' : 'small'} title={k.hint} onClick={() => setKind(k.id)}>
              {k.name}
            </button>
          ))}
        </div>
        <label>
          {KINDS.find((k) => k.id === kind)?.hint}
          <textarea
            rows={5}
            value={message}
            maxLength={MAX_MESSAGE}
            placeholder={kind === 'problem' ? 'What did you do, and what happened?' : 'Type your message'}
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
        <div className="row">
          <label className="button-like">
            {shot ? 'Change screenshot' : 'Add a screenshot (optional)'}
            <input type="file" accept="image/*" hidden onChange={(e) => setShot(e.target.files?.[0] ?? null)} />
          </label>
          {shot && (
            <span className="muted">
              {shot.name}{' '}
              <button className="link" onClick={() => setShot(null)}>
                Remove
              </button>
            </span>
          )}
        </div>
        <small>
          Sent from: {page}. {kind === 'question' ? 'You get an instant answer first; ' : ''}The ARMINO4 team reads every message and replies here under My
          messages.
        </small>
        {err && <div className="banner fail">{err}</div>}
        <div className="row">
          <button className="primary" disabled={busy || message.trim().length < 3} onClick={send}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}

function MyMessages({ db, seen, asking, doneAsking }: { db: SupabaseClient; seen: () => void; asking: string | null; doneAsking: () => void }) {
  const [list, setList] = useState<FeedbackMessage[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    myFeedback(db)
      .then((l) => {
        if (!live) return;
        setList(l);
        // Opening the list counts as reading the replies.
        if (l.some((m) => m.reply && !m.replySeenAt)) void markRepliesSeen(db).then(seen);
      })
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [db, tick]);
  // A question just sent: fetch its instant answer, then show it.
  useEffect(() => {
    if (!asking) return;
    let live = true;
    void askInstantAnswer(db, asking).then(() => {
      if (!live) return;
      doneAsking();
      setTick((t) => t + 1);
    });
    return () => {
      live = false;
    };
  }, [db, asking]);
  if (err) return <div className="banner fail">{err}</div>;
  if (!list) return <p className="muted">Loading…</p>;
  if (!list.length) return <p className="muted">No messages yet. Your questions and the team's replies show here.</p>;
  return (
    <div className="stack">
      {list.map((m) => (
        <div key={m.id} className="help-msg">
          <div className="row">
            <span className="pill">{kindName(m.kind)}</span>
            <span className={`pill ${m.status === 'new' ? 'warn' : 'pass'}`}>{STATUS_NAME[m.status]}</span>
            {m.reply && !m.replySeenAt && <span className="pill fail">New reply</span>}
            <span className="muted">{when(m.createdAt)}</span>
          </div>
          <p className="help-text">{m.message}</p>
          {asking === m.id && <p className="muted">Getting an instant answer…</p>}
          {m.aiAnswer && (
            <div className="help-reply help-ai">
              <strong>Instant answer</strong>
              <span className="muted"> · {m.status === 'new' ? 'from the ARMINO4 assistant; our team will check it' : m.reply ? 'see the team’s reply below' : 'checked by the ARMINO4 team'}</span>
              <p className="help-text">{m.aiAnswer}</p>
            </div>
          )}
          {m.reply && (
            <div className="help-reply">
              <strong>{m.repliedByName ?? 'ARMINO4 team'}</strong>
              {m.repliedAt && <span className="muted"> · {when(m.repliedAt)}</span>}
              <p className="help-text">{m.reply}</p>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function TeamInbox({ db, changed }: { db: SupabaseClient; changed: () => void }) {
  const [show, setShow] = useState<'open' | 'all'>('open');
  const [list, setList] = useState<FeedbackMessage[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    setErr(null);
    teamInbox(db, show)
      .then(setList)
      .catch((e: Error) => setErr(e.message));
  }, [db, show]);
  useEffect(load, [load]);
  return (
    <div className="stack">
      <div className="row">
        <label className="row">
          <input type="checkbox" checked={show === 'all'} onChange={(e) => setShow(e.target.checked ? 'all' : 'open')} />
          Show done messages too
        </label>
        <button className="ghost small" onClick={load}>
          Refresh
        </button>
      </div>
      {err && <div className="banner fail">{err}</div>}
      {!list && !err && <p className="muted">Loading…</p>}
      {list && !list.length && <p className="muted">Nothing waiting. New messages from installers and suppliers show here.</p>}
      {list?.map((m) => <TeamItem key={m.id} db={db} m={m} done={() => (load(), changed())} />)}
    </div>
  );
}

function TeamItem({ db, m, done }: { db: SupabaseClient; m: FeedbackMessage; done: () => void }) {
  const [reply, setReply] = useState(m.reply ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const save = async (text: string | null, status: FeedbackStatus | null) => {
    setBusy(true);
    setErr(null);
    try {
      await answerFeedback(db, m.id, text, status);
      done();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="help-msg">
      <div className="row">
        <span className="pill">{kindName(m.kind)}</span>
        <span className={`pill ${m.status === 'new' ? 'warn' : 'pass'}`}>{STATUS_NAME[m.status]}</span>
        <span className="muted">{when(m.createdAt)}</span>
      </div>
      <small>
        {[m.fromName, m.fromOrg].filter(Boolean).join(', ') || 'Unknown'}
        {m.fromEmail && (
          <>
            {' · '}
            <a href={`mailto:${m.fromEmail}`}>{m.fromEmail}</a>
          </>
        )}
        {m.page ? ` · on ${m.page}` : ''}
        {m.appInfo ? ` · ${m.appInfo}` : ''}
      </small>
      <p className="help-text">{m.message}</p>
      {m.aiAnswer && (
        <div className="help-reply help-ai">
          <strong>Instant answer the sender got</strong>
          <p className="help-text">{m.aiAnswer}</p>
        </div>
      )}
      {!m.aiAnswer && m.aiError && <small>No instant answer: {m.aiError}</small>}
      {m.screenshotPath &&
        (shot ? (
          <a href={shot} target="_blank" rel="noreferrer">
            <img className="help-shot" src={shot} alt="Screenshot sent with the message" />
          </a>
        ) : (
          <button className="link" onClick={() => void screenshotUrl(db, m.screenshotPath!).then(setShot)}>
            Show screenshot
          </button>
        ))}
      <label>
        {m.reply ? `Reply (sent ${m.repliedAt ? when(m.repliedAt) : ''}${m.repliedByName ? ` by ${m.repliedByName}` : ''}; sending again replaces it)` : 'Reply'}
        <textarea rows={3} maxLength={4000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="The sender sees this under My messages" />
      </label>
      {err && <div className="banner fail">{err}</div>}
      <div className="row">
        <button className="primary small" disabled={busy || !reply.trim() || reply.trim() === (m.reply ?? '')} onClick={() => save(reply, null)}>
          Send reply
        </button>
        {m.aiAnswer && m.status === 'new' && (
          <button className="small" disabled={busy} title="The sender sees it as checked by the team" onClick={() => save(null, 'done')}>
            Instant answer is right
          </button>
        )}
        {m.status !== 'done' ? (
          <button className="small" disabled={busy} onClick={() => save(null, 'done')}>
            Mark done
          </button>
        ) : (
          <button className="small" disabled={busy} onClick={() => save(null, m.reply ? 'answered' : 'new')}>
            Reopen
          </button>
        )}
      </div>
    </div>
  );
}
