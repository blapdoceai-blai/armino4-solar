/**
 * Terms of Service and Privacy Policy for ARMINO4 Solar Edition (public pages /terms and /privacy).
 *
 * Written for the Philippine Data Privacy Act of 2012 (RA 10173), its IRR, and NPC Circulars
 * 16-03 (breach management), 2022-04 (DPO and system registration) and 2023-06 (security),
 * as checked on 2026-12-07. Have a lawyer read both before the full public launch.
 *
 * OPERATOR holds the details still to be filled in once the business is registered. Any value that
 * starts with "[" shows on the page as a highlighted placeholder, so nothing goes out half-done unseen.
 */

export const OPERATOR = {
  /** Registered business name (DTI) or company name (SEC) that runs the app. */
  legalName: '[Registered business name]',
  /** Business address as registered. */
  address: '[Registered business address]',
  /** Data Protection Officer: a name or title, and the email people write to. */
  dpoName: '[Data Protection Officer name or title]',
  dpoEmail: '[privacy@armino4solar.com]',
  /** General support email. */
  supportEmail: '[support@armino4solar.com]',
  /** City whose courts hear disputes. */
  venueCity: '[City]',
};

/** Bump the version and date whenever a page changes; sign-ups store the version they agreed to. */
export const TERMS_VERSION = '2026-12-07';
export const PRIVACY_VERSION = '2026-12-07';

export type Block = string | { list: string[] };
export interface Section {
  id: string;
  title: string;
  body: Block[];
}
export interface LegalDoc {
  kind: 'terms' | 'privacy';
  title: string;
  version: string;
  intro: string;
  sections: Section[];
}

const O = OPERATOR;
const APP = 'ARMINO4 Solar Edition';

