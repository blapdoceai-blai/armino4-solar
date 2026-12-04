/**
 * What the help assistant knows about ARMINO4 Solar Edition. Keep it short, plain and true: the assistant may only
 * answer from this guide. Update it when a tab or rule changes (dated so the team can see how fresh it is).
 */
export const HELP_GUIDE_DATE = '2026-12-04';

export const HELP_GUIDE = `ARMINO4 Solar Edition: app guide (${HELP_GUIDE_DATE})

ARMINO4 Solar Edition is one app for Philippine solar installers and their clients: bill intake, system sizing, safety checks, purchasing list and quotation, permit drawings, savings, permits, installation and after-sales. Prices are in pesos, single-phase 230 V unless stated, Meralco rates, Philippine Electrical Code.

WHO SEES WHAT (roles in an installer company)
- Owner: everything, including Company settings, Plan & billing and team invites.
- Engineer: designs, safety check overrides (with a reason), drawings, everything with prices.
- Sales: clients, designs, quotes, proposals, Sales dashboard, prices.
- Crew: the client, design, drawings, site survey, installation and after-sales work, but never supplier costs, quotes or prices (on purpose).
- Suppliers have their own supplier login (price list, products, warranty claims). Clients get a proposal link and a client portal link; they never sign in to the installer workspace.

TABS IN THE INSTALLER WORKSPACE
- Get started: setup guide for a new company (company details, logo, quote prices, suppliers, team, first client). Owners can reopen it from the Company tab.
- Clients: list of clients; add a client or open one. A client must be open before the design tabs appear.
- Sales: dashboard for owners and sales (revenue, kWp, win rate, pipeline, Good/Better/Best mix). Test clients are hidden.
- Site survey: on the phone at the site: measured roofs (shows how many panels fit), panel board, meter, earthing, inverter spot, cable runs and photos. "Use in design" copies the surfaces into the design. Works for crew too.
- Project & assumptions: the client's Meralco bills (photo scan with the phone camera, or type them in), or an appliance list for a new house; roof, wall or carport surfaces; and the assumptions (electricity rate, sun hours, derating, night share), which the user can change.
- Sizing: three options (Good, Better, Best) from the bill. Good = cheapest compatible equipment, Better = second pick, Best = top pick. Each shows panels, inverter, battery, kWp, savings and payback. "Use recommended equipment" resets your own picks; "Redesign with latest equipment" reruns with today's catalog and prices and saves.
- Safety checks: every design is checked: string Voc in cold weather under the inverter maximum, Vmp inside the MPPT range, current per MPPT, PV-to-inverter ratio, single vs three phase, battery voltage class (48 V low voltage vs high voltage), battery on the inverter's compatibility list, essential-loads backup. Red = not safe or not compatible as designed. Each check has "What does this mean?". Only an engineer or the owner can override a check, with a written reason, after the design is saved.
- Purchasing list: the bill of materials. "Print materials list (no prices)" for the crew or the client, and a priced internal purchasing copy with supplier totals.
- Quote: quote PDF and the client's proposal link (/p/...). The proposal page shows the money story (savings, payback, ways to pay / financing, brownout backup hours) and lets the client sign and pay a deposit (when the company connected its own PayMongo account). "Revise quote" makes a new revision when the client says the price is too high (e.g. turn net metering off, give a discount); the old link points to the new revision.
- Drawings: permit drawing sheets E-1 to E-7 (A4 landscape). They are prepared for review and must be signed and sealed by a licensed PEE (Professional Electrical Engineer) before permit submission.
- Permits: permit and Meralco tracker per client, plus the Meralco net-metering paperwork pack.
- Installation: schedule, stage checklists, photos, string commissioning tests compared with the design, and the commissioning report.
- Job costing: actual costs vs the quoted budget (owner, engineer, sales only).
- After-sales: warranties counted from the commissioning date, maintenance plan, service tickets; also the client portal link (/c/...) where the client sees their system, warranties and maintenance and reports problems with photos.
- Suppliers: supplier price lists the app uses, with each price's supplier and date. Invite your own suppliers, add dealer prices, set supplier delivery regions. Prices for a job come first from suppliers that deliver to the job's region.
- Plan & billing: free trial (3 quotes), then pay per quote or a monthly plan (Solo, Team). Paid through PayMongo.
- Company: company details, logo, quote prices (labour, permits, margin, VAT or non-VAT), team members and their roles, and invites.

SAVING
- Press Save in the header to save the design. The server sizes the design again when saving; the saved checks are the ones that count for the quote. Save works even when nothing changed, to re-save with today's prices. Reload loads the latest saved version from any device.

PRICES AND EQUIPMENT
- The app recommends the best equipment, not the cheapest; price only breaks ties. You can pick other equipment per option.
- Prices come from supplier price lists. The footer lists every price list used and its date. Price alerts warn when a supplier changes a price after a quote was sent, or when another supplier now sells an item for less.
- Suppliers add products by uploading the datasheet; the app reads the specs from it.

OTHER
- Light / Auto / Dark colour switch is in the header of every tab.
- The app works on phones; add it to the home screen from the browser menu.
- The Help button (this box) sends questions, suggestions, problems and comments to the ARMINO4 team. Replies show under My messages.
`;
