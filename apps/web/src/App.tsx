import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { compute } from './compute';
import { clearCloudDraft, loadCloudDraft, loadProject, referenceProject, saveProject, type Override, type ProjectState } from './state';
import { supabase } from './cloud/supabase';
import { AuthGate } from './cloud/AuthGate';
import { draftChoice, inputsKey, loadCompatibility, openClient, saveProject as saveToCloud, setOverride, type Profile } from './cloud/api';
import { SetupScreen } from './screens/SetupScreen';
import { equipment } from './equipment';
import { SizingScreen } from './screens/SizingScreen';
import { ChecksScreen, type OverridePolicy } from './screens/ChecksScreen';
import { BomScreen } from './screens/BomScreen';
import { ClientsScreen } from './screens/ClientsScreen';
import { QuoteScreen } from './screens/QuoteScreen';
import { BillsCard } from './screens/BillsCard';
import { BillingScreen } from './screens/BillingScreen';
import { takeReturnFlag } from './cloud/billing';
import { priceSourcesText } from './price-sources';

type Tab = 'clients' | 'setup' | 'sizing' | 'checks' | 'bom' | 'quote' | 'billing';
const TABS: { id: Tab; name: string }[] = [
  { id: 'clients', name: 'Clients' },
  { id: 'setup', name: 'Project & assumptions' },
  { id: 'sizing', name: 'Sizing' },
  { id: 'checks', name: 'Safety checks' },
  { id: 'bom', name: 'Purchasing list' },
  { id: 'quote', name: 'Quote' },
  { id: 'billing', name: 'Plan & billing' },
];

export function App() {
  if (!supabase) return <Workspace />;
  const db = supabase;
  return <AuthGate db={db}>{(profile, signOut) => <Workspace cloud={{ db, profile, signOut }} />}</AuthGate>;
}

interface CloudProps {
  db: SupabaseClient;
  profile: Profile;
  signOut: () => void;
}

type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'error'; message: string };

