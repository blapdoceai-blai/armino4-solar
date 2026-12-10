/**
 * Next-step guide for one client (Billy, 10 Dec 2026: "after Add this bill, what's next? We need to guide the new user").
 * It ends at the purchasing list (Billy, 10 Dec 2026): making the quote is the installer's final decision after
 * everything is reviewed and accepted, so the guide never pushes anyone into it.
 * The company setup has its own guide (Get started tab, onboarding.ts); this one walks a client's design from
 * bill to proposal link. Every "done" comes from the client's own data, except two things the app can't see
 * in the database (looked at Sizing, looked at the checks), which are kept on this device.
 */

export type ClientStepId = 'usage' | 'roof' | 'save' | 'option' | 'checks' | 'list' | 'bill' | 'surfaces' | 'use';
/** The page a step's button opens (a subset of App's tabs). */
export type StepTab = 'setup' | 'sizing' | 'checks' | 'bom' | 'billing';

export interface ClientFacts {
  /** Bills added, appliance list made or monthly kWh typed. */
  hasUsage: boolean;
  /** At least one roof, wall or carport surface. */
  hasSurfaces: boolean;
  /** Saved at least once and nothing changed since. */
  saved: boolean;
  /** Saved once before (even if changed since). */
  everSaved: boolean;
  /** The selected option has red (blocking) checks. */
  blocked: boolean;
  selectedOption: string;
  /** This client's itemised purchasing list and prices are open (counted as 1 quote). */
  listOpen: boolean;
  /** No quotes left on the plan and this client's list was never opened. */
  quotesSpent: boolean;
}

/** Kept on this device per client: what the app can't tell from the database. */
export interface ClientSeen {
  option?: boolean;
  checks?: boolean;
  hidden?: boolean;
}

export interface ClientStep {
  id: ClientStepId;
  title: string;
  /** One plain sentence: what to do and why. */
  hint: string;
  done: boolean;
  /** Something needs fixing before going on (red checks, no quotes left). */
  stuck?: string;
  /** What the big button does. */
  action: { kind: 'go'; tab: StepTab; anchor?: string } | { kind: 'save' } | { kind: 'pick' };
  button: string;
}

export function clientSteps(f: ClientFacts, seen: ClientSeen): ClientStep[] {
  const optionDone = !!seen.option || !!seen.checks || f.listOpen;
  return [
    {
      id: 'usage',
      title: 'Add the electric bill',
      hint: 'Scan or type at least one month of the client’s electric bill (kWh and ₱), then tap Add this bill. No bill yet? Use the appliance list.',
      done: f.hasUsage,
      action: { kind: 'go', tab: 'setup', anchor: 'step-bills' },
      button: 'Add a bill',
    },
    {
      id: 'roof',
      title: 'Add the roof',
      hint: 'Tap + Add surface and enter where panels can go: roof, wall or carport, its direction and how many panels fit.',
      done: f.hasSurfaces,
      action: { kind: 'go', tab: 'setup', anchor: 'step-roof' },
      button: 'Add the roof',
    },
    {
      id: 'save',
      title: 'Save the design',
      hint: 'Saving sizes the system on the server and keeps it, so you can open it on any phone or computer.',
      done: f.saved,
      action: { kind: 'save' },
      button: f.everSaved ? 'Save the changes' : 'Save the design',
    },
    {
      id: 'option',
      title: 'Pick an option',
      hint: 'Compare Good, Better and Best on Sizing (size, battery, price, savings) and tap Select on the one for this client.',
      done: optionDone,
      action: { kind: 'pick' },
      button: 'Compare the options',
    },
    {
      id: 'checks',
      title: 'Check safety',
      hint: 'Every check must be green or reviewed before you quote: string voltage, inverter limits and battery fit.',
      done: !f.blocked && (!!seen.checks || f.listOpen),
      stuck: f.blocked ? `${f.selectedOption} has red checks. Open them to see why, or pick another option.` : undefined,
      action: { kind: 'go', tab: 'checks' },
      button: f.blocked ? 'See the red checks' : 'Open the safety checks',
    },
    {
      id: 'list',
      title: 'Open the purchasing list',
      hint: 'The itemised list with supplier prices. Opening it uses 1 quote of your plan or trial.',
      done: f.listOpen,
      stuck: f.quotesSpent && !f.listOpen ? 'No quotes left. Choose a plan or buy a quote to price this client.' : undefined,
      action: f.quotesSpent && !f.listOpen ? { kind: 'go', tab: 'billing' } : { kind: 'go', tab: 'bom' },
      button: f.quotesSpent && !f.listOpen ? 'Plan & billing' : 'Open the purchasing list',
    },
  ];
}

