/**
 * Next-step guide for one client (Billy, 10 Dec 2026: "after Add this bill, what's next? We need to guide the new user").
 * The company setup has its own guide (Get started tab, onboarding.ts); this one walks a client's design from
 * bill to proposal link. Every "done" comes from the client's own data, except two things the app can't see
 * in the database (looked at Sizing, looked at the checks), which are kept on this device.
 */

export type ClientStepId = 'usage' | 'roof' | 'save' | 'option' | 'checks' | 'list' | 'quote' | 'send';
/** The page a step's button opens (a subset of App's tabs). */
export type StepTab = 'setup' | 'sizing' | 'checks' | 'bom' | 'quote' | 'billing';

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
  /** A quote PDF was made (not a draft). */
  quoteMade: boolean;
  /** A proposal link was made and not withdrawn. */
  linkSent: boolean;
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
  const quoted = f.quoteMade || f.linkSent;
  const optionDone = !!seen.option || !!seen.checks || f.listOpen || quoted;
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
      done: !f.blocked && (!!seen.checks || f.listOpen || quoted),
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
    {
      id: 'quote',
      title: 'Make the quote',
      hint: 'Check the labour, permits and payment terms, then tap Make PDF quote for a PDF with your logo.',
      done: quoted,
      action: { kind: 'go', tab: 'quote', anchor: 'step-quote' },
      button: 'Make the quote',
    },
    {
      id: 'send',
      title: 'Send the proposal link',
      hint: 'Tap Make link and send it by Messenger, Viber or email: the client compares the options, signs and pays the deposit from their phone.',
      done: f.linkSent,
      action: { kind: 'go', tab: 'quote', anchor: 'step-send' },
      button: 'Send the proposal link',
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
