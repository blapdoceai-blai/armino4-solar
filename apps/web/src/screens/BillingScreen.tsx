import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { peso } from '../format';
import {
  allowanceText,
  getBilling,
  listPayments,
  listProducts,
  methodName,
  perMonth,
  perQuote,
  planActive,
  planName,
  startCheckout,
  checkPendingPayments,
  type BillingStatus,
  type Payment,
  type Product,
} from '../cloud/billing';
import { MANUAL_PAYMENT, manualAccounts, paymentReference, PLAN_PAYMENTS } from '../plan-payments';

export function BillingScreen({ db, companyId, isOwner, returned }: { db: SupabaseClient; companyId: string; isOwner: boolean; returned: 'paid' | 'cancelled' | null }) {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Manual mode (PLAN_PAYMENTS = 'manual'): the product whose GCash / bank instructions are open.
  const [manualFor, setManualFor] = useState<string | null>(null);
  const online = PLAN_PAYMENTS === 'online';

  const refresh = useCallback(() => {
    Promise.all([getBilling(db, companyId), listProducts(db), isOwner ? listPayments(db) : Promise.resolve([])])
      .then(([s, p, pay]) => {
        setStatus(s);
        setProducts(p);
        setPayments(pay);
      })
      .catch((e: Error) => setErr(e.message));
  }, [db, companyId, isOwner]);
  useEffect(refresh, [refresh]);

  // Backup for PayMongo's webhook: ask PayMongo directly about payments still pending (last 7 days),
  // now and twice more a few seconds apart; reload when one gets credited.
  const hasPending = payments.some((p) => p.status === 'pending' && Date.now() - new Date(p.createdAt).getTime() < 7 * 86_400_000);
  useEffect(() => {
    if (!isOwner || !hasPending) return;
    let tries = 0;
    let stopped = false;
    const run = () => {
      tries++;
      checkPendingPayments(db).then((n) => {
        if (!stopped && n > 0) refresh();
      });
    };
    run();
    const t = window.setInterval(() => (tries < 3 ? run() : window.clearInterval(t)), 6000);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [db, isOwner, hasPending, refresh]);

  // PayMongo confirms the payment to the server a few seconds after the buyer comes back; check again.
  const pending = payments.some((p) => p.status === 'pending' && Date.now() - new Date(p.createdAt).getTime() < 30 * 60_000);
  useEffect(() => {
    if (returned !== 'paid' || !pending) return;
    const t = window.setInterval(refresh, 4000);
    const stop = window.setTimeout(() => window.clearInterval(t), 60_000);
    return () => {
      window.clearInterval(t);
      window.clearTimeout(stop);
    };
  }, [returned, pending, refresh]);

  const buy = async (code: string) => {
    setErr(null);
    if (!online) {
      setManualFor(code);
      window.setTimeout(() => document.getElementById('manual-pay')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
      return;
    }
    setBusy(code);
    try {
      window.location.assign(await startCheckout(db, code));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };

  const nameOf = (code: string) => products.find((p) => p.code === code)?.name ?? code;
  const plans = products.filter((p) => p.kind === 'plan');
  const packs = products.filter((p) => p.kind === 'quotes');
  const active = status ? planActive(status) : false;
  const chosen = manualFor ? products.find((p) => p.code === manualFor) : undefined;
  const reference = paymentReference(companyId);

  return (
    <div className="stack">
      {returned === 'paid' && (
        <div className={`banner ${pending ? 'warn' : 'pass'}`}>
          {pending ? 'Thank you. Waiting for PayMongo to confirm your payment…' : 'Payment received. Thank you!'}
        </div>
      )}
      {returned === 'cancelled' && <div className="banner warn">Payment cancelled. Nothing was charged.</div>}
      {err && <div className="banner fail">{err}</div>}

      <section className="card">
        <h2>Your plan</h2>
        {!status ? (
          <p className="muted">Loading…</p>
        ) : (
          <>
            <p>
              <strong>{active ? planName(status.plan) : status.plan === 'trial' ? 'Free trial' : 'No active plan'}</strong> · {allowanceText(status)}
            </p>
            {status.plan === 'trial' && !active && (
              <p className="muted small">
                The free trial is {status.trialDays} days from sign-up, with {status.trialQuotes} client quotes and 1 user. When it ends, unused free quotes stop;
                your clients, designs and DRAFT PDFs stay, and prepaid quotes still work. To invite colleagues, choose Team.
              </p>
            )}
            <p className="muted small">
              A quote counts when its client PDF is made. DRAFT PDFs (red safety checks) are free, and making the quote again for the same client within{' '}
              {status.reissueFreeDays} days (for example after a price change) is free. Designs and safety checks are always free.
            </p>
          </>
        )}
      </section>

      <section className="card">
        <h2>Plans</h2>
        <p className="muted small">Unlimited designs and quotes, your company name on every quote, and the supplier price lists. Prices include VAT.</p>
        <div className="billing-grid">
          {plans.map((p) => (
            <Offer key={p.code} p={p} busy={busy} isOwner={isOwner} buy={buy} online={online} picked={manualFor === p.code}
              price={`${peso(p.pricePhp)}${p.months === 1 ? ' / month' : ` / ${p.months} months`}`}
              sub={p.months && p.months > 1 ? `${peso(perMonth(p) ?? 0)} a month` : null}
              action={active && status?.plan === p.plan ? 'Add time' : 'Choose'} />
          ))}
        </div>
        <p className="muted small">
          Solo is for 1 user and Team for 3. Each extra Team user is ₱1,290 a month: ask ARMINO4 to add them. For more users, Enterprise is quoted
          separately.
        </p>
      </section>

      <section className="card">
        <h2>Pay per quote</h2>
        <p className="muted small">For a few quotes a month. Prepaid quotes do not expire.</p>
        <div className="billing-grid">
          {packs.map((p) => (
            <Offer key={p.code} p={p} busy={busy} isOwner={isOwner} buy={buy} online={online} picked={manualFor === p.code} price={peso(p.pricePhp)}
              sub={p.quotes && p.quotes > 1 ? `${peso(perQuote(p) ?? 0)} a quote` : null} action="Buy" />
          ))}
        </div>
      </section>

      {!isOwner && <p className="muted">Only the company owner can pay. Ask them to open Plan &amp; billing.</p>}
      {isOwner && online && (
        <p className="muted small">Pay with GCash, Maya, QR Ph (any banking app) or card on PayMongo's secure page. PayMongo emails the receipt.</p>
      )}
      {isOwner && !online && !chosen && (
        <p className="muted small">Pay by GCash or bank transfer: choose a plan or quote pack above to see where to send it. We turn it on once we see the payment.</p>
      )}
      {isOwner && !online && chosen && <ManualPayment product={chosen} reference={reference} close={() => setManualFor(null)} />}

      {isOwner && payments.length > 0 && (
        <section className="card">
          <h2>Payments</h2>
          <div className="table-wrap">
            <table className="quotes">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>For</th>
                  <th>Paid with</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td>{(p.paidAt ?? p.createdAt).slice(0, 10)}</td>
                    <td>{nameOf(p.productCode)}</td>
                    <td>{methodName(p.method)}</td>
                    <td className="num">{peso(p.amountPhp)}</td>
                    <td>
                      <span className={`pill ${p.status === 'paid' ? 'pass' : 'warn'}`}>{p.status === 'paid' ? 'Paid' : 'Not completed'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function ManualPayment({ product, reference, close }: { product: Product; reference: string; close: () => void }) {
  const accounts = manualAccounts();
  const proof = MANUAL_PAYMENT.proofContact.trim();
  return (
    <section className="card" id="manual-pay">
      <h2>Pay by GCash or bank transfer</h2>
      <p>
        <strong>{product.name}</strong> · <strong>{peso(product.pricePhp)}</strong>
      </p>
      <ol className="small">
        {accounts.length > 0 ? (
          <li>
            Send exactly {peso(product.pricePhp)} to one of these:
            <ul>
              {accounts.map((a) => (
                <li key={a.label}>
                  <strong>{a.label}:</strong> {a.lines.join(' · ')}
                </li>
              ))}
            </ul>
          </li>
        ) : (
          <li>Press the Help button at the top of the page and ask for our GCash or bank details. We reply with where to send {peso(product.pricePhp)}.</li>
        )}
        <li>
          Write <strong>{reference}</strong> in the message or reference box of your transfer.
        </li>
        <li>
          Send a screenshot of the receipt with {reference} and "{product.name}" through the Help button{proof ? ` or to ${proof}` : ''}.
        </li>
        <li>We turn on your plan or add your quotes once we see the payment. This page shows it when it is done.</li>
      </ol>
      <p className="muted small">Online payment by card, Maya and QR Ph is coming soon.</p>
      <button className="ghost small" onClick={close}>
        Close
      </button>
    </section>
  );
}

function Offer(props: { p: Product; price: string; sub: string | null; action: string; busy: string | null; isOwner: boolean; buy: (code: string) => void; online: boolean; picked: boolean }) {
  const { p, price, sub, action, busy, isOwner, buy, online, picked } = props;
  return (
    <div className="offer">
      <strong>{p.name}</strong>
      <div className="offer-price">{price}</div>
      {sub && <small className="muted">{sub}</small>}
      {p.note && <small className="muted">{p.note}</small>}
      <button className="primary small" disabled={!isOwner || !!busy} onClick={() => buy(p.code)}>
        {busy === p.code ? 'Opening PayMongo…' : online ? action : picked ? 'Shown below' : action}
      </button>
    </div>
  );
}