/** The fields of a surface this check reads (SurfaceInput has more). */
interface SurfaceLike {
  name: string;
  direction: string;
  maxPanels: number;
}

/**
 * Step 2 is required (Billy, 10 Dec 2026). + Add surface fills in a name, 4 panels and "unknown" facing, which
 * looks done though nobody entered anything. A surface counts once the user picked which way it faces.
 */
export function roofStatus(surfaces: SurfaceLike[]): { done: boolean; message: string | null; unpicked: string[] } {
  const real = surfaces.filter((s) => s.maxPanels > 0);
  if (!real.length)
    return { done: false, unpicked: [], message: 'Add the roof first: under Step 2 tap + Add surface, pick which way it faces and type how many panels fit.' };
  const unpicked = real.filter((s) => s.direction === 'unknown').map((s) => s.name || 'a surface');
  if (unpicked.length)
    return { done: false, unpicked, message: `Pick which way ${unpicked.join(' and ')} faces (the Faces box under Step 2), and check how many panels fit.` };
  return { done: true, unpicked: [], message: null };
}

/** What the Project & assumptions tab needs (Billy, 10 Dec 2026). */
export interface SetupTabFacts {
  /** At least one bill on file, or the appliance list is the source of the monthly use. */
  hasBills: boolean;
  /** At least one roof, wall or carport surface, with its facing picked (roofStatus). */
  hasSurfaces: boolean;
  /** A surface was added but its facing is still unpicked. */
  surfaceUnpicked?: boolean;
  /** The monthly kWh used for sizing matches the bills (Use for sizing pressed), or the appliance list is used. */
  usedForSizing: boolean;
  /** Saved and nothing changed since. */
  saved: boolean;
  everSaved: boolean;
}

/**
 * The guide while on Project & assumptions, in Billy's order (10 Dec 2026): 1 scan or choose the bill,
 * 2 roof, wall and carport surfaces, 3 Use for sizing, 4 Save. A good Save then opens Sizing by itself.
 */
export function setupTabSteps(f: SetupTabFacts): ClientStep[] {
  return [
    {
      id: 'bill',
      title: 'Scan the electric bill',
      hint: 'Tap Scan bill with camera, or Choose photos or PDF, then Read bill. No photo? Type the month, kWh and ₱ and tap Add this bill.',
      done: f.hasBills,
      action: { kind: 'go', tab: 'setup', anchor: 'step-bills' },
      button: 'Scan the bill',
    },
    {
      id: 'surfaces',
      title: 'Add the roof, wall or carport',
      hint: 'Required. Under Step 2, tap + Add surface, pick which way it faces and type how many panels fit.',
      done: f.hasSurfaces,
      action: { kind: 'go', tab: 'setup', anchor: 'step-roof' },
      button: f.surfaceUnpicked ? 'Pick which way it faces' : 'Add a surface',
    },
    {
      id: 'use',
      title: 'Use the bills for sizing',
      hint: 'Under the bills, tap Use for sizing so the design is sized from the bills’ average kWh and rate.',
      done: f.usedForSizing,
      action: { kind: 'go', tab: 'setup', anchor: 'step-use' },
      button: 'Show Use for sizing',
    },
    {
      id: 'save',
      title: 'Save',
      hint: 'Saving sizes the system and keeps it. Sizing opens by itself after a good save.',
      done: f.saved,
      action: { kind: 'save' },
      button: f.everSaved ? 'Save the changes' : 'Save and go to Sizing',
    },
  ];
}

/** The step to do now: the first one not done (steps can be done out of order). Null when all are done. */
export function nextStep(steps: ClientStep[]): ClientStep | null {
  return steps.find((s) => !s.done) ?? null;
}

const key = (clientId: string) => `armino4.clientsteps.${clientId}`;

export function readSeen(clientId: string): ClientSeen {
  try {
    const raw = localStorage.getItem(key(clientId));
    return raw ? (JSON.parse(raw) as ClientSeen) : {};
  } catch {
    return {};
  }
}

export function writeSeen(clientId: string, seen: ClientSeen): void {
  try {
    localStorage.setItem(key(clientId), JSON.stringify(seen));
  } catch {
    /* private mode: the guide just forgets */
  }
}
