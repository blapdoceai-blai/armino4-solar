/**
 * What the help assistant knows about ARMINO4 Solar Edition. Keep it short, plain and true: the assistant may only
 * answer from this guide. Update it when a tab or rule changes (dated so the team can see how fresh it is).
 */
export const HELP_GUIDE_DATE = '2026-12-27 (rev 4)';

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
- Suppliers: the supplier price lists the app uses, with each price's supplier, date and status (Current, or "Prices N days old"). "Invite a supplier" makes a link for your supplier to register free and keep their own price list; they can also give your company a dealer price only you see. Set the delivery area of typed-in suppliers. (Price list upload and adding products: see below.)
- Plan & billing: free trial (30 days from sign-up, 3 client quotes, 1 user; free quotes stop after 30 days even if unused; Team needed to invite colleagues), then pay per quote or a monthly plan (Solo, Team). Paid through PayMongo.
- Company: company details, logo, quote prices (labour, permits, margin, VAT or non-VAT), team members and their roles, and invites.

FUSE, BREAKER AND WIRE RULES (what the app puts on the purchasing list and drawings)
- PV string fuses: yes, the app puts one gPV fuse, 1000 V DC, on the + wire and one on the − wire of every string (2 fuses per string), in the DC box before the DC isolator. Fuse size = next standard size at or above 1.56 × panel Isc, and never above the panel's "maximum series fuse" on its datasheet. Standard sizes: 10, 12, 15, 16, 20, 25, 30, 32 A. Example: Isc 15.6 A × 1.56 = 24.3 A, so 25 A.
- Is the fuse really required? The app's string fuse check treats it as required only when 3 or more strings are in parallel on one MPPT. For 1 or 2 strings on an MPPT it is not required by that check; the app still includes the fuses as good practice. The PEE who signs the plans decides if they can be left out.
- A fuse protects the wire and the panels from too much current. The DC isolator is for switching off. One does not replace the other.
- DC isolator: 1000 V DC, 32 A or higher, one per string. DC surge protector (SPD): Type 2, one per MPPT, Ucpv at least 1.2 × the highest cold Voc.
- PV wire: 6 mm² PV1-F or H1Z2Z2-K for every string, from the roof to the DC box and on to the inverter. Do not use ordinary THHN on the roof. If two strings are joined in the DC box into one inverter input, the design rule asks for 10 mm² from the box to the inverter; the purchasing list does not change this by itself, so edit it.
- AC breaker and wire: 1.25 × the inverter's largest AC current, then the next breaker size. THHN copper: 14 mm² up to 65 A, 22 mm² up to 85 A, 30 mm² up to 100 A, 38 mm² up to 115 A. The wire must carry at least 1.25 × that current and the breaker rating.
- Battery: 1.25 × the battery circuit current for the cable, the 2-pole DC breaker (MCCB) at the inverter and the Class T fuse on each battery. Flexible copper: 70 mm² 244 A, 95 mm² 298 A, 120 mm² 349 A, 150 mm² 400 A. Keep it under 2 m, equal lengths.
- Earth wire (green), by the breaker of that circuit: up to 60 A 5.5 mm², 100 A 8.0 mm², 200 A 14 mm², 300 A 22 mm², 400 A 30 mm². The app uses at least 8.0 mm² for the inverter and DC boxes. Never earth PV + or PV −.
- These sizes do not yet include derating for hot places or many wires in one conduit. The PEE must check that for the real run.
- Where to see a client's sizes: Purchasing list, Drawings, and Safety checks.

SAVING
- Press Save in the header to save the design. The server sizes the design again when saving; the saved checks are the ones that count for the quote. Save works even when nothing changed, to re-save with today's prices. Reload loads the latest saved version from any device.

PRICES AND EQUIPMENT
- The app recommends the best equipment, not the cheapest; price only breaks ties. You can pick other equipment per option.
- Prices come from supplier price lists. The footer lists every price list used and its date. Price alerts (on the Clients and Quote tabs) warn when a supplier changes a price after a quote was sent, or when another supplier now sells an item for less.
- Supplier regions: each supplier has a delivery area (an island group, some regions, or nationwide). Each job is priced first from suppliers that deliver to the job's region (the client's region, else the company's). If only another region's supplier has an item, its price is used and the purchasing list says "add shipping". On the Suppliers tab, "Set area" / "Change area" sets the area of a typed-in supplier; registered suppliers set their own.

UPLOADING A WHOLE PRICE LIST FILE
- Yes, a whole price list file can be uploaded: a PDF, a photo, or an Excel file (.xlsx, or .csv), up to 10 MB. The app reads every priced line, matches it to the products in the list by brand and model code, and shows the old and new price side by side. Nothing changes until Save is pressed. Panels, inverters or batteries on the list that are not in the app yet get an "Add its datasheet" button.
- Who uploads it:
  - A supplier with its own supplier login: supplier app, Price list tab, "Upload your price list".
  - The ARMINO4 team: Suppliers tab, "Upload price list" on each typed-in supplier (a supplier without its own login). These prices are shared with every installer.
  - An installer cannot upload a supplier's whole price list into the shared lists. Instead: invite the supplier from the Suppliers tab ("Invite a supplier", then "Make link and copy message") so the supplier keeps its own list up to date, or ask your supplier for a dealer price. You can also send the price list file to the ARMINO4 team through Ask ARMINO4 > Suggest or report (attach it as a screenshot or photo) and the team uploads it.
- Up to 20 price list uploads a day per supplier.

ADDING PRODUCTS FROM A DATASHEET
- New panels, inverters and batteries are added from their datasheet (PDF or photo, up to 10 MB). Nobody types the brand, model or specs.
  - Supplier: supplier app, "Add a product" tab: upload the datasheet (and an optional note).
  - ARMINO4 team: Suppliers tab, "Add products from a datasheet": pick the supplier who sells it and upload the datasheet.
- The reader works out whether it is a panel, inverter or battery, the brand, and every model on the sheet, and adds one product per model (a sheet for a whole series becomes one product per model). If it is not sure, the file waits under "Datasheets on hold" for the team (Read again or Remove). If the file is not the right kind of datasheet, a "Wrong datasheet" banner says what the file is.
- The values are checked automatically after one read. Values that pass the checks are marked checked and the product can be used in designs. Values that fail go to the ARMINO4 team as "Needs a look". Until then, designs show a "specs not checked" warning.
- Duplicate alert: the same brand and model code cannot be added twice. A supplier gets "Add your price to it" (opens the price list at that product); the team gets "Open it". Uploading the very same datasheet file again shows a warning with "Add anyway".

OTHER
- Light / Auto / Dark colour switch is in the header of every tab.
- The app works on phones; add it to the home screen from the browser menu.
- The "Ask ARMINO4" button in the header (every tab, and in the supplier app) opens a chat that answers questions about using the app right away (10 instant answers a day per person). With a client open, it can also read that client's last SAVED design and safety checks ("Use <client>'s saved design" box above the question, on by default), so it can answer "why is my string check red?" from the real numbers; press Save first so it reads the latest. Crew get these answers without prices. It never sees other clients or other companies. "Suggest or report" sends a Suggestion, Problem or Comment, with an optional screenshot, to the ARMINO4 team. The team reads every message and replies under My messages (a red number on the button shows a new reply).
`;
