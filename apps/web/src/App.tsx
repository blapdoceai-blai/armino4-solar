import { useEffect, useMemo, useRef, useState } from 'react';
import { ThemeSwitch } from './ThemeSwitch';
import { HelpBox, INSTALLER_ANSWERS } from './HelpBox';
import { SUPPORT_PHONE } from './support';
import type { SupabaseClient } from '@supabase/supabase-js';
import { compute } from './compute';
import { clearCloudDraft, loadCloudDraft, loadProject, OFFERS, referenceProject, saveProject, withLoadList, type Override, type ProjectState } from './state';
import { clampOldPriceDays, DEFAULT_OLD_PRICE_DAYS, findOldPrices, oldPriceIds } from './old-prices';
import { OldPricesCard } from './screens/OldPricesCard';
import { supabase } from './cloud/supabase';
import { AuthGate } from './cloud/AuthGate';
import { draftChoice, getQuoteRates, inputsKey, loadCompatibility, openClient, saveProject as saveToCloud, setOverride, type Profile } from './cloud/api';
import { SetupScreen } from './screens/SetupScreen';
import { equipment } from './equipment';
import { SizingScreen } from './screens/SizingScreen';
import { ChecksScreen, type OverridePolicy } from './screens/ChecksScreen';
import { BomScreen } from './screens/BomScreen';
import { ClientsScreen } from './screens/ClientsScreen';
import { QuoteScreen } from './screens/QuoteScreen';
import { DrawingsScreen } from './screens/DrawingsScreen';
import { SchematicScreen } from './screens/SchematicScreen';
import { PermitsScreen } from './screens/PermitsScreen';
import { InstallationScreen } from './screens/InstallationScreen';
import { SurveyScreen } from './screens/SurveyScreen';
import { AfterSalesScreen } from './screens/AfterSalesScreen';
import { BillsCard } from './screens/BillsCard';
import { useBills } from './cloud/use-bills';
import { applyBillsToSizing, billDrift, billSizing, noUsageMessage, plainSaveError, type Bill } from './cloud/bills';
import { CompanyScreen } from './screens/CompanyScreen';
import { BillingScreen } from './screens/BillingScreen';
import { PaymentsScreen } from './screens/PaymentsScreen';
import { InstallersScreen } from './screens/InstallersScreen';
import { EquipmentScreen } from './screens/EquipmentScreen';
import { touchLastSeen } from './cloud/installers';
import { isTeam } from './cloud/feedback';
import { SuppliersScreen } from './screens/SuppliersScreen';
import { SalesScreen } from './screens/SalesScreen';
import { JobCostScreen } from './screens/JobCostScreen';
import { ExpensesScreen } from './screens/ExpensesScreen';
import { getBilling, planActive, takeReturnFlag, trialBadge, type BillingStatus } from './cloud/billing';
import { ensurePrices, resetPrices, applyClientPrices } from './cloud/prices';
import { DEFAULT_ROUGH_RATES, effectiveRoughRates, openPriceList, priceListStatus, type PriceListStatus, type RoughRates } from './cloud/price-list';
import { PriceListLock, UpgradeCard } from './screens/PriceListLock';
import { priceSourcesText } from './price-sources';
import { SetupGuide } from './screens/SetupGuide';
import { loadSetupFacts } from './cloud/onboarding';
import { autoOpen, readChoices, setupSteps, showGuideTab, writeChoices, type LocalChoices, type SetupFacts } from './onboarding';
import { NextStepBar } from './screens/NextStepBar';
import { clientSteps, nextStep, readSeen, setupTabSteps, writeSeen, type ClientSeen, type ClientStep } from './client-steps';
import { Select } from './Select';
import { HowToButton } from './HowToVideo';
import { InstallApp } from './InstallApp';
import { readMoreOpen, splitMenu, writeMoreOpen } from './menu';
import { sampleBills, sampleProject } from './sample-data';
import { autoOpenSample, markSampleSeen, sampleSeen } from './sample-tour';
import { SampleBanner, SampleBills, SampleCard, SampleTour } from './screens/SampleClient';

type Tab = 'start' | 'company' | 'clients' | 'survey' | 'setup' | 'sizing' | 'checks' | 'bom' | 'quote' | 'schematic' | 'drawings' | 'permits' | 'install' | 'aftersales' | 'billing' | 'payments' | 'installers' | 'equipment' | 'suppliers' | 'sales' | 'jobcost' | 'expenses';
/** Tabs that show supplier costs or prices (equipment pickers, option prices, purchasing list, quote, suppliers): hidden from crew. */
const PRICED_TABS = new Set<Tab>(['setup', 'sizing', 'bom', 'quote', 'suppliers', 'jobcost', 'sales', 'equipment']);
const TABS: { id: Tab; name: string }[] = [
  { id: 'start', name: 'Get started' },
  { id: 'clients', name: 'Clients' },
  { id: 'sales', name: 'Sales' },
  { id: 'survey', name: 'Site survey' },
  { id: 'setup', name: 'Project & assumptions' },
  { id: 'sizing', name: 'Sizing' },
  { id: 'checks', name: 'Safety checks' },
  { id: 'bom', name: 'Purchasing list' },
  { id: 'quote', name: 'Quote' },
  { id: 'schematic', name: 'Schematic diagram' },
  { id: 'drawings', name: 'Drawings' },
  { id: 'permits', name: 'Permits' },
  { id: 'install', name: 'Installation' },
  { id: 'expenses', name: 'Expenses' },
  { id: 'jobcost', name: 'Job costing' },
  { id: 'aftersales', name: 'After-sales' },
  { id: 'suppliers', name: 'Suppliers' },
  { id: 'billing', name: 'Plan & billing' },
  { id: 'payments', name: 'Payments' },
  { id: 'installers', name: 'Installers' },
  { id: 'equipment', name: 'Equipment monitor' },
  { id: 'company', name: 'Company' },
];

