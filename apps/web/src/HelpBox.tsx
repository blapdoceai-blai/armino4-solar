import { useCallback, useEffect, useRef, useState } from 'react';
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
  type OpenClientRef,
} from './cloud/feedback';
import { More } from './More';
import { DEFAULT_SHOT_QUESTION, pastedImage, pictureProblem } from './screenshot';
import { telLink } from './support';

export interface QuickAnswer {
  q: string;
  a: string;
}

/** Short answers to what new installers ask most, shown above the form. */
export const INSTALLER_ANSWERS: QuickAnswer[] = [
  {
    q: 'How do I start a design for a new client?',
    a: "Open Clients and add the client. Add their electric bills (Meralco, another utility or a cooperative; or the appliance list for a new house), then their roof, wall or carport surfaces on Site survey or Project & assumptions. Sizing then shows the Good, Better and Best options, plus Near-zero bill (only the Meralco fixed charges left) when the roof fits it.",
  },
  {
    q: 'How do I put the app icon on my phone?',
    a: 'Open the ☰ menu and tap "Put the app on my phone", then follow the steps. It works in Chrome (Android) and Safari (iPhone), not inside Facebook or Messenger. You can always come back by typing armino4solar.com.',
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
    q: 'When does a quote count, and how many do I get?',
    a: 'Free trial: 3 quotes in 30 days, and a quote counts when you open a client\'s purchasing list and prices. The free trial starts again 2 months after it ends, and you can buy single quotes at ₱250 any time. Solo: 30 quotes a month, the same way (a client counts once, when its purchasing list is first opened or its quote is made); past 30, buy extra quotes at ₱150 each (Plan & billing) or wait for the 1st of the month. When no quotes are left, a new client shows only its system size until you upgrade or buy a quote. Team has no monthly limit. New versions for a client quoted in the last 90 days are always free. The bill, sizing, safety checks and the rough price range never count.',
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

type View = 'chat' | 'send' | 'mine' | 'team';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });

/** One question and its answer in the Ask ARMINO4 chat. */
interface Turn {
  key: string;
  q: string;
  a: string | null;
  state: 'waiting' | 'answered' | 'quick' | 'none' | 'error';
  error?: string;
  /** Preview (object URL) of the screenshot sent with the question. */
  shot?: string;
  /** The answer read this client's saved design. */
  design?: string;
}

/**
 * "Ask ARMINO4" button for the header (Billy, 2026-12-04). Opens a panel with a chat that answers questions at once
 * from the app guide (follow-ups remember the conversation), a form to send a suggestion, problem or comment to the
 * ARMINO4 team, the person's own messages with the team's replies, and (for the ARMINO4 team) the team inbox.
 * With a client open (installer workspace), questions can use that client's last saved design and safety checks
 * (2026-12-04): the function reads them with the person's own sign-in, crew without prices.
 */
