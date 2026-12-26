import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient, getPricingDefaults, getQuoteRates, type Profile } from '../cloud/api';
import { allowanceText, getBilling } from '../cloud/billing';
import type { CompanyRates } from '../quote-terms';
import { allSettled, doneCount, firstOpen, settled, type LocalChoices, type Step, type StepId } from '../onboarding';
import { DefaultsCard, DetailsCard, LogoCard, TeamCard } from './CompanyScreen';
import { PricingDefaultsCard } from './PricingCard';
import { InviteCard, SupplierList } from './SuppliersScreen';
import { More } from '../More';
import { HowToCard } from '../HowToVideo';

interface Props {
  db: SupabaseClient;
  profile: Profile;
  steps: Step[];
  choices: LocalChoices;
  setChoices: (c: LocalChoices) => void;
  /** Reload the profile (details, logo) and the guide's facts. */
  refresh: () => Promise<void>;
  /** Reload the guide's facts only (prices, suppliers, team, clients). */
  reload: () => void;
  open: (clientId: string) => void;
}

/** Get started: a newly signed-up installer company sets up details, logo, prices, suppliers, team and its first client. */
export function SetupGuide({ db, profile, steps, choices, setChoices, refresh, reload, open }: Props) {
  const [current, setCurrent] = useState<StepId>(() => firstOpen(steps));
  const [allowance, setAllowance] = useState<string | null>(null);
  useEffect(() => {
    getBilling(db, profile.companyId)
      .then((b) => setAllowance(allowanceText(b)))
      .catch(() => setAllowance(null));
  }, [db, profile.companyId]);

  const i = Math.max(0, steps.findIndex((s) => s.id === current));
  const step = steps[i]!;
  const go = (d: number) => {
    const next = steps[i + d];
    if (next) setCurrent(next.id);
  };
  const skip = () => {
    if (!choices.skipped.includes(step.id)) setChoices({ ...choices, skipped: [...choices.skipped, step.id] });
    const after = steps.slice(i + 1).find((s) => !settled(s)) ?? steps[i + 1];
    if (after) setCurrent(after.id);
  };
  const hide = () => {
    if (window.confirm('Close the setup guide? Everything you set stays saved. You can open it again from the Company tab.')) setChoices({ ...choices, hidden: true });
  };
  const n = doneCount(steps);
  const hasClient = steps.some((s) => s.id === 'client' && s.done);
  /** Straight to the first client: the company details can wait until the first quote. */
  const startClient = () => {
    setCurrent('client');
    window.setTimeout(() => document.getElementById('setup-step')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  return (
    <div className="stack setup-guide">
      <HowToCard onStart={hasClient ? undefined : startClient} />
      <section className="card">
        <div className="row-between">
          <div>
            <h2>Set up {profile.companyName}</h2>
            <More>
              About 10 minutes. Each step saves on its own, so you can stop and come back. {allowance ?? 'The free trial is 30 days, with 3 client quotes.'}
            </More>
          </div>
          <span className={`pill ${allSettled(steps) ? 'pass' : ''}`}>
            {n} of {steps.length} done
          </span>
        </div>
        <ol className="setup-steps" aria-label="Setup steps">
          {steps.map((s, k) => (
            <li key={s.id}>
              <button className={`setup-step${s.id === current ? ' current' : ''}`} aria-current={s.id === current ? 'step' : undefined} onClick={() => setCurrent(s.id)}>
                <span className={`setup-mark ${s.done ? 'done' : s.skipped ? 'skipped' : ''}`} aria-hidden>
                  {s.done ? '✓' : s.skipped ? '–' : k + 1}
                </span>
                <span>
                  {s.title}
                  <small className="muted">{s.done ? 'Done' : s.skipped ? 'Skipped for now' : s.optional ? 'Optional' : 'To do'}</small>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>

      <section className="card setup-intro" id="setup-step">
        <div className="row-between">
          <h2>
            Step {i + 1}. {step.title}
          </h2>
          {step.done && <span className="pill pass">Done</span>}
        </div>
        <p className="muted">{step.why}</p>
      </section>

      <StepBody step={step.id} db={db} profile={profile} refresh={refresh} reload={reload} open={open} />

      <div className="row-between setup-nav">
        <button className="ghost" disabled={i === 0} onClick={() => go(-1)}>
          Back
        </button>
        <div className="row">
          {step.optional && !step.done && (
            <button className="ghost" onClick={skip}>
              Skip for now
            </button>
          )}
          {i < steps.length - 1 && (
            <button className="primary" onClick={() => go(1)}>
              Next: {steps[i + 1]!.title}
            </button>
          )}
        </div>
      </div>
      <p className="muted small">
        Everything here can be changed later on the Company and Suppliers tabs. Stuck on a step? Tap <strong>Ask ARMINO4</strong> at the top for an answer
        right away.{' '}
        <button className="link" onClick={hide}>
          Close the setup guide
        </button>
      </p>
    </div>
  );
}

function StepBody({ step, db, profile, refresh, reload, open }: { step: StepId } & Pick<Props, 'db' | 'profile' | 'refresh' | 'reload' | 'open'>) {
  const isOwner = profile.role === 'owner';
  switch (step) {
    case 'details':
      return <DetailsCard db={db} profile={profile} isOwner={isOwner} refresh={refresh} />;
    case 'logo':
      return <LogoCard db={db} company={profile.company} isOwner={isOwner} refresh={refresh} />;
    case 'prices':
      return <PricesStep db={db} companyId={profile.companyId} isOwner={isOwner} reload={reload} />;
    case 'suppliers':
      return (
        <div className="stack">
          {!profile.company.region && (
            <div className="banner warn">
              Set your region in step 1 so each job is priced from suppliers that deliver there. Until then every supplier's price counts, even from one
              that does not deliver to you.
            </div>
          )}
          <InviteCard db={db} company={profile.companyName} onChange={reload} />
          <SupplierList db={db} />
          <More>
            An invited supplier signs up, uploads its own price list (PDF, photo or Excel) and keeps it current; you see their dealer prices only for your
            company. No supplier of your own yet? Skip this step: quotes then use the shared list above, and every line shows whose price it is and its date.
          </More>
        </div>
      );
    case 'team':
      return <TeamCard db={db} profile={profile} isOwner={isOwner} onChange={reload} />;
    case 'client':
      return <ClientStep db={db} reload={reload} open={open} />;
  }
}

function PricesStep({ db, companyId, isOwner, reload }: { db: SupabaseClient; companyId: string; isOwner: boolean; reload: () => void }) {
  const [rates, setRates] = useState<CompanyRates | null>(null);
  const [pricing, setPricing] = useState<Awaited<ReturnType<typeof getPricingDefaults>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    getQuoteRates(db, companyId).then(setRates).catch((e: Error) => setErr(e.message));
    getPricingDefaults(db, companyId).then(setPricing).catch((e: Error) => setErr(e.message));
  }, [db, companyId]);
  if (err) return <div className="banner fail">{err}</div>;
  if (!rates || !pricing) return <p className="muted">Loading…</p>;
  return (
    <div className="stack">
      <PricingDefaultsCard
        db={db}
        companyId={companyId}
        isOwner={isOwner}
        start={pricing}
        onSaved={(p) => {
          setPricing({ pricing: p, updatedOn: new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10), set: true });
          reload();
        }}
      />
      <DefaultsCard db={db} companyId={companyId} rates={rates} isOwner={isOwner} onSaved={setRates} />
      <More>
        Not sure of your numbers yet? Pick VAT-registered or non-VAT to match your BIR registration, save the pricing as it is, and adjust it after your
        first few quotes. Every quote also stays editable on its own, and a client who says the price is too high can get a revised quote from the Quote tab.
      </More>
    </div>
  );
}

function ClientStep({ db, reload, open }: { db: SupabaseClient; reload: () => void; open: (id: string) => void }) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      const id = await createClient(db, name.trim(), address.trim());
      reload();
      open(id);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <section className="card">
      <h2>Add your first client</h2>
      <div className="grid2">
        <label>
          Client name
          <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dela Cruz residence" />
        </label>
        <label>
          Address
          <input value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} placeholder="Street, barangay, city (optional)" />
        </label>
      </div>
      <ol className="setup-next small">
        <li>
          On <strong>Project &amp; assumptions</strong>, scan the client's electric bill (Meralco, another utility or a cooperative) with your phone camera, or type the monthly kWh. New house with no
          bills yet? Use the appliance list instead.
        </li>
        <li>
          Measure the roof on the <strong>Site survey</strong> tab (it works on your phone at the site) and press Use in design, or type the surfaces and how
          many panels fit on each, then Save.
        </li>
        <li>
          <strong>Sizing</strong> shows Good, Better and Best options with safety checks, and <strong>Quote</strong> makes the PDF and the proposal link the
          client can open and sign.
        </li>
      </ol>
      {err && <div className="banner fail">{err}</div>}
      <button className="primary" disabled={busy || name.trim().length < 2} onClick={create}>
        {busy ? 'Creating…' : 'Create client and open'}
      </button>
    </section>
  );
}