/** Sidebar sections (8 Dec 2026, Billy: tabs in a left sidebar, phone-friendly, like Drugstore Edition). */
const GROUPS: { title: string | null; ids: Tab[] }[] = [
  { title: null, ids: ['start', 'clients', 'sales'] },
  { title: 'Design', ids: ['survey', 'setup', 'sizing', 'checks', 'schematic', 'drawings'] },
  { title: 'Sell', ids: ['bom', 'quote'] },
  { title: 'Build', ids: ['permits', 'install', 'expenses', 'jobcost'] },
  { title: 'After the job', ids: ['aftersales'] },
  { title: 'Business', ids: ['suppliers', 'billing', 'company', 'payments', 'installers', 'equipment'] },
];
/** Pages that show the sample client's own figures (the others are the company's). */
const SAMPLE_VIEWS = new Set<Tab>(['setup', 'sizing', 'checks', 'bom', 'quote', 'schematic', 'drawings']);
const ROLE_NAME: Record<string, string> = { owner: 'Owner', engineer: 'Engineer', sales: 'Sales', crew: 'Crew', client: 'Client' };
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

export function App() {
  if (!supabase) return <Workspace />;
  const db = supabase;
  return <AuthGate db={db}>{(profile, signOut, refresh) => <Workspace cloud={{ db, profile, signOut, refresh }} />}</AuthGate>;
}

interface CloudProps {
  db: SupabaseClient;
  profile: Profile;
  signOut: () => void;
  /** Reload the profile after company details, logo or own name change. */
  refresh: () => Promise<void>;
}

type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'error'; message: string };

