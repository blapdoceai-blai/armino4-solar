# Database tests

`run.sh` starts a throwaway Postgres 16 and loads small stand-ins for Supabase's `auth` and `storage` schemas (`supabase_stubs.sql`). It applies `../migrations` once into a template database. Then it runs each `*_test.sql` file in its own fresh copy:

- `rls_test.sql`: row-level security as different users (owner, sales, engineer, crew, client portal, another company).
- `plan_seats_test.sql`: migration 33 applies twice; the plan sets the user limit (trial 3, Solo 1, Team 3 + extra, Enterprise none); Team is on sale; owners cannot change their plan or limit.
- `billing_test.sql`: free trial, re-issue, prepaid credits, Solo months, idempotent payments, and that browsers can only read their own billing.
- `permits_test.sql`: permit steps and files (migration 27) stay inside the company, files sit under `<company>/<client>/`, crew read only, portal clients see nothing.
- `installation_test.sql`: installation jobs, stages, readings and photos (migration 28) apply twice without errors, stay inside the company, crew record work and photos but cannot delete a job or another person's photo, portal clients see nothing.
- `aftersales_test.sql`: warranties, maintenance tasks and visits, service tickets and photos (migration 29) apply twice without errors, stay inside the company, ticket photos sit under `<company>/<client>/service/` on a ticket of the same client, crew record work but cannot delete a warranty, a ticket or another person's visit or photo, portal clients see nothing.
- `supplier_accounts_test.sql`: supplier links and registration (migration 34) apply twice; suppliers see none of the installers' data and no other supplier's prices; public prices reach linked installers, then everyone once the ARMINO4 team lists the supplier; dealer prices reach only their installer; out-of-stock prices are not offered; supplier products wait for review; installer and supplier accounts stay apart.
- `sales_dashboard_test.sql`: the sales dashboard (migration 35) applies twice; owners and sales see only their own company's numbers, engineers, crew, portal clients and signed-out visitors are refused; test clients stay out unless asked for; quotes sent, proposals opened, deals won, signed revenue, kWp, deposits, win rate, Good/Better/Best mix and pipeline stages add up; pressing Approved stamps the approval time.
- `net_metering_test.sql`: the net-metering pack (migration 37) applies twice; one form per client, only inside the company; crew read only; portal clients see nothing; the printed pack files as a permit document.
- `price_alerts_test.sql`: supplier price alerts (migration 38) apply twice; a price change after a sent quote is flagged (up, down, out of stock, new minimum order, removed) with its cost impact; changes before the quote, DRAFT PDFs, unsent, rejected and expired quotes, other suppliers and other companies' dealer prices are not; a signed proposal watches the signed option; "Mark as seen" hides alerts until the next change; crew and portal clients are refused.
- `cheaper_supplier_alerts_test.sql`: the cheaper supplier alert (migration 39) flags a quoted item another visible supplier now sells for less (posted after the quote) with the saving; mounting sets, hidden suppliers, out-of-stock, expired, unmet minimum orders, older prices and other companies' dealer prices are left out; the company's own dealer price counts.
- `job_costing_test.sql`: job costing (migration 42) applies twice; the quoted budget is frozen from the right quote (signed online > Approved > sent > latest, or one chosen by hand; a signed option with no quote keeps the signed price without quoted costs); costs and charges stay inside the company; crew, portal clients and other companies see nothing; the Sales tab margins add up and are owner/sales only.
- `crew_price_lockdown_test.sql`: migration 44 applies twice; crew and portal clients read no quotes, purchasing lists, supplier prices, proposals (portal clients keep their own), quote PDFs or signatures; crew keep the client, design, bill photos, datasheets and supplier names; owner, engineer and sales still read everything.
- `design_bundle_test.sql`: designs can only be written by the server through `save_design_bundle`. It also checks that overrides carry over on a re-save, quoted designs are archived, cross-company saves are refused, the catalog seed is present and `start_company` works.

```
bash supabase/tests/run.sh          # needs postgres 16 binaries; run as a non-root user
```

`fixtures/rev_b_bundle.json` is written by the engine test (`packages/solar-engine/test/project.test.ts`), so the SQL test and the engine always agree. If the engine output changes on purpose, run `npx vitest run -u` in `packages/solar-engine`.
