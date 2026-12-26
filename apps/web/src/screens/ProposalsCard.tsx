import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_PAGE_SETTINGS, ProposalPageSettingsForm, ProposalRequests } from './ProposalPageSettings';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { QuoteRow } from '../cloud/api';
import {
  checkPayment,
  connectWebhook,
  createProposalWithSettings,
  getDepositSettings,
  listProposals,
  markPaid,
  paymentSettings,
  proposalUrl,
  saveDepositSettings,
  savePaymongoKey,
  signatureUrl,
  withdrawProposal,
  type PaymentSettings,
  type ProposalRow,
} from '../cloud/proposals';
import { statusLine } from '../proposal/view';
import { More } from '../More';
import { Select } from '../Select';

const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10); // Manila
const peso = (x: number) => '₱' + Math.round(x).toLocaleString('en-PH');

interface Props {
  db: SupabaseClient;
  clientId: string;
  companyId: string;
  quotes: QuoteRow[];
  canEdit: boolean;
  isOwner: boolean;
  onChanged: () => void;
}

/** Quote screen: send a quote as an online proposal link, follow it, and set up deposits. */
export function ProposalsCard({ db, clientId, companyId, quotes, canEdit, isOwner, onChanged }: Props) {
  const [rows, setRows] = useState<ProposalRow[]>([]);
  const [deposit, setDeposit] = useState<{ depositPct: number; instructions: string } | null>(null);
  const [pay, setPay] = useState<PaymentSettings | null>(null);
  const [quoteId, setQuoteId] = useState('');
  const [pctText, setPctText] = useState('30');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [replaced, setReplaced] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const [page, setPage] = useState(DEFAULT_PAGE_SETTINGS);

  const sendable = quotes.filter((q) => !q.draft && (q.status === 'draft' || q.status === 'sent' || q.status === 'approved') && (!q.validUntil || q.validUntil >= today()));

  const refresh = useCallback(() => {
    listProposals(db, clientId).then(setRows).catch((e: Error) => setErr(e.message));
  }, [db, clientId]);
  useEffect(refresh, [refresh]);
  useEffect(() => {
    getDepositSettings(db, companyId)
      .then((d) => {
        setDeposit(d);
        setPctText(String(Math.round(d.depositPct * 1000) / 10));
      })
      .catch((e: Error) => setErr(e.message));
    paymentSettings(db).then(setPay).catch(() => setPay(null));
  }, [db, companyId]);
  useEffect(() => {
    if (!sendable.find((q) => q.id === quoteId)) setQuoteId(sendable[0]?.id ?? '');
  }, [quotes]);

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await f();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const make = () =>
    run(async () => {
      const pctNum = parseFloat(pctText);
      if (!Number.isFinite(pctNum) || pctNum < 0 || pctNum > 100) throw new Error('Deposit must be from 0 to 100%');
      const r = await createProposalWithSettings(db, quoteId, pctNum / 100, page);
      setMade(proposalUrl(r.token));
      setReplaced(r.replaced ?? 0);
      onChanged(); // the quote is now marked sent
    });

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      window.prompt('Copy this link', url);
    }
  };

  const received = (p: ProposalRow) => {
    const text = window.prompt(`Amount received for the deposit (₱). Asked: ${peso(p.depositPhp ?? 0)}`, String(p.depositPhp ?? ''));
    if (text == null) return;
    const amount = parseFloat(text.replace(/[₱,\s]/g, ''));
    const note = window.prompt('Note (bank, reference no.)', '') ?? '';
    run(() => markPaid(db, p.id, amount, note));
  };

  const sig = async (p: ProposalRow) => {
    if (!p.signaturePath) return;
    try {
      window.open(await signatureUrl(db, p.signaturePath), '_blank', 'noopener');
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <section className="card">
      <h2>Online proposal link</h2>
      <More>
        The client opens the link on a phone, sees what the electric bill would cost against owning the system, the savings before and after net metering and a day with the system, compares Good, Better and Best at the quoted prices, accepts one, signs on screen and pays the deposit. No
        sign-in for the client. Prices are frozen as quoted; the link ends on the quote's valid-until date.
      </More>

      {canEdit && (
        <div className="row">
          <label className="grow">
            Quote
            <Select value={quoteId} onChange={(e) => setQuoteId(e.target.value)} disabled={!sendable.length}>
              {!sendable.length && <option value="">Make a PDF quote first (not a DRAFT, not expired)</option>}
              {sendable.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.quoteNo} · {q.option} · {peso(q.totalPhp)} · valid until {q.validUntil}
                </option>
              ))}
            </Select>
          </label>
          <label>
            Deposit
            <div className="with-unit">
              <input type="number" min={0} max={100} step={5} value={pctText} onChange={(e) => setPctText(e.target.value)} style={{ width: 80 }} />
              <span>%</span>
            </div>
          </label>
          <button className="primary" disabled={busy || !quoteId} onClick={make} style={{ alignSelf: 'flex-end' }}>
            Make link
          </button>
        </div>
      )}
      {canEdit && (
        <More>
          A quote with a payment schedule (turnkey pricing) asks the client for its payment 1 (deposit at signing), the same amount the quote shows; the % is used only for quotes without one.
        </More>
      )}
      {canEdit && <ProposalPageSettingsForm db={db} companyId={companyId} isOwner={isOwner} value={page} onChange={setPage} />}
      {made && (
        <div className="banner pass">
          Link ready. Send it to the client by Messenger, Viber, SMS or email:{' '}
          <span className="proposal-link">{made}</span>{' '}
          <button className="ghost small" onClick={() => copy(made)}>
            {copied === made ? 'Copied' : 'Copy'}
          </button>
          {replaced > 0 && (
            <div className="small">
              {replaced === 1 ? 'The older link' : `${replaced} older links`} for this client {replaced === 1 ? 'is' : 'are'} now closed and point{replaced === 1 ? 's' : ''} the
              client to this one.
            </div>
          )}
        </div>
      )}
      {err && <div className="banner fail">{err}</div>}

      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="quotes">
            <thead>
              <tr>
                <th>Quote</th>
                <th>Made</th>
                <th>Where it stands</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const url = proposalUrl(p.token);
                return (
                  <tr key={p.id}>
                    <td>{p.quoteNo}</td>
                    <td>{p.createdAt.slice(0, 10)}</td>
                    <td>
                      {statusLine({ ...p, today: today() })}
                      {p.signedAt && <small>Signed {new Date(p.signedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}</small>}
                    </td>
                    <td>
                      <div className="row">
                        {p.status !== 'withdrawn' && (
                          <>
                            <button className="ghost small" onClick={() => copy(url)}>
                              {copied === url ? 'Copied' : 'Copy link'}
                            </button>
                            <a className="small" href={url} target="_blank" rel="noopener">
                              Open
                            </a>
                          </>
                        )}
                        {p.signaturePath && (
                          <button className="ghost small" onClick={() => sig(p)}>
                            Signature
                          </button>
                        )}
                        {canEdit && p.status === 'accepted' && p.checkoutId && (
                          <button className="ghost small" disabled={busy} onClick={() => run(() => checkPayment(db, p.id))}>
                            Check payment
                          </button>
                        )}
                        {canEdit && p.status === 'accepted' && (
                          <button className="ghost small" disabled={busy} onClick={() => received(p)}>
                            Deposit received
                          </button>
                        )}
                        {canEdit && p.status === 'open' && (
                          <button className="ghost small danger" disabled={busy} onClick={() => run(() => withdrawProposal(db, p.id))}>
                            Withdraw
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ProposalRequests db={db} proposalIds={rows.map((p) => p.id)} canEdit={canEdit} />
      {rows.some((p) => p.acceptedOption && quotes.find((q) => q.id === p.quoteId)?.option !== p.acceptedOption) && (
        <p className="small">
          The client chose a different option from the one quoted. Select that option, make its PDF quote and use it for the contract.
        </p>
      )}

      {deposit && <DepositSettings db={db} companyId={companyId} isOwner={isOwner} deposit={deposit} pay={pay} onSaved={(d, p) => (setDeposit(d), p && setPay(p))} />}
    </section>
  );
}

function DepositSettings({
  db,
  companyId,
  isOwner,
  deposit,
  pay,
  onSaved,
}: {
  db: SupabaseClient;
  companyId: string;
  isOwner: boolean;
  deposit: { depositPct: number; instructions: string };
  pay: PaymentSettings | null;
  onSaved: (d: { depositPct: number; instructions: string }, p?: PaymentSettings) => void;
}) {
  const [pct, setPct] = useState(String(Math.round(deposit.depositPct * 1000) / 10));
  const [text, setText] = useState(deposit.instructions);
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const saveDeposit = async () => {
    setMsg(null);
    const v = parseFloat(pct);
    try {
      if (!Number.isFinite(v) || v < 0 || v > 100) throw new Error('Deposit must be from 0 to 100%');
      if (!(await saveDepositSettings(db, companyId, v / 100, text))) throw new Error('Only the owner can change these.');
      onSaved({ depositPct: v / 100, instructions: text.trim() });
      setMsg('Saved.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const saveKey = async (k: string | null) => {
    setMsg(null);
    try {
      const p = await savePaymongoKey(db, k);
      setKey('');
      onSaved(deposit, p);
      setMsg(p.connected ? `PayMongo connected (${p.livemode ? 'live' : 'test mode'}).` : 'PayMongo disconnected.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const retryWebhook = async () => {
    setMsg(null);
    try {
      const p = await connectWebhook(db);
      onSaved(deposit, p);
      setMsg(p.webhook ? 'Automatic payment confirmation is on.' : (p.webhook_error ?? 'Could not turn it on.'));
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <details style={{ marginTop: 12 }}>
      <summary>
        Deposit settings ·{' '}
        {pay?.connected ? `PayMongo connected (${pay.livemode ? 'live' : 'TEST mode'}, key ending ${pay.hint}${pay.webhook ? ', payments confirmed automatically' : ''})` : 'PayMongo not connected'}
      </summary>
      <div className="stack" style={{ marginTop: 8 }}>
        <div className="grid2">
          <label>
            Default deposit
            <div className="with-unit">
              <input type="number" min={0} max={100} step={5} value={pct} onChange={(e) => setPct(e.target.value)} disabled={!isOwner} />
              <span>%</span>
            </div>
          </label>
          <label>
            Pay-direct details shown to the client (bank, GCash number)
            <textarea value={text} onChange={(e) => setText(e.target.value)} disabled={!isOwner} maxLength={1500} placeholder="e.g. BDO Savings, Account name …, Account no. …" />
          </label>
        </div>
        {isOwner && (
          <div className="row">
            <button className="ghost small" onClick={saveDeposit}>
              Save deposit settings
            </button>
          </div>
        )}
        <div>
          <More>
            Online deposits go straight to your own PayMongo account (GCash, Maya, QR Ph, card; PayMongo charges its fee per payment). In PayMongo open
            Developers → API keys and paste the secret key. Start with the test key (sk_test_…) and switch to the live key when your account is activated.
            The key is stored on the server only; nobody can read it back.
          </More>
          {pay?.connected && (
            <p className="small">
              {pay.webhook ? (
                <>Automatic payment confirmation is on: when a client pays, the proposal shows as paid within seconds, even if they close the page.</>
              ) : (
                <>
                  {pay.webhook_error ?? 'Automatic payment confirmation is off.'} Payments still show as paid when the client comes back to the link or you press
                  Check payment.{' '}
                  {isOwner && (
                    <button className="ghost small" onClick={retryWebhook}>
                      Turn on automatic confirmation
                    </button>
                  )}
                </>
              )}
            </p>
          )}
          {isOwner ? (
            <div className="row">
              <input type="password" className="grow" placeholder="sk_test_… or sk_live_…" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
              <button className="ghost small" disabled={!key.trim()} onClick={() => saveKey(key)}>
                Connect PayMongo
              </button>
              {pay?.connected && (
                <button className="ghost small danger" onClick={() => saveKey(null)}>
                  Disconnect
                </button>
              )}
            </div>
          ) : (
            <p className="muted small">Only the owner can change deposit settings.</p>
          )}
        </div>
        {msg && <p className="small">{msg}</p>}
      </div>
    </details>
  );
}