export const PRIVACY: LegalDoc = {
  kind: 'privacy',
  title: 'Privacy Policy',
  version: PRIVACY_VERSION,
  intro: `This policy explains what personal information ${APP} collects, why, who sees it, how long we keep it and what you can do about it. It follows the Data Privacy Act of 2012 (Republic Act No. 10173), its Implementing Rules and Regulations, and the circulars of the National Privacy Commission (NPC).`,
  sections: [
    {
      id: 'who',
      title: '1. Who we are and who is responsible',
      body: [
        `${APP} ("the app", "we", "us") is run by ${O.legalName}, ${O.address}. It is part of the ARMINO4 AI-Automation family of products.`,
        'The app is used by two groups of people, and the law gives us a different role for each:',
        {
          list: [
            'Installers and suppliers who sign up (you, our user). For your account details, we decide why and how the information is used, so we are the personal information controller.',
            "Installers' own clients (homeowners and businesses getting a solar quote). The installer collects their details and decides what to do with them, so the installer is the personal information controller and we are the installer's personal information processor. We handle that information only to run the app for the installer, and we do not use it for our own purposes.",
          ],
        },
        `If you are an installer's client, please send privacy questions about your quote, bills or installation to that installer first. Their name and contact details are on your quote, proposal link and client page. We will help them answer you, and you can always write to our Data Protection Officer too (section 11).`,
      ],
    },
    {
      id: 'collect',
      title: '2. What we collect',
      body: [
        'From installers, team members and suppliers:',
        {
          list: [
            'Account details: email address, password (stored only as a secure hash), your name, your role in the company.',
            'Company details: company name, address, contact numbers, logo, service regions, quote settings and price lists.',
            'Billing records: plan, payments and quote credits. Card, GCash, Maya and bank details entered on PayMongo\'s checkout page are not stored by us; we keep only the payment reference, amount, method and status. If you pay us by GCash or bank transfer, we keep the receipt you send us and the sender name, amount, date and reference shown on it.',
            'Messages you send through Help and feedback, and the answers given.',
          ],
        },
        "From installers about their clients (entered by the installer or the installer's team):",
        {
          list: [
            'Name, contact number, email and the address of the house or building.',
            'Electricity bills: monthly kWh, amounts, rates, and photos of the bill, which can show the account number and service address.',
            'Site survey: roof measurements, panel board and meter details, and photos of the site.',
            'Designs, purchasing lists, quotes, permit and utility (net-metering) paperwork, installation records and photos, warranties, maintenance and service tickets.',
          ],
        },
        "From clients themselves, when they use the proposal link or client page the installer sends them:",
        {
          list: [
            'The name they sign with, their drawn signature, the date and time, and the IP address and browser type of the device used to sign. These prove the signature.',
            'Requests to save or book a visit, problem reports and photos they send to the installer.',
            'Deposit payments: paid through the installer\'s own PayMongo account. We receive the payment status from PayMongo, never the card or wallet details.',
          ],
        },
        'Technical information: sign-in times, IP address and browser type in server logs, kept for security. The app saves your light or dark colour choice and unsaved form drafts in your browser\'s own storage. We do not use advertising cookies or trackers, and we do not sell personal information.',
        'We do not ask for sensitive personal information (such as health, religion or government ID numbers). Please do not type it into the app or upload it.',
      ],
    },
    {
      id: 'why',
      title: '3. Why we use it, and on what legal basis',
      body: [
        {
          list: [
            'To give you the service you signed up for: sign-in, sizing, safety checks, quotes, proposals, drawings, permits, installation and after-sales records. Basis: our contract with you (RA 10173, Sec. 12(b)).',
            'To bill you and keep tax and accounting records. Basis: contract and legal obligation (Sec. 12(b) and (c)).',
            'To keep the app secure, prevent fraud and fix problems. Basis: our legitimate interests (Sec. 12(f)), which we balance against your rights.',
            'To send you service emails you can switch off in the app, such as daily reminders about maintenance, expiring quotes and permits. Basis: contract and legitimate interests.',
            'For client information: only to run the app for the installer, on the installer\'s instructions. The installer is responsible for having a lawful basis, usually the steps needed to prepare and carry out the solar contract the client asked for, and for telling clients how their information is used.',
          ],
        },
        'We will not use client information to market to clients, and we will not sell it or share it with other installers.',
      ],
    },
    {
      id: 'automated',
      title: '4. Automatic reading of bills, datasheets and questions',
      body: [
        'Some features send a file or text to an artificial intelligence (AI) service provider to read it: bill photos (to fill in kWh, amount and rate), supplier datasheets and price lists (to read equipment specifications and prices), and questions typed into Help. The provider returns the values it reads; it is contractually not allowed to use this data to train its models.',
        'What the AI reads is shown to the installer to check and change before it is used. System sizes, savings and checks are estimates calculated by the app from the inputs and assumptions shown on screen. No decision with legal or similar effect on a person is made by automated means alone: the installer, and a licensed Professional Electrical Engineer (PEE) for drawings and permits, makes the final decisions.',
      ],
    },
    {
      id: 'share',
      title: '5. Who we share it with',
      body: [
        'Inside an installer company, each person sees what their role allows (for example, crew members do not see prices). Separate companies cannot see each other\'s clients, designs or prices.',
        'We use trusted service providers that process data for us under written agreements that require confidentiality and security:',
        {
          list: [
            'Cloud database, file storage and server functions (hosting).',
            'Web hosting and content delivery for the app pages.',
            'PayMongo, for plan payments and for installers\' client deposits.',
            'An email delivery service, for sign-in and reminder emails.',
            'An AI service provider, for the automatic reading described in section 4.',
          ],
        },
        `You can ask our Data Protection Officer for the current list of service providers and where they process data.`,
        'Information a client receives is shared by the installer: a proposal or client page is visible to anyone who has its link, so the installer and client should share links only with the people concerned.',
        'We may also disclose information when the law requires it, for example a court order or a lawful request from a government agency, and only as far as required.',
      ],
    },
    {
      id: 'abroad',
      title: '6. Data stored outside the Philippines',
      body: [
        'Some of our service providers store or process data in other countries, such as Singapore and the United States. We remain responsible for that information under Section 21 of the Data Privacy Act, and we choose providers that protect it to a standard comparable to Philippine law, by contract and by their security certifications.',
      ],
    },
    {
      id: 'security',
      title: '7. How we protect it',
      body: [
        {
          list: [
            'All connections are encrypted (HTTPS), and data is encrypted at rest by our hosting provider.',
            'Database rules on every table limit each person to their own company\'s records, and each role to what it needs.',
            'Files such as bill photos and site photos are kept in private storage, opened through short-lived links.',
            'Passwords are hashed and never visible to us. Payment card details never reach our servers.',
            'Access by our own team is limited to what is needed to support and maintain the app.',
          ],
        },
        'If a personal data breach happens that is likely to cause serious harm, we will notify the National Privacy Commission and the affected people within 72 hours of knowing about it, as NPC Circular 16-03 requires. Where we act as processor for an installer, we will tell the installer without delay so they can meet their own duties.',
      ],
    },
    {
      id: 'retention',
      title: '8. How long we keep it',
      body: [
        {
          list: [
            'Account and company information: while the account is open. After an account is closed, we delete or anonymise it within 90 days, except what we must keep by law.',
            'Client information: for as long as the installer keeps it in the app. Installers decide how long to keep their clients\' records (for example, for the length of the warranties). When an installer asks us to delete a client, we delete the client together with the linked bills, photos and records.',
            'Billing records and official receipts: for as long as tax rules require (currently up to 10 years).',
            'Signed proposals: for as long as the installer keeps the client, as proof of the agreement.',
            'Server logs: up to 90 days. Backups roll over and are overwritten within 30 days.',
          ],
        },
      ],
    },
    {
      id: 'rights',
      title: '9. Your rights',
      body: [
        'Under the Data Privacy Act you have the right to:',
        {
          list: [
            'be informed that your personal information is being processed, and how;',
            'access your personal information;',
            'object to processing, including processing based on legitimate interests or for direct marketing;',
            'have wrong or incomplete information corrected;',
            'have your information erased or blocked when it is no longer needed, was unlawfully obtained, or you withdraw consent where consent was the basis;',
            'get a copy of your information in a commonly used electronic format (data portability);',
            'be paid damages for harm caused by inaccurate, incomplete, outdated, false or unlawfully obtained information, or its unauthorised use;',
            'file a complaint with the National Privacy Commission.',
          ],
        },
        `Installers can see and correct most information directly in the app. For anything else, including a copy of your data or deleting it, write to our Data Protection Officer at ${O.dpoEmail}. We will answer within 15 working days, and may need to confirm who you are first. Clients of an installer should contact the installer first; we will help the installer act on the request.`,
        'If you are not satisfied with our answer, you can complain to the National Privacy Commission, 5th Floor, Delegation Building, PICC Complex, Roxas Boulevard, Pasay City, Metro Manila 1307, through privacy.gov.ph or complaints@privacy.gov.ph.',
      ],
    },
    {
      id: 'children',
      title: '10. Children',
      body: ['The app is for businesses and adults. Accounts are not for anyone under 18, and we do not knowingly collect information from children.'],
    },
    {
      id: 'contact',
      title: '11. Data Protection Officer',
      body: [`${O.dpoName}`, `${O.legalName}, ${O.address}`, `Email: ${O.dpoEmail}`],
    },
    {
      id: 'changes',
      title: '12. Changes to this policy',
      body: [
        'We will update this page when our practices or the law change, and show the new date at the top. If a change is significant, we will tell signed-in users in the app or by email before it takes effect.',
      ],
    },
  ],
};

