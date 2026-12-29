// Words on the public landing page. Plan prices live in billing_products and show only inside the app.
import { howToPayAnswer } from '../plan-payments';

export const STEPS = [
  { title: 'Scan the bill', text: 'Take a photo of the Meralco, utility or cooperative bill. The app reads the kWh, the rate and the monthly history.' },
  { title: 'Design and quote', text: 'Add the roof, get Good, Better and Best systems with the recommended equipment, and send the final quote.' },
  { title: 'Permits and net metering', text: 'Print the drawing set for your PEE and track the permit, CFEI and net-metering papers.' },
  { title: 'Buy and build', text: 'Buy from the purchasing list, scan every receipt against the budget and follow the installation checklists.' },
  { title: 'Commission and hand over', text: 'Test each string against the design, file the report, and hand the client their warranties and portal.' },
];

/** One real result from the app (the Good option in public/landing/sizing.jpg), shown as text on phones. */
export const SAMPLE_RESULT = [
  { label: 'Bill', value: '1,566 kWh a month' },
  { label: 'Panels', value: '19 × JA Solar 630 W (11.97 kWp)' },
  { label: 'Inverter', value: 'GoodWe ES Uniq 10 kW' },
  { label: 'Battery', value: 'Dyness PowerBrick Plus 16 kWh' },
  { label: 'Makes', value: '1,293 kWh a month, 83% of use' },
];

/** What the app does, in the owner's order (Dec 10 2026), one card per tool. Each must match something real in the app. */
export const FEATURES = [
  { icon: '🧾', title: 'Scan the electric bill', text: 'Snap the Meralco, utility or co-op bill. The app reads the kWh, rate and history, and you can correct any number.' },
  { icon: '🔆', title: 'Recommended panel, inverter and battery', text: 'Sized to the bill and the roof, strings worked out, and every safety check passed before you can quote.' },
  { icon: '📄', title: 'Final quotation', text: 'Good, Better and Best options with your logo, savings, payback and payment terms. Clients sign and pay the deposit on their phone.' },
  { icon: '📐', title: 'Complete permit drawings', text: 'Layout, string wiring, battery, single-line, earthing and load schedule sheets, ready for your PEE to sign and seal.' },
  { icon: '🏛️', title: 'Permits', text: 'A checklist per client for the LGU electrical and building permits and the CFEI, with every paper and file in one place.' },
  { icon: '🧮', title: 'Material expense monitoring', text: 'Scan each receipt on site. Every item is logged by supplier and taken off the project budget.' },
  { icon: '📊', title: 'Budget vs actual dashboard', text: 'See spend against budget for each job, spend by discipline and the cost to complete.' },
  { icon: '💼', title: 'Job costing', text: 'Record actual costs, extras and discounts per job and close it with the real profit next to the quoted one.' },
  { icon: '🛠️', title: 'Installation and guides', text: 'Schedule the crew, then follow step-by-step checklists for each stage, from delivery to tie-in, with site photos.' },
  { icon: '🔌', title: 'Net metering', text: 'The Meralco or local utility net-metering papers filled from the design, and each step tracked to approval.' },
  { icon: '🏪', title: 'Supplier prices and equipment', text: 'Dated PH supplier price lists and datasheets in one catalog, with alerts when a price goes up or down.' },
  { icon: '✅', title: 'Commissioning', text: 'String, insulation and earth tests checked against the design, with an A4 report for the engineer’s CoC.' },
  { icon: '🛡️', title: 'After-sales', text: 'Warranties counted from commissioning, maintenance visits, service tickets and a client portal for problem reports.' },
];

/** Smaller things that come with every plan, shown as one line of chips under the grid. */
export const ALSO = ['Safety checks on every design', 'Proposal link with e-signature', 'Brownout backup hours', 'Financing options', 'Sales dashboard', 'Team roles'];

// Plan prices are not shown on the public page (owner's decision, Dec 10 2026): installers see them
// inside the app under Plan & billing. Keep the ₱ amounts out of these cards.
export interface Plan {
  name: string;
  alt: string;
  points: string[];
  cta: string;
  featured?: boolean;
}

export const PLANS: Plan[] = [
  {
    name: 'Free trial',
    alt: '30 days to try everything',
    points: ['Every feature for 30 days', '3 client quotes, 1 user', 'No card needed'],
    cta: 'Start free',
  },
  {
    name: 'Pay per quote',
    alt: 'For a few jobs a month',
    points: ['Buy quotes one at a time or in a pack', 'Credits do not expire', 'Re-issue to the same client free for 90 days'],
    cta: 'Start free, buy later',
  },
  {
    name: 'Solo',
    alt: 'Monthly or yearly, 1 user',
    points: ['30 quotes a month', '1 user', 'Proposal links, drawings, permits, after-sales'],
    cta: 'Start free, then Solo',
    featured: true,
  },
  {
    name: 'Team',
    alt: 'Monthly, up to 3 users',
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
    a: 'Every feature for 30 days, with 3 client quotes and 1 user. No card needed. After 30 days, unused free quotes stop, but your clients and designs stay: buy quotes or choose a plan under Plan & billing to carry on. The free trial starts again 2 months after it ends. To add colleagues, choose Team.',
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
