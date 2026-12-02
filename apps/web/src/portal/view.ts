// What the client portal page receives from the `portal` function (supabase/functions/portal), and
// pure helpers shared by the page and the installer's After-sales tab.
import {
  alerts,
  isOpen,
  mergeWarranties,
  taskViews,
  warrantyView,
  type TaskRecord,
  type TaskView,
  type TicketPriority,
  type TicketStatus,
  type VisitRecord,
  type WarrantyRecord,
  type WarrantyView,
} from '../aftersales';

/** What the installer's app stores for the portal (client_portals.summary). */
export interface PortalSummary {
  systemText: string | null;
  kWp: number | null;
  hasBattery: boolean;
  installedOption: string | null;
  backup: string | null;
  monthlySavingPhp: number | null;
  /** The suggested standard warranties (saved rows win). */
  warranties: WarrantyRecord[];
}

export interface PortalTicket {
  id: string;
  title: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  description: string | null;
  reportedOn: string;
  visitOn: string | null;
  resolution: string | null;
  resolvedOn: string | null;
  fromClient: boolean;
}

export interface PortalData {
  today: string;
  company: { name: string; address: string | null; contact: string | null; logoPath?: string | null };
  client: { name: string; address: string | null };
  supportContact: string | null;
  welcomeNote: string | null;
  monitoring: { app: string | null; url: string } | null;
  allowTickets: boolean;
  summary: PortalSummary;
  commissionedOn: string | null;
  installedOption: string | null;
  warranties: WarrantyRecord[];
  tasks: TaskRecord[];
  visits: VisitRecord[];
  tickets: PortalTicket[];
  photos: { ticketId: string; url: string; caption: string | null; fromClient: boolean }[];
  proposals: { path: string; status: string; quoteNo: string | null; acceptedOption: string | null; createdAt: string }[];
}

/** The token from /c/<token> (or ?portal=<token>), else null. */
export function portalToken(pathname: string, search = ''): string | null {
  const m = /^\/c\/([A-Za-z0-9_-]{32,64})\/?$/.exec(pathname);
  if (m) return m[1]!;
  const q = new URLSearchParams(search).get('portal');
  return q && /^[A-Za-z0-9_-]{32,64}$/.test(q) ? q : null;
}

/** 32 random bytes, base64url: 43 characters nobody can guess. */
export function newPortalToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export const portalUrl = (origin: string, token: string) => `${origin.replace(/\/$/, '')}/c/${token}`;

/** Warranties, maintenance and alerts as the client sees them, worked out with the After-sales rules. */
export function portalViews(d: PortalData): { warranties: WarrantyView[]; tasks: TaskView[]; nextTask: TaskView | null; openTickets: number; notices: string[] } {
  const warranties = mergeWarranties(d.warranties, d.summary.warranties).map((w) => warrantyView(w, d.commissionedOn, d.today));
  const tasks = d.commissionedOn || d.visits.length ? taskViews(d.tasks, d.visits, d.summary.hasBattery, d.commissionedOn, d.today).filter((t) => t.record.enabled) : [];
  const nextTask = tasks.filter((t) => t.nextDue).sort((a, b) => a.nextDue!.localeCompare(b.nextDue!))[0] ?? null;
  // Tickets are the installer's to chase; the client is told about maintenance and warranties only.
  const notices = alerts(warranties, tasks, [], d.today).map((a) =>
    a.kind === 'maintenance' ? a.text.replace(/ overdue since /, ' was due on ').replace(/ due in /, ' is due in ') : a.text,
  );
  return { warranties, tasks, nextTask, openTickets: d.tickets.filter(isOpen).length, notices };
}

/** "Your installer will visit on 5 Jan" and the like: one line per ticket status, for the client. */
export const CLIENT_STATUS: Record<TicketStatus, string> = {
  open: 'Received',
  scheduled: 'Visit scheduled',
  in_progress: 'Being fixed',
  waiting_parts: 'Waiting for parts',
  resolved: 'Fixed',
  closed: 'Closed',
};

/** The summary the installer's app keeps on the link; the same JSON means nothing to save. */
export function sameSummary(a: unknown, b: PortalSummary): boolean {
  return stable(a ?? {}) === stable(JSON.parse(JSON.stringify(b)));
}

/** JSON with sorted keys (Postgres jsonb reorders keys). */
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object')
    return `{${Object.keys(x)
      .filter((k) => (x as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((x as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(x);
}
