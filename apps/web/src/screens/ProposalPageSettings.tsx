// Doc 08 §2 inputs for the client proposal page, set per link with company defaults, plus §10 service terms
// and the client's Save / Book site visit requests (migration 48).
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getProposalPageDefaults,
  listProposalRequests,
  saveProposalPageDefaults,
  setProposalRequestStatus,
  type ProposalPageSettings,
  type ProposalRequestRow,
  type ServiceTermsRow,
} from '../cloud/proposals';
import { More } from '../More';
import { Select } from '../Select';

/** Doc 08 §2 / engine DEFAULT_PROPOSAL_SETTINGS. */
export const DEFAULT_PAGE_SETTINGS: ProposalPageSettings = {
  escalation: 0.05,
  netMeteringWaitMonths: 6,
  fixedChargesPhp: 25.76, // Meralco Nov 2026 (₱6 metering + ₱17 supply + VAT), same as Sizing and Near-zero
  degradation: 0.004,
  netMetering: true,
  loadProfile: 'residential',
  financing: { downPct: 0.2, months: 36, annualRate: 0 },
  batteryReplacementYear: 15,
  omPhpPerYear: 0,
  showPriceBreakdown: false,
};

const n = (s: string) => (s.trim() === '' ? NaN : Number(s));

/** The form for one link. `value` is what createProposal sends. */
export function ProposalPageSettingsForm({
  db,
  companyId,
  isOwner,
  value,
  onChange,
}: {
  db: SupabaseClient;
  companyId: string;
  isOwner: boolean;
  value: ProposalPageSettings;
  onChange: (s: ProposalPageSettings) => void;
}) {
  const [ready, setReady] = useState(true);
  const [service, setService] = useState<ServiceTermsRow>({});
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    getProposalPageDefaults(db, companyId)
      .then((d) => {
        setReady(d.ready);
        setService(d.service);
        onChange({ ...DEFAULT_PAGE_SETTINGS, ...d.defaults });
      })
      .catch((e: Error) => setMsg(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, companyId]);

  const set = <K extends keyof ProposalPageSettings>(k: K, v: ProposalPageSettings[K]) => onChange({ ...value, [k]: v });
  const fin = value.financing;
  const saveDefaults = async () => {
    setMsg(null);
    try {
      const ok = await saveProposalPageDefaults(db, companyId, { proposal_defaults: value, service_terms: service });
      setMsg(ok ? 'Saved as your company defaults.' : 'Only the owner can change company defaults.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const num = (label: string, v: number, onV: (x: number) => void, opts: { step?: number; unit?: string; width?: number } = {}) => (
    <label>
      {label}
      <div className="with-unit">
        <input type="number" step={opts.step ?? 1} defaultValue={Number.isFinite(v) ? v : ''} key={`${label}-${v}`} onBlur={(e) => onV(n(e.target.value))} style={{ width: opts.width ?? 90 }} />
        {opts.unit && <span>{opts.unit}</span>}
      </div>
    </label>
  );

  return (
    <details className="pp-settings">
      <summary>Client page numbers (bill, net metering, financing)</summary>
      {!ready && <div className="banner warn">Paste migration48_proposal_page.sql in Supabase to keep company defaults and service terms. The link still works with the defaults below.</div>}
      <More>The client sees every one of these in the assumptions list. Fixed charges: read them off the client's electric bill.</More>
      <div className="row">
        {num('Fixed charges', value.fixedChargesPhp, (x) => set('fixedChargesPhp', x), { unit: '₱/month' })}
        {num('Rate rise', Math.round(value.escalation * 1000) / 10, (x) => set('escalation', x / 100), { step: 0.5, unit: '%/yr' })}
        {num('Export credit', value.exportCreditPhpPerKwh ?? NaN, (x) => onChange({ ...value, exportCreditPhpPerKwh: Number.isFinite(x) ? x : undefined }), {
          step: 0.01,
          unit: '₱/kWh (blank: design)',
          width: 80,
        })}
      </div>
      <div className="row">
        {num('Net metering wait (if on the quote)', value.netMeteringWaitMonths, (x) => set('netMeteringWaitMonths', x), { unit: 'months', width: 60 })}
        <label>
          Daily use pattern
          <Select value={value.loadProfile} onChange={(e) => set('loadProfile', e.target.value as ProposalPageSettings['loadProfile'])}>
            <option value="residential">Typical home</option>
            <option value="home-office">Someone works from home</option>
            <option value="commercial-daytime">Daytime business</option>
          </Select>
        </label>
      </div>
      <div className="row">
        <label className="pp-check">
          <input type="checkbox" checked={value.showPriceBreakdown === true} onChange={(e) => set('showPriceBreakdown', e.target.checked)} />
          <span>Show the price of each line (Inverter, Battery, Net metering…) to the client</span>
        </label>
      </div>
      <More>Off (the default): the client sees each option's total price, the payments and a description of everything included, but no amount per line.</More>
      <div className="row">
        <label className="pp-check">
          <input type="checkbox" checked={!!fin} onChange={(e) => set('financing', e.target.checked ? (DEFAULT_PAGE_SETTINGS.financing ?? null) : null)} />
          <span>Show a financing example</span>
        </label>
        {fin && (
          <>
            {num('Down', Math.round(fin.downPct * 100), (x) => set('financing', { ...fin, downPct: x / 100 }), { unit: '%', width: 60 })}
            {num('Months', fin.months, (x) => set('financing', { ...fin, months: x }), { width: 60 })}
            {num('Interest', Math.round(fin.annualRate * 10000) / 100, (x) => set('financing', { ...fin, annualRate: x / 100 }), { step: 0.01, unit: '%/yr', width: 70 })}
          </>
        )}
      </div>
      <div className="row">
        {num('Battery replaced in year', value.batteryReplacementYear, (x) => set('batteryReplacementYear', x), { unit: '(0 = not counted)', width: 60 })}
        {num('Maintenance plan', value.omPhpPerYear, (x) => set('omPhpPerYear', x), { unit: '₱/yr from year 2', width: 90 })}
        {num('Panel loss', Math.round(value.degradation * 1000) / 10, (x) => set('degradation', x / 100), { step: 0.1, unit: '%/yr', width: 60 })}
      </div>
      <h3>Service promise shown to clients</h3>
      <div className="row">
        {num('Workmanship warranty', service.workmanship_yr ?? NaN, (x) => setService({ ...service, workmanship_yr: Number.isFinite(x) ? x : undefined }), { unit: 'years', width: 60 })}
        {num('Answer within', service.response_hr ?? NaN, (x) => setService({ ...service, response_hr: Number.isFinite(x) ? x : undefined }), { unit: 'hours', width: 60 })}
        {num('On site within', service.onsite_hr ?? NaN, (x) => setService({ ...service, onsite_hr: Number.isFinite(x) ? x : undefined }), { unit: 'hours', width: 60 })}
        <label className="pp-check">
          <input type="checkbox" checked={!!service.monitoring} onChange={(e) => setService({ ...service, monitoring: e.target.checked })} />
          <span>Monitoring included</span>
        </label>
      </div>
      <label>
        What your service covers
        <input defaultValue={service.coverage ?? ''} key={service.coverage ?? ''} maxLength={1000} onBlur={(e) => setService({ ...service, coverage: e.target.value.trim() || undefined })} />
      </label>
      {isOwner && ready && (
        <button className="ghost" onClick={saveDefaults}>
          Save as company defaults (and service promise)
        </button>
      )}
      {!isOwner && <p className="small muted">The service promise comes from the company settings; the owner can change it.</p>}
      {msg && <p className="small">{msg}</p>}
    </details>
  );
}

/** Save / Book site visit requests from this client's proposal links. */
export function ProposalRequests({ db, proposalIds, canEdit }: { db: SupabaseClient; proposalIds: string[]; canEdit: boolean }) {
  const [rows, setRows] = useState<ProposalRequestRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const key = proposalIds.join(',');
  const load = () => listProposalRequests(db, proposalIds).then(setRows).catch((e: Error) => setErr(e.message));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load(), [db, key]);
  if (!rows.length && !err) return null;
  return (
    <div className="pp-requests">
      <h3>From the client's page</h3>
      {err && <div className="banner fail">{err}</div>}
      <ul className="small">
        {rows.map((r) => (
          <li key={r.id} className={r.status === 'new' ? '' : 'muted'}>
            <strong>{r.kind === 'visit' ? `Site visit wanted ${r.preferredDate} (${r.preferredTime})` : 'Saved the proposal'}</strong> ·{' '}
            {[r.name, r.mobile, r.email].filter(Boolean).join(', ')}
            {r.note ? ` · "${r.note}"` : ''} · {new Date(r.createdAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}
            {canEdit && r.status === 'new' && (
              <button className="ghost small" onClick={() => setProposalRequestStatus(db, r.id, 'done').then(load, (e: Error) => setErr(e.message))}>
                Done
              </button>
            )}
            {r.status === 'done' && ' · done'}
          </li>
        ))}
      </ul>
    </div>
  );
}
