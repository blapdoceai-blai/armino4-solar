// Words on the public landing page. Prices match billing_products (migration 31, approved 2026-12-02);
// change both together.
import { howToPayAnswer } from '../plan-payments';
import { SOLO_QUOTES_PER_MONTH } from '../plan-limits';

export const STEPS = [
  { title: 'Upload the electric bill', text: 'Take a photo of the bill from Meralco, any other utility or your electric cooperative. The app reads the kWh, the rate and the 12-month history, and you can correct any number.' },
  { title: 'Add the roof', text: 'Enter each roof, wall or carport surface with its size, tilt and direction. The app fits panels and strings them.' },
  { title: 'Get four options', text: 'Good, Better and Best systems with savings, payback and brownout backup hours, plus a Near-zero bill option that leaves only the utility’s fixed charges when the roof fits it. Each passes the safety checks.' },
  { title: 'Send the quote', text: 'A quote PDF with your logo, or a link the client opens on their phone, signs and pays the deposit on.' },
  { title: 'Install and hand over', text: 'Permits, net metering with Meralco or your local utility, the install checklist, commissioning tests, warranties and a portal for your client.' },
];

export const FEATURES = [
  { icon: '🧾', title: 'Bill reading', text: 'Photo of the Meralco, utility or cooperative bill to monthly kWh and rate, with every assumption shown and editable.' },
  { icon: '📐', title: 'Sizing from the bill', text: 'Panel count, inverter and battery sized to the bill and the roof, with MPPT strings worked out for you.' },
  { icon: '✅', title: 'Safety checks', text: 'Cold Voc, MPPT window, current per MPPT, DC/AC ratio, phase, battery voltage and compatibility.' },
  { icon: '🔋', title: 'Equipment picks', text: 'Recommends the best panel, inverter and battery from your catalog, Tier 1 first. Override any pick.' },
  { icon: '📦', title: 'Purchasing list', text: 'Every item from panels to MC4s, priced from supplier lists or your own prices, plus a no-price list for the crew.' },
  { icon: '📄', title: 'Quote PDF', text: 'Your logo, up to four options, savings, payback, financing and ways to pay, on A4.' },
  { icon: '✍️', title: 'Proposal link', text: 'Your client compares options on their phone, signs on screen and pays the deposit by GCash, Maya or card.' },
  { icon: '📑', title: 'Permit drawings', text: 'Single-line, string wiring, battery, earthing and layout sheets, ready for your PEE to review and seal.' },
  { icon: '🏛️', title: 'Permits and net metering', text: 'Track the electrical permit, CFEI and the net-metering application with Meralco or the local utility for each client.' },
  { icon: '🛠️', title: 'Installation', text: 'Schedule, stage checklists, site photos and string tests compared against the design, with an A4 report.' },
  { icon: '🛡️', title: 'After-sales', text: 'Warranties from the commissioning date, maintenance visits and service tickets in one record.' },
  { icon: '📱', title: 'Client portal', text: 'Each client gets a link to their system, warranties and maintenance, and can report a problem with photos.' },
];

export interface Plan {
  name: string;
  price: string;
  per?: string;
  alt: string;
  points: string[];
  cta: string;
  featured?: boolean;
}

export const PLANS: Plan[] = [
  {
    name: 'Free trial',
    price: '₱0',
    alt: '30 days to try everything',
    points: ['Every feature for 30 days', '3 client quotes, 1 user', 'No card needed'],
    cta: 'Start free',
  },
  {
    name: 'Pay per quote',
    price: '₱250',
    per: ' / quote',
    alt: 'or 10 quotes for ₱1,990',
    points: ['For a few jobs a month', 'Credits do not expire', 'Re-issue to the same client free for 90 days'],
    cta: 'Start free, buy later',
  },
  {
    name: 'Solo',
    price: '₱1,990',
    per: ' / month',
    alt: 'or ₱19,900 for 12 months (2 months free)',
    points: [`${SOLO_QUOTES_PER_MONTH} quotes a month, extra quotes ₱150`, '1 user', 'Proposal links, drawings, permits, after-sales'],
    cta: 'Start free, then Solo',
    featured: true,
  },
  {
    name: 'Team',
    price: '₱4,990',
    per: ' / month',
    alt: 'up to 3 users',
    points: ['Unlimited quotes', 'Owner, engineer, sales and crew roles', 'One shared client list and price list'],
    cta: 'Start free, then Team',
  },
];

export const FAQ = [
  {
    q: 'Do the drawings replace my electrical engineer?',
    a: 'No. Drawings and permit outputs are prepared for review. A licensed PEE must check, sign and seal them before you submit for a permit.',
  },
  {
    q: 'Which equipment brands are in the catalog?',
    a: 'Panels from JA Solar, JinKo, Trina, Astronergy and others; hybrid inverters from Deye, SOFAR, GoodWe and Solis; batteries from Dyness, SOFAR and more. Prices come from dated Philippine supplier price lists, and you can set your own.',
  },
  {
    q: 'How do I pay?',
    a: howToPayAnswer(),
  },
  {
    q: 'What do I get on the free trial?',
    a: 'Every feature for 30 days, with 3 client quotes and 1 user. No card needed. After 30 days, unused free quotes stop, but your clients and designs stay: buy quotes (₱250 each) or choose a plan to carry on. The free trial starts again 2 months after it ends. To add colleagues, choose Team.',
  },
  {
    q: 'What counts as a quote?',
    a: 'One final quote for one client. Draft quotes are free, and sending a revised quote to the same client within 90 days does not use another quote.',
  },
  {
    q: 'Can my team use it?',
    a: 'Yes. Invite colleagues as engineer, sales or crew. Only engineers and the owner can override a safety check, and every override is recorded with a reason.',
  },
  {
    q: 'Is my client data private?',
    a: 'Each company only sees its own clients, designs and prices. Your clients only see the proposal or portal link you send them.',
  },
];