function Workspace({ cloud }: { cloud?: CloudProps }) {
  const [p, setP] = useState<ProjectState | null>(() => (cloud ? null : loadProject()));
  // Coming back from PayMongo (?billing=paid|cancelled) opens Plan & billing.
  const [billingReturn] = useState(() => (cloud ? takeReturnFlag() : null));
  const [tab, setTab] = useState<Tab>(cloud ? (billingReturn ? 'billing' : 'clients') : 'sizing');
  const [compat, setCompat] = useState<{ inverterId: string; batteryId: string }[]>([]);
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' });
  const [opening, setOpening] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (p) saveProject(p);
  }, [p]);
  useEffect(() => {
    if (cloud) loadCompatibility(cloud.db).then(setCompat).catch(() => setCompat([]));
  }, [cloud?.db]);

  const c = useMemo(() => (p ? compute(p, compat) : null), [p, compat]);
  const v = c && p ? (c.options.find((o) => o.option.label === p.selectedOption) ?? c.options[0]) : undefined;
  const set = (fn: (s: ProjectState) => ProjectState) => setP((s) => (s ? fn(s) : s));
  const dirty = !!p?.cloud && inputsKey(p) !== p.cloud.savedInputs;
  const canEdit = !cloud || ['owner', 'engineer', 'sales'].includes(cloud.profile.role);
  const isEngineer = !cloud || ['owner', 'engineer'].includes(cloud.profile.role);

  const open = async (clientId: string) => {
    if (!cloud) return;
    setOpening(clientId);
    try {
      const fromDb = await openClient(cloud.db, clientId);
      const draft = loadCloudDraft(clientId);
      const { useDraft, dropped } = draftChoice(draft, fromDb.cloud!.savedInputs);
      if (dropped) clearCloudDraft();
      setNotice(
        dropped
          ? 'This client was saved on another device after your last edits here, so the latest saved version is shown. The older unsaved edits on this device were dropped.'
          : (fromDb.cloud?.notice ?? null),
      );
      const next = useDraft ? { ...draft!, cloud: fromDb.cloud, overrides: fromDb.overrides } : fromDb;
      setP(draft?.quoteTerms ? { ...next, quoteTerms: draft.quoteTerms } : next);
      setSaveState({ kind: 'idle' });
      setTab(next.surfaces.length ? 'sizing' : 'setup');
    } catch (e) {
      setSaveState({ kind: 'error', message: (e as Error).message });
    } finally {
      setOpening(null);
    }
  };

  const save = async () => {
    if (!cloud || !p) return;
    if (c?.preliminary) {
      setSaveState({ kind: 'error', message: "Add the client's roof, wall or carport surfaces before saving. Until then the design is only the bill's recommendation." });
      return;
    }
    setSaveState({ kind: 'saving' });
    try {
      const link = await saveToCloud(cloud.db, p);
      clearCloudDraft();
      // Reload so overrides that carried over (or were dropped because a value changed) show as stored.
      const fresh = await openClient(cloud.db, link.clientId);
      setP((s) => (s ? { ...s, cloud: { ...link, savedInputs: inputsKey(s) }, overrides: fresh.overrides } : s));
      setSaveState({ kind: 'idle' });
    } catch (e) {
      setSaveState({ kind: 'error', message: (e as Error).message });
    }
  };

  const policy: OverridePolicy = cloud
    ? {
        blockedReason: !isEngineer
          ? 'Only an engineer or the owner can override.'
          : !p?.cloud?.designIds[p.selectedOption]
            ? 'Save the design first.'
            : dirty
              ? 'Save your changes first, so the override applies to the design you see.'
              : null,
        engineerName: cloud.profile.fullName ?? 'Engineer',
        apply: async (key: string, o: Override | null) => {
          const [label, code] = key.split(':') as [string, string];
          const designId = p?.cloud?.designIds[label];
          if (!designId) throw new Error('Save the design first.');
          await setOverride(cloud.db, designId, code, o?.reason ?? null);
          set((s) => {
            const overrides = { ...s.overrides };
            if (o) overrides[key] = o;
            else delete overrides[key];
            return { ...s, overrides };
          });
        },
      }
    : {
        blockedReason: null,
        engineerName: null,
        apply: async (key: string, o: Override | null) =>
          set((s) => {
            const overrides = { ...s.overrides };
            if (o) overrides[key] = o;
            else delete overrides[key];
            return { ...s, overrides };
          }),
      };

  const tabs = TABS.filter((t) => (cloud ? true : t.id !== 'clients' && t.id !== 'billing')).filter((t) => t.id === 'clients' || t.id === 'billing' || p);

  return (
    <div className="app">
      <header>
        <div>
          <h1>ARMINO4 Solar Edition</h1>
          <span className="muted">
            {cloud ? `${cloud.profile.companyName} · ` : ''}
            {p ? p.clientName || 'Untitled project' : 'Open or create a client'}
          </span>
        </div>
        <div className="row">
          {c && p && c.options.length > 0 && (
            <select aria-label="Option" value={p.selectedOption} onChange={(e) => set((s) => ({ ...s, selectedOption: e.target.value as ProjectState['selectedOption'] }))}>
              {c.options.map((o) => (
                <option key={o.option.label} value={o.option.label}>
                  {o.option.label}
                  {o.blocked ? ' · red checks' : ''}
                </option>
              ))}
            </select>
          )}
          {cloud && p?.cloud && canEdit && (
            <>
              <span className={`save-state ${saveState.kind === 'error' ? 'danger' : 'muted'}`}>
                {saveState.kind === 'saving' ? 'Saving…' : saveState.kind === 'error' ? 'Not saved' : dirty || !Object.keys(p.cloud.designIds).length ? 'Unsaved changes' : 'Saved'}
              </span>
              <button className="primary small" disabled={saveState.kind === 'saving'} title="Saves again with today's prices, even when nothing changed on screen" onClick={save}>
                Save
              </button>
              <button
                className="ghost small"
                title="Load the latest saved version of this client (from any device)"
                disabled={saveState.kind === 'saving' || !!opening}
                onClick={() => {
                  if (dirty && !window.confirm('Load the latest saved version? Your unsaved changes on this device will be lost.')) return;
                  clearCloudDraft();
                  void open(p.cloud!.clientId);
                }}
              >
                Reload
              </button>
            </>
          )}
          {cloud ? (
            <button className="ghost small" onClick={cloud.signOut}>
              Sign out
            </button>
          ) : (
            <button
              className="ghost small"
              onClick={() => {
                if (window.confirm('Reset to the reference project? Your changes on this device will be lost.')) setP(referenceProject());
              }}
            >
              Reset
            </button>
          )}
        </div>
      </header>
      {saveState.kind === 'error' && <div className="banner fail">{saveState.message}</div>}
      {notice && (
        <div className="banner warn">
          {notice}{' '}
          <button className="link" onClick={() => setNotice(null)}>
            OK
          </button>
        </div>
      )}
      <nav role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.name}
            {t.id === 'checks' && v?.blocked ? <span className="dot fail" aria-label="red checks" /> : null}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'clients' && cloud && (
          <>
            {opening && <p className="muted">Opening…</p>}
            <ClientsScreen db={cloud.db} currentId={p?.cloud?.clientId} open={open} canEdit={canEdit} />
          </>
        )}
        {tab === 'billing' && cloud && (
          <BillingScreen db={cloud.db} companyId={cloud.profile.companyId} isOwner={cloud.profile.role === 'owner'} returned={billingReturn} />
        )}
        {p && c && tab === 'setup' && (
          <div className="stack">
            {cloud && p.cloud && (
              <BillsCard db={cloud.db} companyId={cloud.profile.companyId} clientId={p.cloud.clientId} canEdit={canEdit} p={p} set={set} />
            )}
            <SetupScreen p={p} set={set} eq={c?.eq ?? equipment(p, compat)} compat={compat} c={c} />
          </div>
        )}
        {p && c && tab === 'sizing' && <SizingScreen p={p} c={c} set={set} goto={setTab} />}
        {p && c && tab === 'checks' && (v ? (
            <ChecksScreen
              v={v}
              policy={policy}
              alternatives={c.eq.batteryAlternatives}
              recommendedBatteryId={c.eq.recBattery.id}
              useBattery={canEdit ? (id) => set((s) => ({ ...s, batteryId: id })) : undefined}
            />
          ) : <Empty error={c.error} />)}
        {p && c && tab === 'bom' && (v ? <BomScreen v={v} set={set} goto={setTab} /> : <Empty error={c.error} />)}
        {p && c && tab === 'quote' &&
          (v ? <QuoteScreen p={p} c={c} set={set} goto={setTab} cloud={cloud ? { db: cloud.db, canEdit, dirty, companyId: cloud.profile.companyId, isOwner: cloud.profile.role === 'owner' } : undefined} /> : <Empty error={c.error} />)}
      </main>
      <footer className="muted">
        {cloud
          ? 'Designs are sized again on the server when you save; the saved checks are the ones that count for the quote.'
          : 'Local preview: saved on this device only.'}{' '}
        {priceSourcesText()} Designs are for review and must be checked by a licensed PEE.
      </footer>
    </div>
  );
}

function Empty({ error }: { error?: string }) {
  return <div className="banner warn">{error ? `No design: ${error}` : 'Add a surface and monthly use to see options.'}</div>;
}
