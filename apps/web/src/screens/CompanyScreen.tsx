import { RegionSelect } from '../RegionSelect';
import { publicOrigin } from '../cloud/public-url';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Profile } from '../cloud/api';
import { getPricingDefaults, getQuoteRates, saveQuoteRates } from '../cloud/api';
import { clampOldPriceDays, DEFAULT_OLD_PRICE_DAYS, MAX_OLD_PRICE_DAYS, MIN_OLD_PRICE_DAYS } from '../old-prices';
import { PricingDefaultsCard } from './PricingCard';
import { RoughRatesCard } from './RoughRatesCard';
import {
  displayName,
  inviteMember,
  inviteMessage,
  listInvites,
  listMembers,
  logoProblem,
  logoUrl,
  removeLogo,
  removeMember,
  revokeInvite,
  roleName,
  saveCompany,
  setMemberRole,
  TEAM_ROLES,
  updateMyProfile,
  uploadLogo,
  type CompanyInfo,
  type Invite,
  type Member,
  type TeamRole,
} from '../cloud/company';
import { DEFAULT_TERMS } from '@armino4/solar-engine';
import type { CompanyRates } from '../quote-terms';
import { RatesCard } from './QuoteScreen';
import { NumberField } from '../NumberField';
import { RemindersCard } from './RemindersCard';
import { More } from '../More';
import { Select } from '../Select';

interface Props {
  db: SupabaseClient;
  profile: Profile;
  /** Reload the signed-in profile (header name and logo) after a change. */
  refresh: () => Promise<void>;
  /** Opens the setup guide (owners). */
  openGuide?: () => void;
}

const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10); // Manila
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });

/** Company tab: details and logo clients see, quote defaults, standard prices, the team and your own details. */
export function CompanyScreen({ db, profile, refresh, openGuide }: Props) {
  const isOwner = profile.role === 'owner';
  const [rates, setRates] = useState<CompanyRates | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pricing, setPricing] = useState<Awaited<ReturnType<typeof getPricingDefaults>> | null>(null);
  useEffect(() => {
    getQuoteRates(db, profile.companyId).then(setRates).catch((e: Error) => setErr(e.message));
    getPricingDefaults(db, profile.companyId).then(setPricing).catch((e: Error) => setErr(e.message));
  }, [db, profile.companyId]);

  return (
    <div className="stack">
      {!isOwner && <div className="banner warn">Only the owner can change the company details, logo, prices and team. You can change your own name and licence below.</div>}
      {err && <div className="banner fail">{err}</div>}
      {openGuide && (
        <p className="muted small">
          New here, or adding things step by step?{' '}
          <button className="link" onClick={openGuide}>
            Open the setup guide
          </button>
        </p>
      )}
      <DetailsCard db={db} profile={profile} isOwner={isOwner} refresh={refresh} />
      <LogoCard db={db} company={profile.company} isOwner={isOwner} refresh={refresh} />
      {rates && <DefaultsCard db={db} companyId={profile.companyId} rates={rates} isOwner={isOwner} onSaved={setRates} />}
      {pricing && (
        <PricingDefaultsCard
          db={db}
          companyId={profile.companyId}
          isOwner={isOwner}
          start={pricing}
          onSaved={(p) => setPricing({ pricing: p, updatedOn: new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10), set: true })}
        />
      )}
      {rates && <RatesCard rates={rates} cloud={{ db, companyId: profile.companyId, isOwner }} onSaved={setRates} />}
      <RoughRatesCard db={db} companyId={profile.companyId} isOwner={isOwner} />
      <TeamCard db={db} profile={profile} isOwner={isOwner} />
      <RemindersCard db={db} profile={profile} />
      <MeCard db={db} profile={profile} refresh={refresh} />
    </div>
  );
}

