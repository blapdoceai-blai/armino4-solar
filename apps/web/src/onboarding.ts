/**
 * Setup guide for a newly signed-up installer company: company details, logo, quote prices,
 * suppliers, team, first client. Each step's "done" comes from data the company already has, so
 * the guide needs no table of its own; only "skip" choices and hiding the guide stay on the device.
 */

export type StepId = 'details' | 'logo' | 'prices' | 'suppliers' | 'team' | 'client';

export interface SetupFacts {
  address: string;
  contact: string;
  /** Region code where the company installs (supplier regions); '' when not set. */
  region: string;
  logoPath: string | null;
  /** The quote pricing build-up (costs, overhead, margin, VAT or non-VAT) saved at least once (companies.pricing_defaults). */
  pricingSet: boolean;
  /** Suppliers this company invited or typed in itself (not the shared list everyone sees). */
  ownSuppliers: number;
  /** Open supplier links. */
  supplierInvites: number;
  /** Suppliers anyone can use (the shared list), for the "use the shared list" choice. */
  sharedSuppliers: number;
  members: number;
  teamInvites: number;
  clients: number;
}

export interface LocalChoices {
  /** Steps the owner chose to skip for now. */
  skipped: StepId[];
  /** The guide was closed; it no longer opens by itself or shows as a tab. */
  hidden: boolean;
}

export const NO_CHOICES: LocalChoices = { skipped: [], hidden: false };

export interface Step {
  id: StepId;
  title: string;
  /** One line under the title: why this step matters. */
  why: string;
  done: boolean;
  skipped: boolean;
  /** Can be skipped and still count as set up. */
  optional: boolean;
}

const filled = (s: string) => s.trim().length > 0;

export function setupSteps(f: SetupFacts, ch: LocalChoices = NO_CHOICES): Step[] {
  const skip = (id: StepId) => ch.skipped.includes(id);
  const steps: Omit<Step, 'skipped'>[] = [
    {
      id: 'details',
      title: 'Company details',
      why: 'Your name, address, contact and TIN print on every quote, proposal, drawing and the client portal. Your region decides which suppliers price your jobs.',
      done: filled(f.address) && filled(f.contact) && filled(f.region),
      optional: false,
    },
    {
      id: 'logo',
      title: 'Logo',
      why: 'Shows on quotes, the purchasing lists, drawings, proposal links and the client portal.',
      done: !!f.logoPath,
      optional: true,
    },
    {
      id: 'prices',
      title: 'Prices and tax',
      why: 'Your labour, permits, overhead, margin and VAT or non-VAT, plus quote validity and warranty, so every new quote starts with your numbers.',
      done: f.pricingSet,
      optional: false,
    },
    {
      id: 'suppliers',
      title: 'Suppliers',
      why: 'Quotes use the cheapest current price per item from suppliers that deliver to the job\'s region. Invite yours so their prices are the ones you pay.',
      done: f.ownSuppliers > 0 || f.supplierInvites > 0,
      optional: true,
    },
    {
      id: 'team',
      title: 'Team',
      why: 'Engineers, sales and crew get their own login and role. Working alone? Skip this.',
      done: f.members > 1 || f.teamInvites > 0,
      optional: true,
    },
    {
      id: 'client',
      title: 'First client',
      why: 'Add a client, scan their electric bill and get three sized options with safety checks and a quote.',
      done: f.clients > 0,
      optional: false,
    },
  ];
  return steps.map((s) => ({ ...s, skipped: !s.done && skip(s.id) }));
}

/** Done or skipped. */
export const settled = (s: Step) => s.done || s.skipped;

export const doneCount = (steps: Step[]) => steps.filter(settled).length;

export const allSettled = (steps: Step[]) => steps.every(settled);

/** The step to open: the first one neither done nor skipped, else the last. */
export function firstOpen(steps: Step[]): StepId {
  return (steps.find((s) => !settled(s)) ?? steps[steps.length - 1]!).id;
}

/** The guide opens by itself for an owner whose company has no clients yet, unless they closed it. */
export function autoOpen(isOwner: boolean, f: Pick<SetupFacts, 'clients'>, ch: LocalChoices): boolean {
  return isOwner && f.clients === 0 && !ch.hidden;
}

/** The "Get started" tab shows for owners until every step is done or skipped, or the guide is closed. */
export function showGuideTab(isOwner: boolean, steps: Step[] | null, ch: LocalChoices): boolean {
  return isOwner && !!steps && !ch.hidden && !allSettled(steps);
}

// ---------------------------------------------------------------- device storage

const key = (companyId: string) => `armino4.setup.${companyId}`;
const IDS: StepId[] = ['details', 'logo', 'prices', 'suppliers', 'team', 'client'];

export function readChoices(companyId: string, store: Pick<Storage, 'getItem'> | null = safeStorage()): LocalChoices {
  try {
    const raw = store?.getItem(key(companyId));
    if (!raw) return NO_CHOICES;
    const o = JSON.parse(raw) as Partial<LocalChoices>;
    return {
      skipped: Array.isArray(o.skipped) ? o.skipped.filter((x): x is StepId => IDS.includes(x as StepId)) : [],
      hidden: o.hidden === true,
    };
  } catch {
    return NO_CHOICES;
  }
}

export function writeChoices(companyId: string, ch: LocalChoices, store: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    store?.setItem(key(companyId), JSON.stringify(ch));
  } catch {
    /* private mode or full storage: the guide just forgets */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
