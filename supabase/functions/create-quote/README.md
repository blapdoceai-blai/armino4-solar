# create-quote

Makes the client's PDF quotation for one saved design (doc 07 screen 8).

- **Input** (POST, signed-in owner/engineer/sales): `design_id`, `markup_pct` (0.2 = 20%), `labor_php`, optional `labor_rates { per_kwp_php, fixed_php }` (then each option's labour = per kWp × its kWp + fixed, rounded up to ₱100, and `labor_php` is ignored), `permits_php`, `contingency_pct`, `validity_days`, optional `warranties { panels, inverter, battery, workmanship }`, `notes`, and `financing` (list of engine FinancingPlan: name, kind cash/loan/card, rate, rateBasis annual/addOnMonthly, termMonths, downPaymentPct, feePct, source, enabled; absent = the engine's dated bank offers). The PDF prints a "Ways to pay" section and each option's monthly payment per plan.
- **Prices come from the database**, not the browser: the saved purchasing list of the design (and of its Good/Better/Best siblings for the comparison table). The quote row keeps a `price_snapshot` with every unit price, supplier and price date.
- **Red safety checks**: a design with an un-overridden red check gets a PDF marked DRAFT, and the database refuses to mark that quote as sent (`guard_quote_send`). Engineer overrides are printed with name, date and reason.
- **Billing**: before the PDF, `claim_quote` checks the plan, free trial or prepaid quotes (migration 31) and answers 402 with the reason when none are left; after the quote is stored it is counted. DRAFT PDFs and a new version for the same client within 90 days are free.
- **Output**: `quotes` row (status `draft`), PDF at `quote-pdfs/<company_id>/<quote_id>.pdf`; returns `quote_id`, `quote_no`, `total_php`, `valid_until`, `draft`, `pdf_path`. The app opens the PDF with a signed link.
- **PDF**: A4, white background, `render.ts` (pdf-lib). Fonts: Liberation Sans subset embedded from `../_shared/quote-fonts.ts` (SIL OFL 1.1) so ₱ prints; regenerate with `scripts/gen-quote-fonts.sh`.

Tests: `deno test --allow-env --allow-write --config create-quote/deno.json create-quote/` from `supabase/functions` (set `QUOTE_PDF_OUT=/path/q.pdf` to keep the sample PDF).

Deploying from the dashboard editor: paste the single-file bundle made with
`npx esbuild supabase/functions/create-quote/index.ts --bundle --format=esm --target=es2022 --external:'npm:*' --alias:@supabase/supabase-js=npm:@supabase/supabase-js@2.119.0 --alias:pdf-lib=npm:pdf-lib@1.17.1 --alias:@pdf-lib/fontkit=npm:@pdf-lib/fontkit@1.1.1 --outfile=create-quote.bundle.js`.