export const TERMS: LegalDoc = {
  kind: 'terms',
  title: 'Terms of Service',
  version: TERMS_VERSION,
  intro: `These terms are the agreement between you and ${O.legalName} ("we", "us") for the use of ${APP} ("the app"). By creating an account or using the app, you agree to them and to our Privacy Policy. If you sign up for a company, you confirm that you may agree for that company.`,
  sections: [
    {
      id: 'service',
      title: '1. What the app does',
      body: [
        'The app helps solar installers in the Philippines take in electricity bills, size systems, run design safety checks, build purchasing lists and quotes, prepare savings estimates, permit drawings and paperwork, and track installation and after-sales. Suppliers can list equipment and prices. Installers can send clients a proposal link and a client page.',
        'We keep improving the app, so features may change. We will tell you before we remove a major feature you pay for.',
      ],
    },
    {
      id: 'accounts',
      title: '2. Accounts and teams',
      body: [
        {
          list: [
            'You must be at least 18 and give true details. Keep your password secret; you are responsible for what happens under your account.',
            'The person who sets up a company is its owner and can invite team members and choose their roles. The owner is responsible for who they invite and for removing people who leave.',
            'Supplier accounts are separate from installer accounts.',
          ],
        },
      ],
    },
    {
      id: 'plans',
      title: '3. Plans, prices and payment',
      body: [
        {
          list: [
            'Free trial: every feature for 30 days, for 3 clients (one quote each) and 1 user, with 1 draft quote a day. No card is needed. A 4th client needs a plan or a prepaid quote. A company that has not bought a plan gets a new free trial 2 months after the last one ended.',
            'Pay per quote: ₱250 per quote, or 10 quotes for ₱1,990. Quote credits do not expire. Draft quotes are free (1 a day on the free trial), and a revised quote to the same client within 90 days does not use another credit.',
            'Monthly and yearly plans (such as Solo at ₱1,990 a month or ₱19,900 for 12 months, and Team at ₱4,990 a month) are paid in advance and do not renew automatically. When a paid period ends, you keep your data and can read it, and you pay again to keep making quotes.',
            'Prices shown on the pricing page and at checkout include any taxes that apply, unless stated otherwise. We may change prices for future purchases; a price change never affects a period or credits you already paid for.',
            'Payments are made by GCash or bank transfer to us, or through PayMongo where online payment is offered. A plan or quote credits start once we confirm the payment. Fees already paid are not refundable, except where the law requires a refund or we charged you by mistake. Write to us within 30 days about a wrong charge.',
          ],
        },
      ],
    },
    {
      id: 'deposits',
      title: '4. Client deposits',
      body: [
        "If you connect your own PayMongo account, your clients pay deposits directly to you. That money never passes through us, and we are not a party to the contract between you and your client. Refunds, receipts and disputes about client payments are between you and your client (and PayMongo's own terms).",
      ],
    },
    {
      id: 'engineering',
      title: '5. Engineering results are for review',
      body: [
        'The app calculates from the bills, measurements, prices and assumptions that you enter or accept, and shows those assumptions so you can change them. Results are estimates, not guarantees of energy production, savings, payback or backup time, which depend on weather, shading, use, tariffs and installation.',
        {
          list: [
            'You are responsible for checking every design, quote and output before you use it, and for following the Philippine Electrical Code, the National Building Code, local permit rules and the distribution utility\'s requirements.',
            'Drawings and permit outputs are prepared for review and must be signed and sealed by a licensed Professional Electrical Engineer (PEE) before permit submission.',
            'Equipment data and supplier prices come from datasheets, suppliers and price lists, which can be wrong or out of date. Confirm specifications, compatibility, stock and prices with the manufacturer or supplier before you buy.',
            'Net-metering, tariff and rate figures follow published rules and rates on the dates shown, which the regulator or utility can change.',
          ],
        },
      ],
    },
    {
      id: 'your-data',
      title: "6. Your data and your clients' data",
      body: [
        'You own the information you put into the app. You give us permission to store and process it only to run the app for you, as described in the Privacy Policy.',
        "For your clients' personal information, you are the personal information controller under the Data Privacy Act, and we process it on your behalf. You agree to: collect it lawfully and only as much as you need; tell your clients how you use it (you may point them to our Privacy Policy for how the app handles it); keep sign-in details and shared links safe; and pass on to us any request from a client that you need our help with. We agree to process it only on your instructions, keep it confidential and secure, help you answer clients' requests, tell you without delay about any breach affecting it, and delete or return it when you close your account.",
        'You can ask us at any time for a copy of your records, to delete a client, or to close your account. After closing, we delete your data as set out in the Privacy Policy.',
      ],
    },
    {
      id: 'use',
      title: '7. Acceptable use',
      body: [
        'Do not:',
        {
          list: [
            'upload anything you have no right to share, or information about people that you collected unlawfully;',
            'try to get into another company\'s data, test or break the app\'s security, or overload it;',
            'copy, resell or reverse-engineer the app, or scrape it with automated tools;',
            'use the app to mislead clients, for example with false prices, savings or equipment claims.',
          ],
        },
        'We may suspend an account that breaks these rules or puts other users at risk, and will tell you why unless the law prevents it.',
      ],
    },
    {
      id: 'ip',
      title: '8. Our app and brand',
      body: [
        `The app, its software, design and calculation engine, and the ${APP} and ARMINO4 names and logos belong to us. These terms give you a right to use the app, not ownership of it. Your company logo and documents stay yours.`,
      ],
    },
    {
      id: 'availability',
      title: '9. Availability and support',
      body: [
        `We work to keep the app available and your data backed up, but we cannot promise it will never be interrupted, for example during maintenance or a provider outage. For help, use the Help button in the app or write to ${O.supportEmail}.`,
      ],
    },
    {
      id: 'liability',
      title: '10. Limits on our responsibility',
      body: [
        'As far as the law allows: the app is provided as it is; we are not liable for lost profits, lost jobs, or indirect damages; and our total liability for any claim is limited to the fees you paid us in the 3 months before the claim. Nothing in these terms limits liability that cannot be limited under Philippine law, including for fraud, gross negligence or bad faith.',
        'You agree to cover us against claims from your clients or others that come from your designs, quotes, installations or your breach of these terms.',
      ],
    },
    {
      id: 'ending',
      title: '11. Ending the agreement',
      body: [
        'You can stop using the app and ask us to close your account at any time. We can end these terms with 30 days\' notice, or straight away if you seriously break them. Sections 5, 6, 8 and 10 continue after the agreement ends.',
      ],
    },
    {
      id: 'law',
      title: '12. Law and disputes',
      body: [
        `These terms are governed by the laws of the Philippines. We will first try to settle any dispute by talking. If that fails, the courts of ${O.venueCity} have jurisdiction, without taking away any right you have as a consumer to go to other courts or agencies.`,
      ],
    },
    {
      id: 'changes',
      title: '13. Changes to these terms',
      body: [
        'We may update these terms. We will show the new date at the top and tell signed-in users at least 15 days before a significant change takes effect. If you keep using the app after that, the new terms apply.',
      ],
    },
    {
      id: 'contact',
      title: '14. Contact',
      body: [`${O.legalName}, ${O.address}`, `Email: ${O.supportEmail}`],
    },
  ],
};

/** /terms and /privacy (also /terms-of-service, /privacy-policy) open the legal pages, signed in or not. */
export function legalPage(pathname: string): 'terms' | 'privacy' | null {
  const p = pathname.replace(/\/+$/, '').toLowerCase();
  if (p === '/terms' || p === '/terms-of-service') return 'terms';
  if (p === '/privacy' || p === '/privacy-policy') return 'privacy';
  return null;
}

/** Splits text so "[placeholder]" parts can be highlighted until the operator details are filled in. */
export function placeholderParts(text: string): { text: string; placeholder: boolean }[] {
  return text
    .split(/(\[[^\]]+\])/)
    .filter((s) => s !== '')
    .map((s) => ({ text: s, placeholder: /^\[[^\]]+\]$/.test(s) }));
}

/** Operator details still to fill in (empty once the business is registered). */
export function missingOperatorDetails(): string[] {
  return Object.values(OPERATOR).filter((v) => v.startsWith('['));
}
