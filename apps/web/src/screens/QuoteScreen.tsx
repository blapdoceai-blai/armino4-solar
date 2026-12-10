import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { paybackYears, utilityShort } from '@armino4/solar-engine';
import type { Computed } from '../compute';
import { unpricedMainItems } from '../equipment';
import { peso, peso2, pct } from '../format';
import type { ProjectState, QuoteTermsInput } from '../state';
import { PriceAlertsCard } from './PriceAlertsCard';
import { clientPdfPath, createQuote, listQuotes, quotePdfUrl, recentPricePerKwp, saveQuoteRates, setQuoteStatus, type QuoteRow } from '../cloud/api';
import { PricingFields, TurnkeyPanel } from './PricingCard';
import { allowanceText, getBilling, quotesLeft, type BillingStatus } from '../cloud/billing';
import { ProposalsCard } from './ProposalsCard';
import { QUOTES_CHANGED } from '../cloud/use-client-progress';
import { ReviseCard } from './ReviseCard';
import { FinancingCard } from './FinancingCard';
import { NumberField } from '../NumberField';
import { clientQuoteTerms, manilaToday, optionQuoteRows, useCompanyQuoteRates } from '../option-prices';
import { hasLaborRates, hasPermitRates, laborBasis, NO_RATES, permitsBasis, priceSources, RECOMMENDED_RATES, type CompanyRates } from '../quote-terms';

interface Props {
  p: ProjectState;
  c: Computed;
  set: (fn: (p: ProjectState) => ProjectState) => void;
  goto: (tab: 'checks' | 'billing' | 'sizing' | 'company') => void;
  /** Absent in the local preview: totals only, no PDF. */
  cloud?: { db: SupabaseClient; canEdit: boolean; dirty: boolean; companyId: string; isOwner: boolean };
}

const today = manilaToday;

function Num({ label, value, onChange, unit, step = 1 }: { label: string; value: number; onChange: (v: number) => void; unit: string; step?: number }) {
  return (
    <label>
      {label}
      <div className="with-unit">
        <NumberField min={0} step={step} value={value} onChange={onChange} />
        <span>{unit}</span>
      </div>
    </label>
  );
}