function Workspace({ cloud }: { cloud?: CloudProps }) {
  const [p, setP] = useState<ProjectState | null>(() => (cloud ? null : loadProject()));
  // Coming back from PayMongo (?billing=paid|cancelled) opens Plan & billing.
  const [billingReturn] = useState(() => (cloud ? takeReturnFlag() : null));
  const [tab, setTabRaw] = useState<Tab>(cloud ? (billingReturn ? 'billing' : 'clients') : 'sizing');
  // The tab on screen now, for code that finishes later (Save opens Sizing only if the user is still on Project & assumptions).
  const tabRef = useRef(tab);
  tabRef.current = tab;
  // Phone: the sidebar is a slide-in menu; picking a page closes it.
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpenState] = useState(readMoreOpen);
  const setMoreOpen = (open: boolean) => {
    setMoreOpenState(open);
    writeMoreOpen(open);
  };
  const setTab = (t: Tab) => {
    setTabRaw(t);
    setMenuOpen(false);
  };
  // Free trial days left, shown in the header (re-read when Plan & billing or Quote is opened).
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const billingTab = tab === 'billing' || tab === 'quote';
  const billingDb = cloud?.db;
  const billingCompany = cloud?.profile.companyId;
  useEffect(() => {
    if (!billingDb || !billingCompany) return;
    getBilling(billingDb, billingCompany).then(setBilling).catch(() => setBilling(null));
  }, [billingDb, billingCompany, billingTab]);
  const badge = billing ? trialBadge(billing) : null;
  // ARMINO4 team (platform_admins) see the Payments tab.
  const [armino4Team, setArmino4Team] = useState(false);
  useEffect(() => {
    if (billingDb) void isTeam(billingDb).then(setArmino4Team);
  }, [billingDb]);
  // Last active (Installers tab): stamp when the app opens and when it comes back on screen.
  useEffect(() => {
    if (!billingDb) return;
    void touchLastSeen(billingDb);
    const onShow = () => {
      if (document.visibilityState === 'visible') void touchLastSeen(billingDb);
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [billingDb]);
  const [compat, setCompat] = useState<{ inverterId: string; batteryId: string }[]>([]);
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' });
  const [opening, setOpening] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Setup guide for new installer companies (owners only). Its progress comes from the company's own data.
  const isOwner = cloud?.profile.role === 'owner';
  const [facts, setFacts] = useState<SetupFacts | null>(null);
  const [choices, setChoicesState] = useState<LocalChoices>(() => readChoices(cloud?.profile.companyId ?? ''));
  const setChoices = (ch: LocalChoices) => {
    setChoicesState(ch);
    if (cloud) writeChoices(cloud.profile.companyId, ch);
  };
  const reloadFacts = () => {
    if (cloud && isOwner) loadSetupFacts(cloud.db, cloud.profile).then(setFacts).catch(() => setFacts(null));
  };
  useEffect(reloadFacts, [cloud?.db, cloud?.profile]);
  useEffect(() => setChoicesState(readChoices(cloud?.profile.companyId ?? '')), [cloud?.profile.companyId]);
  const steps = facts ? setupSteps(facts, choices) : null;
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!facts || autoOpened.current) return;
    autoOpened.current = true;
    if (billingReturn || p) return;
    if (cloud && autoOpenSample(isOwner, facts, sampleSeen(cloud.profile.companyId))) openSample();
    else if (autoOpen(isOwner, facts, choices)) setTab('start');
  }, [facts]);


  useEffect(() => {
    if (p) saveProject(p);
  }, [p]);
  useEffect(() => {
    if (cloud) loadCompatibility(cloud.db).then(setCompat).catch(() => setCompat([]));
  }, [cloud?.db]);

  // Supplier prices come from the database after sign-in (owner, engineer, sales); crew get none.
  // The local preview loads the built-in lists only in development (never in the published site).
  const [pricesTick, setPricesTick] = useState(0);
  const [pricesError, setPricesError] = useState<string | null>(null);
  const loadsPrices = !!cloud && ['owner', 'engineer', 'sales'].includes(cloud.profile.role);
  useEffect(() => {
    if (cloud) {
      if (!loadsPrices) return;
      let live = true;
      ensurePrices(cloud.db)
        .then(() => live && (setPricesTick((t) => t + 1), setPricesError(null)))
        .catch((e: Error) => live && setPricesError(e.message));
      return () => {
        live = false;
        resetPrices();
      };
    }
    if (import.meta.env.DEV) void import('./dev-prices').then((m) => (m.loadDevPrices(), setPricesTick((t) => t + 1)));
  }, [cloud?.db, loadsPrices]);

  // Migration 77 (Billy 8 Dec 2026): the itemised purchasing list and prices of a client count as 1 quote.
  // Until the list is opened the browser has no shared supplier prices for the client (the database refuses
  // them), and Sizing, Purchasing list and Quote show the size and a rough price range instead.
  const [priceList, setPriceList] = useState<{ clientId: string; status: PriceListStatus } | null>(null);
  const [rough, setRough] = useState<RoughRates>(DEFAULT_ROUGH_RATES);
  // The company's own rates when the owner set them (Company tab, migration 78), else the ARMINO4 default.
  useEffect(() => {
    if (cloud && loadsPrices) void effectiveRoughRates(cloud.db, cloud.profile.companyId).then(setRough);
  }, [cloud?.db, cloud?.profile.companyId, loadsPrices, tab === 'company']);
  /** Reads the client's status and puts its prices (or the company's own only) in use. */
  const loadPriceList = async (db: SupabaseClient, clientId: string): Promise<PriceListStatus | null> => {
    const status = await priceListStatus(db, clientId).catch(() => null);
    if (status) setPriceList({ clientId, status });
    await applyClientPrices(db, clientId, !!status?.open).catch(() => false);
    setPricesTick((t) => t + 1);
    return status;
  };
  const listClientId = p?.cloud?.clientId ?? null;
  useEffect(() => {
    if (!cloud || !loadsPrices) return;
    if (!listClientId) {
      setPriceList(null);
      void applyClientPrices(cloud.db, null, false).then(() => setPricesTick((t) => t + 1));
      return;
    }
    if (priceList?.clientId !== listClientId) void loadPriceList(cloud.db, listClientId);
  }, [cloud?.db, loadsPrices, listClientId]);
  // Locked: signed in as owner / engineer / sales, no Team / Enterprise plan, and this client's list is not open
  // (Solo counts each client once, like the trial: migration 80).
  // The sample client has its own example prices, so nothing is locked and no quote is used.
  const priceLocked =
    !!cloud &&
    !p?.sample &&
    loadsPrices &&
    !(listClientId ? priceList?.clientId === listClientId && priceList.status.open : !!billing && planActive(billing) && billing.plan !== 'solo');
  const lockStatus0: PriceListStatus | null = listClientId && priceList?.clientId === listClientId ? priceList.status : null;
  // Billy 8 Dec 2026: no quotes left (trial used or ended, no plan, no prepaid quote) and this client never opened:
  // only the system size shows. Equipment, checks, drawings, purchasing list, prices and range stay hidden.
  const quotesSpent = priceLocked && !!lockStatus0 && !lockStatus0.open && !lockStatus0.wouldCountAs;
  const lockStatus: PriceListStatus =
    listClientId && priceList?.clientId === listClientId
      ? priceList.status
      : { open: false, planActive: false, wouldCountAs: null, reason: listClientId ? 'Checking your quotes…' : 'Save the client first.', trialLeft: null, credits: null };

  const c = useMemo(() => (p ? compute(p, compat) : null), [p, compat, pricesTick]);
  const v = c && p ? (c.options.find((o) => o.option.label === p.selectedOption) ?? c.options[0]) : undefined;

  // Old supplier prices (Billy 2026-12-04): warn on Sizing, Purchasing list and Quote when a price is
  // older than the company's limit (Company tab, default 60 days). Owner, engineer and sales only.
  const [oldPriceDays, setOldPriceDays] = useState(DEFAULT_OLD_PRICE_DAYS);
  useEffect(() => {
    if (!cloud || !loadsPrices) return;
    let live = true;
    getQuoteRates(cloud.db, cloud.profile.companyId)
      .then((r) => live && setOldPriceDays(clampOldPriceDays(r.oldPriceDays)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [cloud?.db, cloud?.profile.companyId, loadsPrices, tab === 'company']);
  const oldPrices = useMemo(
    () =>
      c && p && (loadsPrices || !cloud)
        ? findOldPrices({
            options: c.options.map((o) => ({ label: o.option.label, lines: o.bom.lines })),
            offers: OFFERS,
            maxDays: oldPriceDays,
            priceTyped: (option, itemId) => p.bomEdits[`${option}:${itemId}`]?.unitPricePhp !== undefined,
          })
        : [],
    [c, p, oldPriceDays, loadsPrices],
  );
  const oldPricesCard = (where: 'sizing' | 'bom' | 'quote') => {
    const old = where === 'bom' && v ? oldPrices.filter((o) => o.options.includes(v.option.label)) : oldPrices;
    return <OldPricesCard old={old} maxDays={oldPriceDays} goto={(t) => setTab(t)} where={where} />;
  };
  const set = (fn: (s: ProjectState) => ProjectState) => setP((s) => (s ? withLoadList(fn(s)) : s));
  const dirty = !!p?.cloud && inputsKey(p) !== p.cloud.savedInputs;
  const canEdit = !cloud || ['owner', 'engineer', 'sales'].includes(cloud.profile.role);
  // One copy of the client's bills for the bills card and Sizing (Enan Dela Rosa, Dec 3 2026: the two drifted apart).
  const billsState = useBills(cloud?.db ?? null, p?.cloud?.clientId ?? null);
  // Billy 2026-12-10: Save adds a bill month that was typed but not added (BillsCard fills this in).
  const pendingBill = useRef<(() => Promise<Bill[] | null>) | null>(null);
  // Billy 2026-12-02: crew never see supplier costs or prices (the database refuses them too, migration 44).
  const isCrew = !!cloud && cloud.profile.role === 'crew';
  const isEngineer = !cloud || ['owner', 'engineer'].includes(cloud.profile.role);

  /** The ready-made sample client (Billy, 27 Dec 2026): in the browser only, never saved. */
  function openSample() {
    if (!cloud) return;
    markSampleSeen(cloud.profile.companyId);
    setP(sampleProject());
    setNotice(null);
    setSaveState({ kind: 'idle' });
    setTab('sizing');
  }
  const addOwnClient = () => {
    setTab('clients');
    window.setTimeout(() => {
      window.scrollTo({ top: 0 });
      document.getElementById('new-client-name')?.focus();
    }, 80);
  };
  const shownBills = p?.sample ? sampleBills() : null;

  const open = async (clientId: string) => {
    if (!cloud) return;
    setOpening(clientId);
    try {
      // Prices first: opening compares the saved equipment with today's recommendation, which uses them.
      if (loadsPrices) {
        await ensurePrices(cloud.db);
        await loadPriceList(cloud.db, clientId);
      }
      const fromDb = await openClient(cloud.db, clientId, { crew: isCrew });
      const draft = loadCloudDraft(clientId);
      const { useDraft, dropped } = draftChoice(draft, fromDb.cloud!.savedInputs);
      if (dropped) clearCloudDraft();
      setNotice(
        dropped
          ? 'This client was saved on another device after your last edits here, so the latest saved version is shown. The older unsaved edits on this device were dropped.'
          : (fromDb.cloud?.notice ?? null),
      );
      const next = useDraft ? { ...draft!, cloud: fromDb.cloud, overrides: fromDb.overrides } : fromDb;
      setP({ ...next, ...(draft?.quoteTerms ? { quoteTerms: draft.quoteTerms } : {}), ...(draft?.drawing ? { drawing: draft.drawing } : {}) });
      setSaveState({ kind: 'idle' });
      setTab(isCrew ? 'install' : next.surfaces.length ? 'sizing' : 'setup');
    } catch (e) {
      // The client that stays on screen may be the sample: work its design out again with its own prices.
      setPricesTick((t) => t + 1);
      setSaveState({ kind: 'error', message: (e as Error).message });
    } finally {
      setOpening(null);
    }
  };

  const save = () => (p ? saveProjectState(p) : Promise.resolve());

  const saveProjectState = async (p0: ProjectState) => {
    if (!cloud) return;
    let p = p0;
    // Billy 2026-12-10: a typed but un-added bill month, and no monthly use, gave the server's raw
    // "monthly_kwh must be a positive number". Add the typed month, size from the bills when nothing
    // else gives the monthly use, and otherwise say in plain words what to fill in.
    try {
      const added = pendingBill.current ? await pendingBill.current() : null;
      const bills = added ?? billsState.bills;
      if (!(p.monthlyKwh > 0) && p.assumptions.usageSource !== 'appliances') {
        const fromBills = billSizing(bills, p.assumptions.ratePhpPerKwh, billsState.months);
        if (fromBills && fromBills.kwh > 0) {
          p = applyBillsToSizing(p, fromBills);
          const applied = p;
          setP((s) => (s ? applyBillsToSizing(s, fromBills) : applied));
        }
      }
    } catch (e) {
      setSaveState({ kind: 'error', message: (e as Error).message });
      return;
    }
    if (!(p.monthlyKwh > 0)) {
      setSaveState({ kind: 'error', message: noUsageMessage(p.assumptions.usageSource) });
      return;
    }
    if (compute(p, compat).preliminary) {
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
      // Billy 2026-12-10: a good Save on Project & assumptions opens Sizing by itself.
      if (tabRef.current === 'setup') {
        setTab('sizing');
        window.scrollTo({ top: 0 });
      }
    } catch (e) {
      setSaveState({ kind: 'error', message: plainSaveError((e as Error).message, p.assumptions.usageSource) });
    }
  };

  /** Opens this client's purchasing list (1 quote), loads its prices and saves the design so the stored list is priced. */
  const openList = async () => {
    if (!cloud || !p?.cloud) return;
    const st = await openPriceList(cloud.db, p.cloud.clientId);
    if (!st.open) throw new Error(st.reason ?? 'No quotes left. Choose a plan or buy quotes under Plan & billing.');
    await loadPriceList(cloud.db, p.cloud.clientId);
    if (billingDb && billingCompany) void getBilling(billingDb, billingCompany).then(setBilling).catch(() => undefined);
    if (canEdit && !compute(p, compat).preliminary) await saveProjectState(p);
  };
  const lockCard = (variant: 'card' | 'screen') =>
    p && c && quotesSpent ? (
      <UpgradeCard options={c.options} status={lockStatus} clientName={p.clientName} onSolo={!!billing && billing.plan === 'solo' && planActive(billing)} goto={(t) => setTab(t)} />
    ) : p && c ? (
      <PriceListLock
        options={c.options}
        status={lockStatus}
        rates={rough}
        clientName={p.clientName}
        onOpen={canEdit && p.cloud ? openList : undefined}
        goto={(t) => setTab(t)}
        variant={variant}
      />
    ) : null;

  /**
   * Billy 2026-12-01: after new datasheets and prices arrive, redo a client's design in one tap.
   * Drops the panel / inverter / battery picks so each option takes the recommended equipment from
   * today's catalog, reruns the three options and their checks, and saves (the server sizes again
   * with today's catalog and prices).
   */
  const redesign = async () => {
    if (!p) return;
    const custom = !!(p.panelId || p.batteryId || p.inverterId || Object.values(p.optionPicks ?? {}).some((x) => x && (x.panelId || x.batteryId || x.inverterId)));
    if (
      !window.confirm(
        `Redesign ${p.clientName || 'this client'} with the latest equipment and prices?` +
          (custom ? ' Your own panel, inverter and battery picks will be replaced by the recommended ones.' : '') +
          (cloud ? ' The design is saved again.' : ''),
      )
    )
      return;
    const next: ProjectState = { ...p, panelId: '', batteryId: '', inverterId: undefined, optionPicks: undefined };
    setP(next);
    if (cloud && canEdit && next.cloud) await saveProjectState(next);
  };

  const policy: OverridePolicy = cloud && !p?.sample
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

  const cloudOnly = (id: Tab) => id === 'survey' || id === 'permits' || id === 'install' || id === 'aftersales' || id === 'jobcost' || id === 'expenses';
  const always = (id: Tab) => id === 'start' || id === 'clients' || id === 'company' || id === 'billing' || id === 'payments' || id === 'installers' || id === 'equipment' || id === 'suppliers' || id === 'sales';
  // Sales dashboard: owners and sales only (the server refuses everyone else too).
  const canSeeSales = !!cloud && ['owner', 'sales'].includes(cloud.profile.role);
  const tabs = TABS.filter((t) => (cloud ? !cloudOnly(t.id) || !!p?.cloud : !always(t.id) && !cloudOnly(t.id)))
    .filter((t) => always(t.id) || p)
    .filter((t) => t.id !== 'sales' || canSeeSales)
    // Payments: the ARMINO4 team only (platform admins), to confirm GCash / bank payments.
    .filter((t) => t.id !== 'payments' || armino4Team)
    // Installers: the ARMINO4 team only, counts per installer company (no client details).
    .filter((t) => t.id !== 'installers' || armino4Team)
    // Equipment: the ARMINO4 team only (Billy, 10 Dec 2026), every shared panel/inverter/battery, hidden ones too.
    .filter((t) => t.id !== 'equipment' || armino4Team)
    .filter((t) => t.id !== 'start' || tab === 'start' || showGuideTab(isOwner, steps, choices))
    // Job costing: costs and margins are internal (owner, engineer, sales); crew and clients never see it.
    .filter((t) => t.id !== 'jobcost' || canEdit)
    // No quotes left and this client never opened: no quote amounts anywhere (Billy 8 Dec 2026).
    .filter((t) => t.id !== 'jobcost' || !quotesSpent)
    .filter((t) => !isCrew || !PRICED_TABS.has(t.id));

  // A link from another screen (e.g. Quote) never opens a priced tab for crew.
  const view: Tab = isCrew && PRICED_TABS.has(tab) ? (p?.cloud ? 'install' : 'clients') : tab;
  const reloadBills = billsState.reload;
  useEffect(() => {
    if (view === 'sizing' || view === 'setup') reloadBills();
  }, [view, reloadBills]);

  // Next-step guide for this client (Billy, 10 Dec 2026): bill → roof → save → option → checks → purchasing list.
  // It stops there and stays off the Quote page: making the quote is the user's own final decision.
  const guideClientId = cloud && p?.cloud && canEdit ? p.cloud.clientId : null;
  const [seen, setSeenState] = useState<ClientSeen>({});
  useEffect(() => setSeenState(guideClientId ? readSeen(guideClientId) : {}), [guideClientId]);
  const setSeen = (patch: ClientSeen) => {
    if (!guideClientId) return;
    const next = { ...readSeen(guideClientId), ...patch };
    writeSeen(guideClientId, next);
    setSeenState(next);
  };
  const everSaved = !!p?.cloud && Object.keys(p.cloud.designIds).length > 0;
  const clientGuide =
    p && c && guideClientId
      ? clientSteps(
          {
            hasUsage: p.monthlyKwh > 0 || billsState.bills.length > 0,
            hasSurfaces: p.surfaces.length > 0 && !c.preliminary,
            saved: everSaved && !dirty,
            everSaved,
            blocked: !!v?.blocked,
            selectedOption: p.selectedOption,
            listOpen: !priceLocked,
            quotesSpent,
          },
          seen,
        )
      : null;
  // Project & assumptions has its own 4 steps (Billy, 10 Dec 2026): bill, surfaces, Use for sizing, Save.
  const tabBills = p && cloud && p.cloud && billsState.loaded ? billSizing(billsState.bills, p.assumptions.ratePhpPerKwh, billsState.months) : null;
  const fromAppliances = p?.assumptions.usageSource === 'appliances';
  const setupGuide =
    p && c && guideClientId
      ? setupTabSteps({
          hasBills: billsState.bills.length > 0 || fromAppliances,
          hasSurfaces: p.surfaces.length > 0 && !c.preliminary,
          usedForSizing: fromAppliances ? p.monthlyKwh > 0 : !!tabBills && p.monthlyKwh > 0 && !billDrift(p, tabBills).kwh,
          saved: everSaved && !dirty,
          everSaved,
        })
      : null;
  // On that tab its own steps show until they are all done; then the client guide carries on.
  const guideSteps = view === 'setup' && setupGuide && nextStep(setupGuide) ? setupGuide : clientGuide;
  // Looking at green checks for a saved design counts as checked.
  useEffect(() => {
    if (view === 'checks' && guideClientId && everSaved && !dirty && v && !v.blocked && !seen.checks) setSeen({ option: true, checks: true });
  }, [view, guideClientId, everSaved, dirty, v?.blocked]);
  const GUIDE_VIEWS: Tab[] = ['setup', 'survey', 'sizing', 'checks', 'bom', 'schematic', 'drawings'];
  /** Opens the page of a step, scrolls to the part it is about and lights it up for a moment. */
  const runStep = (step: ClientStep, opts?: { pickedHere?: boolean }) => {
    const a = step.action;
    if (a.kind === 'save') return void save();
    if (a.kind === 'pick') {
      if (opts?.pickedHere) {
        setSeen({ option: true });
        setTab('checks');
      } else setTab('sizing');
      window.scrollTo({ top: 0 });
      return;
    }
    setTab(a.tab);
    window.setTimeout(() => {
      const el = a.anchor ? document.getElementById(a.anchor) : null;
      if (!el) return window.scrollTo({ top: 0, behavior: 'smooth' });
      // A single button goes to the middle of the screen, above the guide bar; a card starts at the top.
      el.scrollIntoView({ behavior: 'smooth', block: el.offsetHeight < 120 ? 'center' : 'start' });
      el.classList.remove('step-flash');
      void el.offsetWidth;
      el.classList.add('step-flash');
    }, 80);
  };
  const guideBar =
    guideSteps && GUIDE_VIEWS.includes(view) ? (
      seen.hidden ? (
        <button type="button" className="link ns-show no-print" onClick={() => setSeen({ hidden: false })}>
          Show the step-by-step guide
        </button>
      ) : (
        <NextStepBar steps={guideSteps} label={guideSteps === setupGuide ? 'This page' : undefined} view={view} selectedOption={p!.selectedOption} busy={saveState.kind === 'saving'} run={runStep} hide={() => setSeen({ hidden: true })} />
      )
    ) : null;

  const menu = splitMenu(tabs, { clientOpen: !!p, crew: isCrew });
  const menuItem = (t: { id: Tab; name: string }) => (
    <button key={t.id} role="tab" aria-selected={view === t.id} className={view === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
      {t.name}
      {t.id === 'checks' && v?.blocked ? <span className="dot fail" aria-label="red checks" /> : null}
    </button>
  );
  const menuSections = (items: { id: Tab; name: string }[]) => (
    <>
      {GROUPS.map((g) => {
        const own = items.filter((t) => g.ids.includes(t.id));
        return own.length ? (
          <div key={g.title ?? 'main'} className="sb-group">
            {g.title && <div className="sb-title">{g.title}</div>}
            {own.map(menuItem)}
          </div>
        ) : null;
      })}
      {/* A tab not placed in a group still shows. */}
      {items.filter((t) => !GROUPS.some((g) => g.ids.includes(t.id))).map(menuItem)}
    </>
  );

  return (
    <div className={`shell${menuOpen ? ' menu-open' : ''}`}>
      <aside className="sidebar no-print" aria-label="Main menu">
        <div className="sb-brand">
          <img className="app-logo" src="/icons/app-logo-96.png" width={36} height={36} alt="" />
          <div>
            <strong>ARMINO4</strong>
            <span>Solar Edition</span>
          </div>
          <button type="button" className="sb-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            ✕
          </button>
        </div>
        <button type="button" className="sb-project" title="Open or switch client" disabled={!cloud} onClick={() => setTab('clients')}>
          {cloud?.profile.logoUrl && <img className="sb-company-logo" src={cloud.profile.logoUrl} alt="" />}
          <span>
            <strong>{p ? p.clientName || 'Untitled project' : 'Open a client'}</strong>
            <small>{cloud ? cloud.profile.companyName : 'Local preview'}</small>
          </span>
          {cloud && <span aria-hidden="true">⇄</span>}
        </button>
        <nav className="sb-nav" role="tablist" aria-orientation="vertical">
          {isCrew ? menuSections(menu.main) : <div className="sb-group">{menu.main.map(menuItem)}</div>}
          {menu.more.length > 0 && (
            <>
              <button type="button" className="sb-more" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
                <span aria-hidden="true">{moreOpen ? '▾' : '▸'}</span> {moreOpen ? 'Less' : 'More'}
                {!moreOpen && <small>{menu.more.length} pages</small>}
              </button>
              {/* Closed: the page on screen still shows, so it is clear where you are. */}
              {moreOpen ? menuSections(menu.more) : <div className="sb-group">{menu.more.filter((t) => t.id === view).map(menuItem)}</div>}
            </>
          )}
        </nav>
        {cloud && canEdit && <HowToButton />}
        {cloud && <InstallApp db={cloud.db} />}
        <div className="sb-display">
          <ThemeSwitch />
        </div>
        {cloud && (
          <div className="sb-user">
            <span className="sb-avatar" aria-hidden="true">
              {initials(cloud.profile.fullName ?? cloud.profile.companyName)}
            </span>
            <span className="sb-user-name">
              <strong>{cloud.profile.fullName ?? 'Me'}</strong>
              <small>{ROLE_NAME[cloud.profile.role] ?? cloud.profile.role}</small>
            </span>
            <button type="button" className="ghost small" onClick={cloud.signOut}>
              Sign out
            </button>
          </div>
        )}
      </aside>
      {menuOpen && <div className="sb-overlay no-print" onClick={() => setMenuOpen(false)} />}
      <div className="app">
      <header>
        <div className="header-brand">
          <button type="button" className="sb-toggle no-print" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            ☰
          </button>
          <div>
          <h1>{TABS.find((t) => t.id === view)?.name ?? ''}</h1>
          <span className="muted">
            {cloud ? `${cloud.profile.companyName} · ` : ''}
            {p ? p.clientName || 'Untitled project' : 'Open or create a client'}
          </span>
          </div>
        </div>
        <div className="row">
          {c && p && c.options.length > 0 && (
            <Select aria-label="Option" value={p.selectedOption} onChange={(e) => set((s) => ({ ...s, selectedOption: e.target.value as ProjectState['selectedOption'] }))}>
              {c.options.map((o) => (
                <option key={o.option.label} value={o.option.label}>
                  {o.option.label}
                  {o.blocked ? ' · red checks' : ''}
                </option>
              ))}
            </Select>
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
          {badge && (
            <button
              className={`ghost small trial-chip${badge.urgent ? ' urgent' : ''}`}
              title="30-day free trial: 3 client quotes, 1 user. Open Plan & billing to choose a plan."
              onClick={() => setTab('billing')}
            >
              {badge.text}
            </button>
          )}
          {cloud && (
            <HelpBox
              db={cloud.db}
              page={TABS.find((t) => t.id === view)?.name ?? view}
              answers={INSTALLER_ANSWERS}
              phone={SUPPORT_PHONE}
              client={p?.cloud ? { id: p.cloud.clientId, name: p.clientName || 'this client', unsaved: dirty } : null}
            />
          )}
          {!cloud && (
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
      {pricesError && <div className="banner fail">{pricesError}</div>}
      {notice && (
        <div className="banner warn">
          {notice}{' '}
          <button className="link" onClick={() => setNotice(null)}>
            OK
          </button>
        </div>
      )}
      {p?.sample && SAMPLE_VIEWS.has(view) && <SampleBanner addOwn={addOwnClient} />}
      <main>
        {view === 'start' && cloud && <SampleCard open={openSample} />}
        {view === 'start' && cloud && steps && (
          <SetupGuide
            db={cloud.db}
            profile={cloud.profile}
            steps={steps}
            choices={choices}
            setChoices={(ch) => {
              setChoices(ch);
              if (ch.hidden) setTab('clients');
            }}
            refresh={cloud.refresh}
            reload={reloadFacts}
            open={(id) => void open(id)}
          />
        )}
        {view === 'start' && cloud && !steps && <p className="muted">Loading…</p>}
        {view === 'company' && cloud && (
          <CompanyScreen
            db={cloud.db}
            profile={cloud.profile}
            refresh={cloud.refresh}
            openGuide={
              isOwner
                ? () => {
                    setChoices({ ...choices, hidden: false });
                    reloadFacts();
                    setTab('start');
                  }
                : undefined
            }
          />
        )}
        {view === 'suppliers' && cloud && <SuppliersScreen db={cloud.db} profile={cloud.profile} />}
        {view === 'sales' && cloud && canSeeSales && <SalesScreen db={cloud.db} open={(id) => void open(id)} />}
        {view === 'clients' && cloud && (
          <>
            {opening && <p className="muted">Opening…</p>}
            <ClientsScreen db={cloud.db} currentId={p?.cloud?.clientId} open={open} canEdit={canEdit} openSample={canEdit ? openSample : undefined} sampleOpen={!!p?.sample} />
          </>
        )}
        {view === 'payments' && cloud && armino4Team && <PaymentsScreen db={cloud.db} />}
        {view === 'installers' && cloud && armino4Team && <InstallersScreen db={cloud.db} />}
        {view === 'equipment' && cloud && armino4Team && <EquipmentScreen db={cloud.db} />}
        {view === 'billing' && cloud && (
          <BillingScreen db={cloud.db} companyId={cloud.profile.companyId} isOwner={cloud.profile.role === 'owner'} returned={billingReturn} />
        )}
        {p && c && view === 'setup' && (
          <div className="stack">
            {cloud && p.cloud && (
              <BillsCard db={cloud.db} companyId={cloud.profile.companyId} clientId={p.cloud.clientId} canEdit={canEdit} p={p} set={set} billsState={billsState} pendingBill={pendingBill} />
            )}
            {shownBills && <SampleBills bills={shownBills} />}
            <SetupScreen
              p={p}
              set={set}
              eq={c?.eq ?? equipment(p, compat)}
              compat={compat}
              hideEquipment={quotesSpent}
              c={c}
              bills={shownBills ? billSizing(shownBills, p.assumptions.ratePhpPerKwh) : cloud && p.cloud && billsState.loaded ? billSizing(billsState.bills, p.assumptions.ratePhpPerKwh, billsState.months) : null}
            />
          </div>
        )}
        {p && c && view === 'survey' && cloud && p.cloud && (
          <SurveyScreen
            p={p}
            set={set}
            panel={c.eq.panel}
            goto={setTab}
            companyName={cloud.profile.companyName}
            cloud={{
              db: cloud.db,
              companyId: cloud.profile.companyId,
              clientId: p.cloud.clientId,
              canWork: canEdit || cloud.profile.role === 'crew',
              canEdit,
              userId: cloud.profile.userId,
              userName: cloud.profile.fullName ?? null,
            }}
          />
        )}
        {p && c && view === 'sizing' && !c.preliminary && !priceLocked && oldPricesCard('sizing')}
        {p && c && view === 'sizing' && !c.preliminary && priceLocked && !quotesSpent && lockCard('card')}
        {p && c && view === 'sizing' && quotesSpent && lockCard('screen')}
        {p && c && view === 'sizing' && !quotesSpent && (
          <SizingScreen
            p={p}
            c={c}
            set={set}
            goto={setTab}
            redesign={canEdit && !p.sample ? redesign : undefined}
            busy={saveState.kind === 'saving'}
            bills={shownBills ? billSizing(shownBills, p.assumptions.ratePhpPerKwh) : cloud && p.cloud && billsState.loaded ? billSizing(billsState.bills, p.assumptions.ratePhpPerKwh, billsState.months) : null}
            canEdit={canEdit}
            cloud={cloud && !isCrew && !p.sample ? { db: cloud.db, companyId: cloud.profile.companyId } : undefined}
            showPrices={!isCrew && !priceLocked}
            compat={compat}
            reloadPrices={
              cloud && loadsPrices
                ? async () => {
                    if (listClientId) await loadPriceList(cloud.db, listClientId);
                    else {
                      await applyClientPrices(cloud.db, null, false).catch(() => false);
                      setPricesTick((t) => t + 1);
                    }
                  }
                : undefined
            }
          />
        )}
        {p && c && view === 'checks' && quotesSpent && lockCard('screen')}
        {p && c && view === 'checks' && !quotesSpent && (v ? (
            <ChecksScreen
              v={v}
              policy={policy}
              alternatives={c.eq.batteryAlternatives}
              hidePrices={isCrew || priceLocked}
              recommendedBatteryId={c.eq.recBattery.id}
              useBattery={canEdit ? (id) => set((s) => ({ ...s, batteryId: id })) : undefined}
            />
          ) : <Empty error={c.error} />)}
        {p && c && view === 'bom' && priceLocked && lockCard('screen')}
        {p && c && view === 'bom' && !priceLocked && v && oldPricesCard('bom')}
        {p && c && view === 'bom' && !priceLocked && (v ? <BomScreen v={v} set={set} goto={setTab} clientName={p.clientName} companyName={cloud?.profile.companyName} logoUrl={cloud?.profile.logoUrl ?? undefined} oldIds={oldPriceIds(oldPrices, v.option.label)} /> : <Empty error={c.error} />)}
        {p && c && view === 'quote' && priceLocked && lockCard('screen')}
        {p && c && view === 'quote' && !priceLocked && v && oldPricesCard('quote')}
        {p && c && view === 'quote' && !priceLocked &&
          (v ? <QuoteScreen p={p} c={c} set={set} goto={setTab} cloud={cloud && !p.sample ? { db: cloud.db, canEdit, dirty, companyId: cloud.profile.companyId, isOwner: cloud.profile.role === 'owner' } : undefined} /> : <Empty error={c.error} />)}
        {p && c && view === 'schematic' && quotesSpent && lockCard('screen')}
        {p && c && view === 'schematic' && !quotesSpent &&
          (v ? (
            <SchematicScreen p={p} c={c} v={v} set={set} canEdit={canEdit} goto={setTab} companyName={cloud?.profile.companyName} logoUrl={cloud?.profile.logoUrl ?? undefined} />
          ) : (
            <Empty error={c.error} />
          ))}
        {p && c && view === 'drawings' && quotesSpent && lockCard('screen')}
        {p && c && view === 'drawings' && !quotesSpent &&
          (v ? (
            <DrawingsScreen
              p={p}
              c={c}
              v={v}
              set={set}
              goto={setTab}
              companyName={cloud?.profile.companyName}
              logoUrl={cloud?.profile.logoUrl ?? undefined}
              canEdit={canEdit}
              cloud={cloud && p.cloud ? { db: cloud.db, clientId: p.cloud.clientId } : undefined}
            />
          ) : (
            <Empty error={c.error} />
          ))}
        {p && c && view === 'permits' && cloud && p.cloud &&
          (v ? (
            <PermitsScreen
              p={p}
              c={c}
              v={v}
              set={set}
              goto={setTab}
              companyName={cloud.profile.companyName}
              logoUrl={cloud.profile.logoUrl ?? undefined}
              cloud={{ db: cloud.db, companyId: cloud.profile.companyId, clientId: p.cloud.clientId, canEdit }}
            />
          ) : (
            <Empty error={c.error} />
          ))}
        {p && c && view === 'install' && cloud && p.cloud &&
          (v ? (
            <InstallationScreen
              p={p}
              c={c}
              v={v}
              goto={setTab}
              companyName={cloud.profile.companyName}
              cloud={{
                db: cloud.db,
                companyId: cloud.profile.companyId,
                clientId: p.cloud.clientId,
                canWork: canEdit || cloud.profile.role === 'crew',
                canEdit,
                userId: cloud.profile.userId,
                userName: cloud.profile.fullName ?? null,
              }}
            />
          ) : (
            <Empty error={c.error} />
          ))}
        {p && view === 'jobcost' && cloud && p.cloud && canEdit && <JobCostScreen db={cloud.db} clientId={p.cloud.clientId} clientName={p.clientName} />}
        {p && view === 'expenses' && cloud && p.cloud && (
          <ExpensesScreen
            key={p.cloud.clientId}
            db={cloud.db}
            companyId={cloud.profile.companyId}
            clientId={p.cloud.clientId}
            clientName={p.clientName}
            canEdit={cloud.profile.role === 'owner'}
            userName={cloud.profile.fullName ?? ''}
          />
        )}
        {p && c && view === 'aftersales' && cloud && p.cloud &&
          (v ? (
            <AfterSalesScreen
              p={p}
              c={c}
              v={v}
              goto={setTab}
              companyName={cloud.profile.companyName}
              cloud={{
                db: cloud.db,
                companyId: cloud.profile.companyId,
                clientId: p.cloud.clientId,
                canWork: canEdit || cloud.profile.role === 'crew',
                canEdit,
                userId: cloud.profile.userId,
                userName: cloud.profile.fullName ?? null,
              }}
            />
          ) : (
            <Empty error={c.error} />
          ))}
        {guideBar}
        {p?.sample && <SampleTour view={view} goto={setTab} addOwn={addOwnClient} />}
      </main>
      <footer className="muted">
        {cloud
          ? 'Designs are sized again on the server when you save; the saved checks are the ones that count for the quote.'
          : 'Local preview: saved on this device only.'}{' '}
        {isCrew ? '' : p?.sample ? 'Prices on the sample client are examples, not from a supplier.' : priceSourcesText()} Designs are for review and must be checked by a licensed PEE.{' '}
        <span className="legal-links">
          <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a>
        </span>
      </footer>
      </div>
    </div>
  );
}

function Empty({ error }: { error?: string }) {
  return <div className="banner warn">{error ? `No design: ${error}` : 'Add a surface and monthly use to see options.'}</div>;
}