export function HelpBox({
  db,
  page,
  answers,
  client = null,
  phone,
}: {
  db: SupabaseClient;
  page: string;
  answers: QuickAnswer[];
  client?: OpenClientRef | null;
  /** Support number shown at the top of the panel, on every tab of it. */
  phone?: string;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('chat');
  const [counts, setCounts] = useState({ unreadReplies: 0, teamNew: 0 });
  const [team, setTeam] = useState(false);
  // The chat stays while the panel is closed and reopened (until "New conversation" or a reload).
  const [turns, setTurns] = useState<Turn[]>([]);
  const [thread, setThread] = useState<string | null>(null);
  const [useDesign, setUseDesign] = useState(true);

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
  const tab = (v: View, label: string) => (
    <button role="tab" aria-selected={view === v} className={view === v ? 'primary small' : 'small'} onClick={() => setView(v)}>
      {label}
    </button>
  );

  return (
    <>
      <button
        className="small ask-button"
        title="Ask how to do something in ARMINO4, or send a suggestion to the team"
        onClick={() => {
          setView(counts.unreadReplies ? 'mine' : 'chat');
          setOpen(true);
        }}
      >
        <span className="ask-icon" aria-hidden="true">
          ?
        </span>
        Ask ARMINO4
        {badge > 0 && (
          <span className="help-badge" aria-label={`${badge} new`}>
            {badge}
          </span>
        )}
      </button>
      {open && (
        <div className="help-overlay" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <aside className="help-panel" role="dialog" aria-modal="true" aria-label="Ask ARMINO4">
            <div className="help-head">
              <h2>Ask ARMINO4</h2>
              <button className="ghost small" onClick={() => setOpen(false)} aria-label="Close">
                Close
              </button>
            </div>
            {phone && (
              <a className="help-call" href={telLink(phone)}>
                <span>ARMINO4 cellphone number</span>
                <strong>{phone}</strong>
              </a>
            )}
            <div className="sheet-tabs" role="tablist">
              {tab('chat', 'Ask')}
              {tab('send', 'Suggest or report')}
              {tab('mine', counts.unreadReplies ? `My messages (${counts.unreadReplies} new)` : 'My messages')}
              {team && tab('team', counts.teamNew ? `Team inbox (${counts.teamNew})` : 'Team inbox')}
            </div>
            {view === 'chat' && (
              <Chat
                db={db}
                page={page}
                answers={answers}
                turns={turns}
                setTurns={setTurns}
                thread={thread}
                setThread={setThread}
                sent={reloadCounts}
                client={client}
                useDesign={useDesign}
                setUseDesign={setUseDesign}
              />
            )}
            {view === 'send' && <SendForm db={db} page={page} sent={() => (reloadCounts(), setView('mine'))} />}
            {view === 'mine' && <MyMessages db={db} seen={reloadCounts} />}
            {view === 'team' && team && <TeamInbox db={db} changed={reloadCounts} />}
          </aside>
        </div>
      )}
    </>
  );
}

/** Calls back with a picture pasted anywhere on the page (Ctrl+V) while the form is open. */
function usePastedImage(onImage: (f: File) => void) {
  const cb = useRef(onImage);
  cb.current = onImage;
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = pastedImage(e.clipboardData);
      if (!f) return;
      e.preventDefault();
      cb.current(f);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
}

/** A screenshot stored with a message, loaded only when asked for. */
function StoredShot({ db, path }: { db: SupabaseClient; path: string }) {
  const [shot, setShot] = useState<string | null>(null);
  return shot ? (
    <a href={shot} target="_blank" rel="noreferrer">
      <img className="help-shot" src={shot} alt="Screenshot sent with the message" />
    </a>
  ) : (
    <button className="link" onClick={() => void screenshotUrl(db, path).then(setShot)}>
      Show screenshot
    </button>
  );
}

function Chat({
  db,
  page,
  answers,
  turns,
  setTurns,
  thread,
  setThread,
  sent,
  client,
  useDesign,
  setUseDesign,
}: {
  db: SupabaseClient;
  page: string;
  answers: QuickAnswer[];
  turns: Turn[];
  setTurns: (fn: (t: Turn[]) => Turn[]) => void;
  thread: string | null;
  setThread: (id: string | null) => void;
  sent: () => void;
  client: OpenClientRef | null;
  useDesign: boolean;
  setUseDesign: (v: boolean) => void;
}) {
  const withDesign = client && useDesign ? client : null;
  const [text, setText] = useState('');
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const [shotErr, setShotErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [turns.length, turns[turns.length - 1]?.state]);

  const update = (key: string, patch: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.key === key ? { ...t, ...patch } : t)));

  const attach = (file: File) => {
    const problem = pictureProblem(file);
    setShotErr(problem);
    if (problem) return;
    if (shot) URL.revokeObjectURL(shot.url);
    setShot({ file, url: URL.createObjectURL(file) });
  };
  usePastedImage(attach);
  const removeShot = () => {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
    setShotErr(null);
  };

  // A screenshot alone is enough to ask.
  const canAsk = !busy && (text.trim().length >= 3 || (!!shot && !text.trim()));
  const ask = async () => {
    if (!canAsk) return;
    const q = text.trim() || DEFAULT_SHOT_QUESTION;
    const sentShot = shot;
    const key = `${Date.now()}`;
    setTurns((ts) => [...ts, { key, q, a: null, state: 'waiting', shot: sentShot?.url }]);
    setText('');
    setShot(null);
    setShotErr(null);
    setBusy(true);
    let id: string | null = null;
    try {
      id = await sendFeedback(db, { kind: 'question', message: q, page, screenshot: sentShot?.file ?? null, thread });
      if (!thread) setThread(id);
      sent();
      const a = await askInstantAnswer(db, id, withDesign);
      update(key, a ? { a: a.answer, state: 'answered', design: a.usedDesign && withDesign ? withDesign.name : undefined } : { state: 'none' });
    } catch (e) {
      update(key, { state: 'error', error: (e as Error).message });
      // Not sent (weak signal, for example): put the question and picture back so they can press Ask again.
      if (!id) {
        setText((now) => now || (q === DEFAULT_SHOT_QUESTION ? '' : q));
        if (sentShot) setShot((now) => now ?? { file: sentShot.file, url: URL.createObjectURL(sentShot.file) });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack chat">
      {turns.length === 0 && (
        <>
          <More>
            Ask how to do something in the app, in English or Tagalog. You get an answer right away, and the ARMINO4 team reads every question too.{' '}
            {client
              ? 'With a client open, it can also read that client\'s last saved design and safety checks, e.g. "Why is my string check red?"'
              : 'Open a client first to ask about its design, e.g. "Why is my string check red?"'}
          </More>
          {answers.length > 0 && (
            <div className="help-answers">
              <h3>Common questions</h3>
              <div className="chat-chips">
                {answers.map((x) => (
                  <button key={x.q} className="small" onClick={() => setTurns((ts) => [...ts, { key: `${Date.now()}`, q: x.q, a: x.a, state: 'quick' }])}>
                    {x.q}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {turns.map((t) => (
        <div key={t.key} className="chat-turn">
          <div className="chat-bubble me">
            {t.shot && <img className="chat-shot" src={t.shot} alt="Your screenshot" />}
            {t.q}
          </div>
          <div className={`chat-bubble bot ${t.state}`}>
            {t.state === 'waiting' && <span className="muted">Thinking…</span>}
            {(t.state === 'answered' || t.state === 'quick') && <p className="help-text">{t.a}</p>}
            {t.design && <small className="muted">Read from {t.design}'s last saved design.</small>}
            {t.state === 'none' && <span>No instant answer this time. The ARMINO4 team will reply under My messages.</span>}
            {t.state === 'error' && <span className="danger">{t.error}</span>}
          </div>
        </div>
      ))}
      <div className="chat-input">
        {client && (
          <label className="row" title="Your question is answered with this client's last saved design and safety checks, read with your own sign-in.">
            <input type="checkbox" checked={useDesign} onChange={(e) => setUseDesign(e.target.checked)} />
            <span>
              Use {client.name}'s saved design
              {client.unsaved && useDesign ? ' (unsaved changes on screen: press Save first for the latest)' : ''}
            </span>
          </label>
        )}
        <textarea
          rows={2}
          value={text}
          maxLength={MAX_MESSAGE}
          placeholder={turns.length ? 'Ask a follow-up question' : 'e.g. How do I upload a price list?'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void ask();
            }
          }}
        />
        {shot && (
          <div className="shot-preview">
            <img src={shot.url} alt="Screenshot to send" />
            <span className="muted">Screenshot attached</span>
            <button className="small" disabled={busy} onClick={removeShot}>
              Remove
            </button>
          </div>
        )}
        {shotErr && <small className="danger">{shotErr}</small>}
        <div className="row">
          <button className="primary" disabled={!canAsk} onClick={() => void ask()}>
            {busy ? 'Asking…' : 'Ask'}
          </button>
          <label className="button-like">
            {shot ? 'Change screenshot' : 'Add a screenshot'}
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = ''; // so the same picture can be picked again after Remove
                if (f) attach(f);
              }}
            />
          </label>
          {turns.length > 0 && (
            <button
              className="ghost small"
              disabled={busy}
              onClick={() => {
                for (const t of turns) if (t.shot) URL.revokeObjectURL(t.shot);
                setTurns(() => []);
                setThread(null);
              }}
            >
              New conversation
            </button>
          )}
        </div>
        <More>Add a screenshot to ask about something on your screen; on a computer you can paste it with Ctrl+V. Answers come from the ARMINO4 app guide (and the open client's saved design) and can be wrong; the team checks them. 10 instant answers a day per person.</More>
      </div>
      <div ref={endRef} />
    </div>
  );
}

function SendForm({ db, page, sent }: { db: SupabaseClient; page: string; sent: () => void }) {
  const [kind, setKind] = useState<FeedbackKind>('suggestion');
  const [message, setMessage] = useState('');
  const [shot, setShot] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  usePastedImage(setShot);

  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      await sendFeedback(db, { kind, message, page, screenshot: shot });
      setMessage('');
      setShot(null);
      sent();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack help-form">
      <h3>Send to the ARMINO4 team</h3>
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
      <small>Sent from: {page}. The team reads every message and replies under My messages.</small>
      {err && <div className="banner fail">{err}</div>}
      <div className="row">
        <button className="primary" disabled={busy || message.trim().length < 3} onClick={send}>
          {busy ? 'Sending…' : 'Send'}
        </button>
      </div>
    </div>
  );
}

function MyMessages({ db, seen }: { db: SupabaseClient; seen: () => void }) {
  const [list, setList] = useState<FeedbackMessage[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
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
  }, [db]);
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
          {m.screenshotPath && <StoredShot db={db} path={m.screenshotPath} />}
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
        {m.threadId && <span className="pill">Follow-up</span>}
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
      {m.screenshotPath && <StoredShot db={db} path={m.screenshotPath} />}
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