function Field({ label, value, onChange, disabled, placeholder, hint, max = 200 }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; placeholder?: string; hint?: string; max?: number }) {
  return (
    <label>
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder={placeholder} maxLength={max} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function DetailsCard({ db, profile, isOwner, refresh }: { db: SupabaseClient; profile: Profile; isOwner: boolean; refresh: () => Promise<void> }) {
  const [c, setC] = useState<CompanyInfo>(profile.company);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setC(profile.company), [profile.company]);
  const o = profile.company;
  const changed = c.name !== o.name || c.brandName !== o.brandName || c.address !== o.address || c.contact !== o.contact || c.tin !== o.tin || c.region !== o.region;
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await saveCompany(db, c);
      await refresh();
      setMsg({ ok: true, text: 'Saved. New quotes, proposals, drawings and the client portal show these details.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const set = (k: keyof CompanyInfo) => (v: string) => setC({ ...c, [k]: v });
  return (
    <section className="card">
      <div className="row-between">
        <h2>Company details</h2>
        {isOwner && (
          <button className="primary small" disabled={!changed || busy || c.name.trim().length < 2} onClick={save}>
            Save details
          </button>
        )}
      </div>
      <div className="grid2">
        <Field label="Registered name" value={c.name} onChange={set('name')} disabled={!isOwner} max={120} hint="As registered with DTI or SEC." />
        <Field
          label="Name clients see"
          value={c.brandName}
          onChange={set('brandName')}
          disabled={!isOwner}
          max={120}
          placeholder={c.name}
          hint="Printed on quotes, proposals, drawings and the client portal. Blank uses the registered name."
        />
        <Field label="Address" value={c.address} onChange={set('address')} disabled={!isOwner} max={300} placeholder="Street, barangay, city" />
        <Field label="Contact" value={c.contact} onChange={set('contact')} disabled={!isOwner} placeholder="0917 123 4567 · sales@yourcompany.ph" />
        <label>
          Region
          <RegionSelect value={c.region} onChange={(v) => setC({ ...c, region: v })} disabled={!isOwner} blank="Choose your region" />
          <More>Where you install. New clients use it unless you set the job site region; prices come from suppliers that deliver there.</More>
        </label>
        <Field label="TIN" value={c.tin} onChange={set('tin')} disabled={!isOwner} max={30} placeholder="000-000-000-000" hint="Printed on quotes. Blank leaves it off." />
      </div>
      <p className="muted small">
        Clients see: <strong>{displayName(c) || '—'}</strong>
        {c.address.trim() ? ` · ${c.address.trim()}` : ''}
        {c.contact.trim() ? ` · ${c.contact.trim()}` : ''}
        {c.tin.trim() ? ` · TIN ${c.tin.trim()}` : ''}
      </p>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </section>
  );
}

export function LogoCard({ db, company, isOwner, refresh }: { db: SupabaseClient; company: CompanyInfo; isOwner: boolean; refresh: () => Promise<void> }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const url = logoUrl(db, company.logoPath);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await refresh();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card">
      <h2>Logo</h2>
      <div className="row logo-row">
        <div className="logo-box">{url ? <img src={url} alt={`${displayName(company)} logo`} /> : <span className="muted small">No logo yet</span>}</div>
        {isOwner && (
          <div className="stack">
            <label className="button-like">
              {url ? 'Replace logo' : 'Upload logo'}
              <input
                type="file"
                accept="image/png,image/jpeg"
                hidden
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const bad = logoProblem(f);
                  if (bad) return setMsg({ ok: false, text: bad });
                  void run(() => uploadLogo(db, company, f), 'Logo saved. It prints on new quotes and drawings, and shows on proposals and the client portal.');
                }}
              />
            </label>
            {url && (
              <button className="link" disabled={busy} onClick={() => window.confirm('Remove the logo?') && void run(() => removeLogo(db, company), 'Logo removed.')}>
                Remove logo
              </button>
            )}
          </div>
        )}
      </div>
      <More>PNG or JPG, up to 1 MB. A wide logo on a white or clear background prints best (about 600 × 200 pixels). Quotes made before a change keep their old PDF.</More>
      {busy && <p className="muted small">Uploading…</p>}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </section>
  );
}

function Num({ label, value, onChange, unit, step = 1, disabled }: { label: string; value: number; onChange: (v: number) => void; unit: string; step?: number; disabled?: boolean }) {
  return (
    <label>
      {label}
      <div className="with-unit">
        <NumberField min={0} step={step} disabled={disabled} value={value} onChange={onChange} />
        <span>{unit}</span>
      </div>
    </label>
  );
}