export function QuoteScreen({ p, c, set, goto, cloud }: Props) {
  // Same terms and totals as the price beside each option name on Sizing (option-prices.ts).
  const { rates, setRates, companyPricing, error: ratesErr } = useCompanyQuoteRates(cloud);
  const [recent, setRecent] = useState<number[]>([]);
  // Until this client's terms are changed, they follow the company's quote defaults (Company tab).
  const { base, t, eff, terms } = clientQuoteTerms(p, rates, companyPricing);
  const upd = (patch: Partial<QuoteTermsInput>) => set((s) => ({ ...s, quoteTerms: { ...(s.quoteTerms ?? base), ...patch } }));
  const updW = (k: keyof QuoteTermsInput['warranties'], v: string) => upd({ warranties: { ...t.warranties, [k]: v } });

  // Net metering follows the design's export mode, so the price and the savings tell the same story.
  const nmOn = p.assumptions.exportMode === 'net-metering';
  const turnkey = !!eff.pricing;
  const src = priceSources(t, rates);
  const rows = optionQuoteRows(p, c, terms);
  const sel = rows.find((r) => r.label === p.selectedOption) ?? rows[0];

  const [quotes, setQuotes] = useState<QuoteRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<{ no: string; url: string | null; clientUrl: string | null; draft: boolean; rev: number } | null>(null);
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const loadBilling = useCallback(() => {
    if (cloud) getBilling(cloud.db, cloud.companyId).then(setBilling).catch(() => setBilling(null));
  }, [cloud?.db, cloud?.companyId]);
  useEffect(loadBilling, [loadBilling]);
  const clientId = p.cloud?.clientId;
  useEffect(() => {
    if (ratesErr) setErr(ratesErr);
  }, [ratesErr]);

  useEffect(() => {
    if (cloud) recentPricePerKwp(cloud.db, cloud.companyId).then(setRecent).catch(() => setRecent([]));
  }, [cloud?.db, cloud?.companyId]);

  const refresh = useCallback(() => {
    if (cloud && clientId)
      listQuotes(cloud.db, clientId)
        .then((q) => {
          setQuotes(q);
          // The next-step guide re-reads whether a quote and a proposal link exist.
          window.dispatchEvent(new Event(QUOTES_CHANGED));
        })
        .catch((e: Error) => setErr(e.message));
  }, [cloud?.db, clientId]);
  useEffect(refresh, [refresh]);

  const selView = c.options.find((v) => v.option.label === p.selectedOption) ?? c.options[0];
  const missingPrice = selView ? unpricedMainItems(selView.bom.lines, [selView.option.panel.id, selView.option.battery.id, selView.option.inverter.id]) : [];
  const designId = p.cloud?.designIds[p.selectedOption];
  // Supplier regions (2026-12-04): items priced from a supplier outside the job's region need shipping on top.
  const shipLines = selView ? selView.bom.lines.filter((l) => l.note?.includes('add shipping')) : [];
  const blockedReason = missingPrice.length
    ? `No price yet for ${missingPrice.join(', ')}. Type it on the BOM screen (or add it to the catalog) so the quote doesn't show it at ₱0.`
    : !cloud
    ? 'Sign in and save the client to make the PDF.'
    : !cloud.canEdit
      ? 'Your role cannot make quotes.'
      : !designId
        ? 'Save the design first.'
        : cloud.dirty
          ? 'Save your changes first, so the quote matches the design you see.'
          : null;

  const make = async () => {
    if (!cloud || !designId) return;
    setBusy(true);
    setErr(null);
    setMade(null);
    try {
      const q = await createQuote(cloud.db, designId, eff);
      const url = await quotePdfUrl(cloud.db, q.pdf_path, `${q.quote_no}-detailed.pdf`).catch(() => null);
      const clientUrl = q.client_pdf_path ? await quotePdfUrl(cloud.db, q.client_pdf_path, `${q.quote_no}.pdf`).catch(() => null) : null;
      setMade({ no: q.quote_no, url, clientUrl, draft: q.draft, rev: q.revision ?? quotes.length + 1 });
      refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      loadBilling();
    }
  };

  /** `client`: the copy for the client (total only); else the detailed copy for the office and permits. */
  const open = async (q: QuoteRow, client: boolean) => {
    if (!cloud || !q.pdfPath) return;
    setErr(null);
    try {
      const path = client ? clientPdfPath(q.pdfPath) : q.pdfPath;
      window.open(await quotePdfUrl(cloud.db, path, `${q.quoteNo ?? 'quote'}${client ? '' : '-detailed'}.pdf`), '_blank', 'noopener');
    } catch (e) {
      const m = (e as Error).message;
      setErr(client && /not.?found/i.test(m) ? `Quote ${q.quoteNo} was made before the client copy existed. Make the quote again to get a copy with the total only.` : m);
    }
  };

  const move = async (q: QuoteRow, status: QuoteRow['status']) => {
    if (!cloud) return;
    setErr(null);
    try {
      await setQuoteStatus(cloud.db, q.id, status);
      refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="stack">
      {sel?.blocked && (
        <div className="banner fail">
          {p.selectedOption} has red safety checks. You can make a DRAFT PDF to discuss, but it cannot be marked as sent until the checks are fixed or an
          engineer overrides them. <a onClick={() => goto('checks')}>See checks</a>
        </div>
      )}

      <section className="card">
        <div className="row-between">
          <h2>Quote terms</h2>
          {p.quoteTerms && (
            <button
              className="link"
              title="Markup, contingency, validity, workmanship warranty and notes from the Company tab"
              onClick={() => set((s) => ({ ...s, quoteTerms: undefined }))}
            >
              Use company defaults
            </button>
          )}
        </div>
        {turnkey && eff.pricing && (
          <>
            <p className="muted small">
              Turnkey pricing (doc 07): your costs, then overhead, margin and VAT. Starts from your company pricing (Company tab); changes here apply to this client
              only.{' '}
              <button className="link" onClick={() => upd({ markupMethod: true })}>
                Use the older markup pricing
              </button>
            </p>
            <PricingFields p={eff.pricing} set={(pricing) => upd({ pricing })} perQuote />
            <div className="grid4" style={{ maxWidth: 260 }}>
              <Num label="Valid for" value={t.validityDays} onChange={(v) => upd({ validityDays: Math.max(1, Math.round(v)) })} unit="days" />
            </div>
          </>
        )}
        {!turnkey && (
        <>
        <p className="muted small">
          Older markup pricing.{' '}
          <button className="link" onClick={() => upd({ markupMethod: false })}>
            Use turnkey pricing (margin, VAT and payment milestones)
          </button>
        </p>
        <div className="grid4">
          <Num label="Markup on equipment" value={Math.round(t.markupPct * 1000) / 10} onChange={(v) => upd({ markupPct: v / 100 })} unit="%" step={0.5} />
          <Num
            label={`Installation labour · ${p.selectedOption}`}
            value={sel ? sel.totals.laborPhp : eff.laborPhp}
            onChange={(v) => upd({ laborPhp: v, laborManual: true })}
            unit="₱"
            step={1000}
          />
          <Num
            label={`Permits and processing · ${p.selectedOption}`}
            value={sel ? sel.totals.permitsPhp : eff.permitsPhp}
            onChange={(v) => upd({ permitsPhp: v, permitsManual: true })}
            unit="₱"
            step={1000}
          />
          <Num label="Contingency" value={Math.round(t.contingencyPct * 1000) / 10} onChange={(v) => upd({ contingencyPct: v / 100 })} unit="%" step={0.5} />
          <Num label="Valid for" value={t.validityDays} onChange={(v) => upd({ validityDays: Math.max(1, Math.round(v)) })} unit="days" />
        </div>
        <div className="muted small terms-source">
          <p>
            Labour:{' '}
            {src.labor === 'typed' ? (
              <>
                typed for this quote, same for every option.{' '}
                <button className="link" onClick={() => upd({ laborManual: false })}>
                  Use the {hasLaborRates(rates ?? NO_RATES) ? 'standard rate' : 'recommendation'}
                </button>
              </>
            ) : (
              <>
                {src.labor === 'company' ? 'your standard rate' : 'app recommendation'}, {sel && eff.laborRates ? laborBasis(eff.laborRates, sel.kWp, sel.totals.equipmentPhp) : ''}, rounded up to
                ₱100. Each option uses its own size and cost. Type a price to change it.
              </>
            )}
          </p>
          <p>
            Permits:{' '}
            {src.permits === 'typed' ? (
              <>
                typed for this quote.{' '}
                <button className="link" onClick={() => upd({ permitsManual: false })}>
                  Use the {hasPermitRates(rates ?? NO_RATES) ? 'standard price' : 'recommendation'}
                </button>
              </>
            ) : (
              <>
                {src.permits === 'company' ? 'your standard price' : 'app recommendation'}, {sel && eff.permitRates ? permitsBasis(eff.permitRates, sel.totals.equipmentPhp) : ''}, rounded up to ₱100.
                Type a price to change it.
              </>
            )}
          </p>
          {(src.labor === 'recommended' || src.permits === 'recommended') && (
            <p>
              The app recommendation (labour 10%, permits 4% of the equipment cost) is a starting rule of thumb, not a market survey. Set your own under "Your
              standard prices" so every quote starts with them.
            </p>
          )}
        </div>
        <p className="muted small">
          Markup applies to equipment only; contingency applies to equipment, markup, labour and permits. The client sees equipment and markup as one line.
        </p>
        </>
        )}
      </section>

      {turnkey && eff.pricing && (
        <ReviseCard
          rows={rows}
          selected={p.selectedOption}
          pricing={eff.pricing}
          netMetering={nmOn}
          setNetMetering={(on) => set((s) => ({ ...s, assumptions: { ...s.assumptions, exportMode: on ? 'net-metering' : 'zero' } }))}
          setDiscount={(d) => upd({ pricing: { ...eff.pricing!, discountPhp: d > 0 ? d : undefined } })}
          selectOption={(label) => set((s) => ({ ...s, selectedOption: label as typeof s.selectedOption }))}
          quotes={quotes}
          exportCreditPhpPerKwh={p.assumptions.exportCreditPhpPerKwh}
          utility={utilityShort(p.assumptions)}
          gotoSizing={() => goto('sizing')}
          gotoCompany={cloud?.isOwner ? () => goto('company') : undefined}
        />
      )}

      {!turnkey && cloud && rates && <RatesCard rates={rates} cloud={cloud} onSaved={setRates} />}

      <section className="card">
        <h2>Price per option</h2>
        <div className="table-wrap">
          <table className="quotes">
            <thead>
              <tr>
                <th>Option</th>
                <th className="num">Materials (cost)</th>
                <th className="num">{turnkey ? 'Total cost' : 'Markup'}</th>
                <th className="num">{turnkey ? 'Overhead + margin' : 'Labour + permits'}</th>
                <th className="num">{turnkey ? 'VAT' : 'Contingency'}</th>
                <th className="num">Client price</th>
                <th className="num">Saving/month</th>
                <th className="num">Payback</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className={r.label === p.selectedOption ? 'selected' : ''}>
                  <td>
                    <button className="link" onClick={() => set((s) => ({ ...s, selectedOption: r.label }))}>
                      {r.label}
                    </button>
                    {r.blocked && <span className="pill fail">red checks</span>}
                  </td>
                  {r.totals.turnkey ? (
                    <>
                      <td className="num">{peso(r.totals.turnkey.costLines[0]!.amountPhp)}</td>
                      <td className="num">{peso(r.totals.turnkey.totalCostPhp)}</td>
                      <td className="num">{peso(r.totals.markupPhp)}</td>
                      <td className="num">{peso(r.totals.vatPhp ?? 0)}</td>
                    </>
                  ) : (
                    <>
                      <td className="num">{peso(r.totals.equipmentPhp)}</td>
                      <td className="num">{peso(r.totals.markupPhp)}</td>
                      <td className="num">{peso(r.totals.laborPhp + r.totals.permitsPhp)}</td>
                      <td className="num">{peso(r.totals.contingencyPhp)}</td>
                    </>
                  )}
                  <td className="num">
                    <strong>{peso2(r.totals.totalPhp)}</strong>
                  </td>
                  <td className="num">{peso(r.saving)}</td>
                  <td className="num">{paybackYears(r.totals.totalPhp, r.saving) ?? 'n/a'} y</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {sel && !turnkey && (
          <p className="muted small">
            Markup and contingency on {p.selectedOption}: {peso(sel.totals.totalPhp - sel.totals.equipmentPhp - sel.totals.laborPhp - sel.totals.permitsPhp)} (
            {pct((sel.totals.totalPhp - sel.totals.equipmentPhp - sel.totals.laborPhp - sel.totals.permitsPhp) / Math.max(1, sel.totals.totalPhp))} of the
            price). Payback here is on the client price.
          </p>
        )}
        <p className="muted small">
          {p.assumptions.exportMode === 'net-metering'
            ? `Savings include the net-metering credit for exported surplus at ₱${p.assumptions.exportCreditPhpPerKwh.toFixed(2)}/kWh (${p.assumptions.exportCreditDate}). The quote says so and adds a "Net-metering credit" line. Change it under Project & assumptions.`
            : 'Savings assume zero export (no net metering). Switch to net metering under Project & assumptions if the client will apply for it.'}
        </p>
      </section>

      {turnkey && sel?.totals.turnkey && eff.pricing && (
        <TurnkeyPanel label={p.selectedOption} tk={sel.totals.turnkey} pricing={eff.pricing} workmanship={t.warranties.workmanship} recent={recent} />
      )}

      <FinancingCard
        plans={t.financing}
        onChange={(financing) => upd({ financing })}
        options={rows.map((r) => ({ label: r.label, totalPhp: r.totals.totalPhp, saving: r.saving }))}
        selected={p.selectedOption}
      />

      <section className="card">
        <h2>Warranties and notes</h2>
        <p className="muted small">Leave a warranty blank to print "Per manufacturer's warranty". Only write terms you have from the supplier's warranty card.</p>
        <div className="grid2">
          <label>
            Solar panels
            <input placeholder="e.g. 12 years product, 30 years output" value={t.warranties.panels ?? ''} onChange={(e) => updW('panels', e.target.value)} />
          </label>
          <label>
            Inverter
            <input value={t.warranties.inverter ?? ''} onChange={(e) => updW('inverter', e.target.value)} />
          </label>
          <label>
            Battery
            <input value={t.warranties.battery ?? ''} onChange={(e) => updW('battery', e.target.value)} />
          </label>
          <label>
            Workmanship (yours)
            <input placeholder="e.g. 2 years on installation" value={t.warranties.workmanship ?? ''} onChange={(e) => updW('workmanship', e.target.value)} />
          </label>
        </div>
        <label>
          Notes on the quote
          <textarea placeholder="Payment terms, inclusions, exclusions…" value={t.notes ?? ''} onChange={(e) => upd({ notes: e.target.value })} />
        </label>
      </section>

      <section className="card" id="step-quote">
        <div className="row-between">
          <h2>PDF quote · {p.selectedOption}</h2>
          <button className="primary" disabled={!!blockedReason || busy} onClick={make}>
            {busy ? 'Making the PDF…' : sel?.blocked ? 'Make DRAFT PDF' : 'Make PDF quote'}
          </button>
        </div>
        {blockedReason && <p className="muted small">{blockedReason}</p>}
        {shipLines.length > 0 && (
          <div className="banner warn">
            No supplier in this job's region has {shipLines.map((l) => l.description).join(', ')}. These are priced from another region: add shipping to the
            price (BOM screen or an extra line) before you send the quote.
          </div>
        )}
        {billing && (
          <p className={`small ${quotesLeft(billing) === 0 ? 'danger' : 'muted'}`}>
            {allowanceText(billing).replace(' under Plan & billing.', '.')}{' '}
            <button className="link" onClick={() => goto('billing')}>
              Plan &amp; billing
            </button>
            {quotesLeft(billing) === 0 && ' New versions for this client stay free: its purchasing list is already open.'}
          </p>
        )}
        {err && <div className="banner fail">{err}</div>}
        {made && (
          <div className={`banner ${made.draft ? 'warn' : 'pass'}`}>
            Quote {made.no}{made.rev > 1 ? ` Rev ${made.rev}` : ''} is ready{made.draft ? ' as a DRAFT' : ''}.{made.rev > 1 ? ' Send a new proposal link below: it replaces the old one.' : ''}{' '}
            {made.clientUrl && (
              <a href={made.clientUrl} target="_blank" rel="noopener">
                Client copy (total only)
              </a>
            )}
            {made.clientUrl && made.url && ' · '}
            {made.url && (
              <a href={made.url} target="_blank" rel="noopener">
                {made.clientUrl ? 'Detailed copy (with line prices)' : 'Download the PDF'}
              </a>
            )}
          </div>
        )}
        <p className="muted small">The server prices the saved design from its purchasing list, so the PDF matches what was saved, with the prices kept as of today.</p>
        <p className="muted small">
          Each quote comes in two copies. <b>Client copy</b>: send this one; it describes everything included (equipment, wiring, labour, permits, net metering) with the total price only, so no single line can be shopped around. <b>Detailed copy</b>: the amount of each line, for your office and the permit papers.
        </p>

        {quotes.length > 0 && (
          <div className="table-wrap">
            <table className="quotes">
              <thead>
                <tr>
                  <th>Quote</th>
                  <th>Option</th>
                  <th>Date</th>
                  <th>Valid until</th>
                  <th className="num">Total</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {quotes.map((q) => (
                  <tr key={q.id}>
                    <td>
                      {q.quoteNo ?? q.id.slice(0, 8)}
                      {q.revision > 1 && <span className="tag">Rev {q.revision}</span>}
                      {q.draft && <span className="tag">DRAFT PDF</span>}
                    </td>
                    <td>{q.option}</td>
                    <td>{q.issuedOn}</td>
                    <td>{q.validUntil}</td>
                    <td className="num">{peso2(q.totalPhp)}</td>
                    <td>{q.status}</td>
                    <td>
                      <div className="row">
                        {q.pdfPath && (
                          <>
                            <button className="ghost small" onClick={() => open(q, true)} title="For the client: every part of the work described, the total only">
                              Client PDF
                            </button>
                            <button className="ghost small" onClick={() => open(q, false)} title="For your office and permits: the amount of each price line">
                              Detailed PDF
                            </button>
                          </>
                        )}
                        {cloud?.canEdit && q.status === 'draft' && !q.draft && (
                          <button className="ghost small" onClick={() => move(q, 'sent')}>
                            Mark sent
                          </button>
                        )}
                        {cloud?.canEdit && q.status === 'sent' && (
                          <>
                            <button className="ghost small" onClick={() => move(q, 'approved')}>
                              Approved
                            </button>
                            <button className="ghost small" onClick={() => move(q, 'rejected')}>
                              Rejected
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {cloud && clientId && <PriceAlertsCard key={quotes.map((q) => q.id + q.status).join()} db={cloud.db} clientId={clientId} canEdit={cloud.canEdit} />}

      {cloud && clientId && (
        <div id="step-send">
        <ProposalsCard db={cloud.db} clientId={clientId} companyId={cloud.companyId} quotes={quotes} canEdit={cloud.canEdit} isOwner={cloud.isOwner} onChanged={refresh} />
        </div>
      )}
    </div>
  );
}

export function RatesCard({
  rates,
  cloud,
  onSaved,
}: {
  rates: CompanyRates;
  cloud: { db: SupabaseClient; companyId: string; isOwner: boolean };
  onSaved: (r: CompanyRates) => void;
}) {
  // Nothing set yet: start the form from the app's recommendation so saving it is one click.
  const notSet = !hasLaborRates(rates) && !hasPermitRates(rates);
  const start = notSet ? { ...rates, ...RECOMMENDED_RATES } : rates;
  const [r, setR] = useState(start);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setR(start), [rates]);
  const changed =
    notSet ||
    r.laborPerKwpPhp !== rates.laborPerKwpPhp ||
    r.laborFixedPhp !== rates.laborFixedPhp ||
    r.laborPct !== rates.laborPct ||
    r.permitsPhp !== rates.permitsPhp ||
    r.permitsPct !== rates.permitsPct;
  const save = async () => {
    setMsg(null);
    const next = { ...r, updatedOn: today() };
    try {
      if (!(await saveQuoteRates(cloud.db, cloud.companyId, next))) throw new Error('Only the owner can change the standard prices.');
      onSaved(next);
      setMsg('Saved. New quotes start with these.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <section className="card">
      <div className="row-between">
        <h2>Your standard prices</h2>
        {cloud.isOwner && (
          <button className="ghost small" disabled={!changed} onClick={save}>
            Save standard prices
          </button>
        )}
      </div>
      <div className="grid4">
        <Num label="Labour: % of equipment" value={Math.round(r.laborPct * 1000) / 10} onChange={(v) => setR({ ...r, laborPct: Math.min(100, v) / 100 })} unit="%" step={0.5} />
        <Num label="Labour: per kWp" value={r.laborPerKwpPhp} onChange={(v) => setR({ ...r, laborPerKwpPhp: v })} unit="₱/kWp" step={500} />
        <Num label="Labour: fixed per job" value={r.laborFixedPhp} onChange={(v) => setR({ ...r, laborFixedPhp: v })} unit="₱" step={1000} />
        <Num label="Permits: % of equipment" value={Math.round(r.permitsPct * 1000) / 10} onChange={(v) => setR({ ...r, permitsPct: Math.min(100, v) / 100 })} unit="%" step={0.5} />
        <Num label="Permits: fixed amount" value={r.permitsPhp} onChange={(v) => setR({ ...r, permitsPhp: v })} unit="₱" step={1000} />
      </div>
      <p className="muted small">
        Use a percent, an amount, or both; set the others to 0. Labour = % of the option's equipment cost + per kWp × its kWp + the fixed fee (mobilisation,
        inverter and battery setup, testing). Permits = % of equipment + the fixed amount. Both round up to ₱100, prefill every quote for your company, and
        stay editable on each quote.
        {notSet ? ' Shown: the app recommendation (labour 10%, permits 4%). Change it and save to make it yours.' : ''}
        {rates.updatedOn ? ` Last set ${rates.updatedOn}.` : ' Not set yet.'}
        {!cloud.isOwner && ' Only the owner can change them.'}
      </p>
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}