export function DefaultsCard({ db, companyId, rates, isOwner, onSaved }: { db: SupabaseClient; companyId: string; rates: CompanyRates; isOwner: boolean; onSaved: (r: CompanyRates) => void }) {
  const from = (r: CompanyRates) => ({
    markup: Math.round((r.markupPct ?? DEFAULT_TERMS.markupPct) * 1000) / 10,
    contingency: Math.round((r.contingencyPct ?? DEFAULT_TERMS.contingencyPct) * 1000) / 10,
    validity: r.validityDays ?? DEFAULT_TERMS.validityDays,
    workmanship: r.workmanship ?? '',
    notes: r.notes ?? '',
    oldDays: clampOldPriceDays(r.oldPriceDays),
  });
  const [d, setD] = useState(from(rates));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setD(from(rates)), [rates]);
  const o = from(rates);
  const changed = JSON.stringify(d) !== JSON.stringify(o);
  const save = async () => {
    setMsg(null);
    const next: CompanyRates = {
      ...rates,
      markupPct: Math.min(500, d.markup) / 100,
      contingencyPct: Math.min(100, d.contingency) / 100,
      validityDays: Math.min(365, Math.max(1, Math.round(d.validity))),
      workmanship: d.workmanship.trim(),
      notes: d.notes.trim(),
      oldPriceDays: clampOldPriceDays(d.oldDays),
      updatedOn: today(),
    };
    try {
      if (!(await saveQuoteRates(db, companyId, next))) throw new Error('Only the owner can change the quote defaults.');
      onSaved(next);
      setMsg({ ok: true, text: 'Saved. New clients start with these; open quotes keep what was typed on them.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <section className="card">
      <div className="row-between">
        <h2>Quote defaults</h2>
        {isOwner && (
          <button className="ghost small" disabled={!changed} onClick={save}>
            Save quote defaults
          </button>
        )}
      </div>
      <div className="grid4">
        <Num label="Markup on equipment" value={d.markup} onChange={(v) => setD({ ...d, markup: v })} unit="%" step={0.5} disabled={!isOwner} />
        <Num label="Contingency" value={d.contingency} onChange={(v) => setD({ ...d, contingency: v })} unit="%" step={0.5} disabled={!isOwner} />
        <Num label="Quote valid for" value={d.validity} onChange={(v) => setD({ ...d, validity: v })} unit="days" disabled={!isOwner} />
        <Num label="Hide supplier prices older than" value={d.oldDays} onChange={(v) => setD({ ...d, oldDays: v })} unit="days" disabled={!isOwner} />
      </div>
      <div className="grid2">
        <Field
          label="Workmanship warranty"
          value={d.workmanship}
          onChange={(v) => setD({ ...d, workmanship: v })}
          disabled={!isOwner}
          max={120}
          placeholder="e.g. 2 years on installation"
          hint="Your own warranty on the installation work. Blank prints “Per manufacturer’s warranty”."
        />
        <label>
          Standard notes on every quote
          <textarea
            value={d.notes}
            onChange={(e) => setD({ ...d, notes: e.target.value })}
            disabled={!isOwner}
            maxLength={1500}
            placeholder="Payment terms, inclusions, exclusions…"
          />
        </label>
      </div>
      <More>
        The app default is {Math.round(DEFAULT_TERMS.markupPct * 100)}% markup, {Math.round(DEFAULT_TERMS.contingencyPct * 100)}% contingency and{' '}
        {DEFAULT_TERMS.validityDays} days. Every quote stays editable; “Use company defaults” on the Quote tab brings these back. Sizing, the Purchasing list
        and the Quote tab warn your team (never the client) when an item's supplier price is older than {DEFAULT_OLD_PRICE_DAYS} days unless you set another
        limit here ({MIN_OLD_PRICE_DAYS} to {MAX_OLD_PRICE_DAYS} days).
      </More>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </section>
  );
}

export function TeamCard({ db, profile, isOwner, onChange }: { db: SupabaseClient; profile: Profile; isOwner: boolean; onChange?: () => void }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamRole>('sales');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const company = profile.companyName;
  const appUrl = publicOrigin();

  const load = useCallback(async () => {
    const [m, i] = await Promise.all([listMembers(db), listInvites(db)]);
    setMembers(m);
    setInvites(i);
  }, [db]);
  useEffect(() => {
    load().catch((e: Error) => setMsg({ ok: false, text: e.message }));
  }, [load]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await load();
      onChange?.();
      if (ok) setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const copy = async (i: Invite) => {
    const text = inviteMessage(i, company, appUrl);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(i.id);
      setTimeout(() => setCopied(null), 2500);
    } catch {
      window.prompt('Copy this message', text);
    }
  };

  const max = profile.company.maxUsers;
  const used = (members?.length ?? 0) + invites.length;
  const owners = members?.filter((m) => m.role === 'owner').length ?? 0;

  return (
    <section className="card">
      <div className="row-between">
        <h2>Team</h2>
        <span className="muted small">
          {members ? `${members.length} ${members.length === 1 ? 'person' : 'people'}` : ''}
          {invites.length ? ` · ${invites.length} invited` : ''}
          {max != null ? ` · your plan allows ${max}` : ''}
        </span>
      </div>
      {!members ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="team-wrap">
        <table className="team">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const me = m.userId === profile.userId;
              const lastOwner = m.role === 'owner' && owners <= 1;
              return (
                <tr key={m.userId}>
                  <td>
                    {m.fullName || <span className="muted">No name yet</span>}
                    {me && <span className="muted"> (you)</span>}
                    {m.prcLicense && <small>PRC {m.prcLicense}</small>}
                  </td>
                  <td>{m.email ?? '—'}</td>
                  <td>
                    {isOwner && !lastOwner ? (
                      <Select
                        aria-label={`Role of ${m.fullName ?? m.email ?? 'member'}`}
                        value={m.role}
                        disabled={busy}
                        onChange={(e) => {
                          const r = e.target.value as TeamRole;
                          if (me && r !== 'owner' && !window.confirm('Step down as owner? You will no longer manage the company or the team.')) return;
                          void run(() => setMemberRole(db, m.userId, r), `${m.fullName ?? m.email} is now ${roleName(r).toLowerCase()}.`);
                        }}
                      >
                        {TEAM_ROLES.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <span title={lastOwner && isOwner ? 'Make someone else owner first' : undefined}>{roleName(m.role)}</span>
                    )}
                  </td>
                  <td>
                    {isOwner && !lastOwner && !me && (
                      <button
                        className="link danger"
                        disabled={busy}
                        onClick={() =>
                          window.confirm(`Remove ${m.fullName ?? m.email} from ${company}? They lose access at once. Their saved work stays.`) &&
                          void run(() => removeMember(db, m.userId), 'Removed.')
                        }
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {invites.map((i) => (
              <tr key={i.id} className="muted">
                <td>Invited {shortDate(i.createdAt)}</td>
                <td>{i.email}</td>
                <td>{roleName(i.role)}</td>
                <td className="row">
                  <button className="link" onClick={() => copy(i)}>
                    {copied === i.id ? 'Copied' : 'Copy invite message'}
                  </button>
                  {isOwner && (
                    <button className="link danger" disabled={busy} onClick={() => void run(() => revokeInvite(db, i.id), 'Invite cancelled.')}>
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}

      {isOwner && (
        <>
          <h3>Invite someone</h3>
          <div className="row invite-row">
            <label>
              Their email
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" autoComplete="off" />
            </label>
            <label>
              Role
              <Select value={role} onChange={(e) => setRole(e.target.value as TeamRole)}>
                {TEAM_ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </label>
            <button
              className="primary small"
              disabled={busy || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || (max != null && used >= max)}
              onClick={() =>
                run(async () => {
                  await inviteMember(db, email, role);
                  setEmail('');
                }, `Invited. Tap “Copy invite message” and send it by Messenger, Viber, SMS or email. They sign up at ${appUrl} with ${email.trim().toLowerCase()}.`)
              }
            >
              Invite
            </button>
          </div>
          {max != null && used >= max && <p className="small danger">Your plan allows {max} {max === 1 ? 'user' : 'users'}. {max === 1 ? 'To invite colleagues, choose Team (3 users) under Plan & billing.' : 'Remove someone or cancel an invite first, or change plan.'}</p>}
          <ul className="small muted roles">
            {TEAM_ROLES.map((r) => (
              <li key={r.id}>
                <strong>{r.name}:</strong> {r.can}
              </li>
            ))}
          </ul>
        </>
      )}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </section>
  );
}

function MeCard({ db, profile, refresh }: { db: SupabaseClient; profile: Profile; refresh: () => Promise<void> }) {
  const [name, setName] = useState(profile.fullName ?? '');
  const [prc, setPrc] = useState(profile.prcLicense ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = name !== (profile.fullName ?? '') || prc !== (profile.prcLicense ?? '');
  const save = async () => {
    setMsg(null);
    try {
      await updateMyProfile(db, name, prc);
      await refresh();
      setMsg({ ok: true, text: 'Saved.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <section className="card">
      <div className="row-between">
        <h2>Your details</h2>
        <button className="ghost small" disabled={!changed || name.trim().length < 2} onClick={save}>
          Save
        </button>
      </div>
      <div className="grid2">
        <Field label="Your name" value={name} onChange={setName} max={120} hint="Shown to your team and on safety-check overrides." />
        <Field label="PRC licence no." value={prc} onChange={setPrc} max={40} placeholder="Engineers: PEE or RME" hint="Printed with your name when you override a red check." />
      </div>
      <p className="muted small">Signed in as {roleName(profile.role).toLowerCase()} of {profile.companyName}.</p>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </section>
  );
}
