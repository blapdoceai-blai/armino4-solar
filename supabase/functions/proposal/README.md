# proposal

The online proposal link (migration 26). The installer turns a quote into a link like
`https://armino4solar.com/p/<token>`; the client opens it on a phone, compares Good/Better/Best at
the quoted prices, accepts one, signs on screen and pays the deposit. No sign-in for the client.

- **Frozen content**: on `create` the server re-runs the engine for every saved option with the quote's own
  terms (`price_snapshot.terms`) and stores what the client sees in `proposals.content`, with a SHA-256 of it.
  If the quoted option no longer prices exactly as quoted, or the quote is a DRAFT, it refuses. A trigger stops
  the content, token or signature from ever changing. Monthly payment rows (`financing`) and net-metering rows
  come through when the engine's quote document has them.
- **Doc 08 money story** (content version 2, since 3 Dec 2026): on `create` each option also gets `story` (engine
  `proposalStory`: rent vs own, 10-year bill chart, savings before and after net metering, payback counting the waiting
  months, financing, cost per kWh, the 24-hour day per season, every assumption) and `checks`; the content gets
  `service` (`companies.service_terms`). Settings: `companies.proposal_defaults`, then `settings` in the create body.
  Panels' facing comes from `design_arrays → surfaces`. Version 1 links still show the old way.
- **Equipment badges** (doc 08 §7, since 4 Dec 2026): each option gets `cards` (engine `equipmentCards`): panels, inverter
  and battery with quantity, size, warranty and only the badges dated data backs: **Tier 1** (brand on the dated BNEF list
  in `proposal-badges.ts`, Q4 2026), **Verified compatible** (the design's BATTERY_COMPAT check passed, i.e. on the written
  compatibility list; an override does not count), **PH warranty confirmed** (`PH_WARRANTY` = yes). Catalog facts come from
  `quoteInput` (`options[].facts`). Older links have no cards.
- **Save / Book** (doc 08 §7): `save` and `book` store a `proposal_requests` row (migration 48), log `saved` / `book_visit`,
  and POST to the company's reminders webhook (`reminder_settings.webhook_url`, n8n → Messenger/Telegram) when set.
  At most 10 a day per link. Every opening after the first logs `opened` with the browser (up to 50).
- **Signature**: typed full name + finger-drawn PNG (`proposal-signatures/<company_id>/<proposal_id>.png`, private)
  + the exact consent wording (RA 8792) + time, IP and browser. Events go to `proposal_events`.
- **Quote status**: making a link marks a clean quote `sent`; signing the quoted option marks it `approved`.
  If the client picks another option, the installer makes that option's quote.
- **Deposit**: `deposit_pct` of the accepted option (company default `companies.deposit_pct`, 30%; editable per link),
  whole pesos. Paid online through the **installer's own PayMongo account** (`company_payment_keys`, readable only by
  the service role), or by the pay-direct details in `companies.payment_instructions` and marked received by staff.
  Payment is confirmed by reading the checkout session back from PayMongo (`GET /v2/checkout_sessions/{id}`) when
  the client returns or opens the link, or when staff press "Check payment". No webhook per installer needed.
- **Tokens**: 32 random bytes (43 characters, base64url). The link stops working for signing after the quote's
  valid-until date or when withdrawn.

Deploy: name `proposal`, **Verify JWT OFF** (clients have no login; staff actions check the JWT inside).
Optional secrets: `APP_URL` (default `https://armino4solar.com,https://www.armino4solar.com,https://armino4-solar.pages.dev`; the first is the fallback), `PAYMONGO_METHODS` (default `qrph,gcash,paymaya,card`).

Tests: `deno test --allow-env --config proposal/deno.json proposal/` from `supabase/functions`; database: `bash supabase/tests/run.sh` (proposals_test.sql).

Bundle for the dashboard editor:
`npx esbuild supabase/functions/proposal/index.ts --bundle --format=esm --target=es2022 --external:'npm:*' --alias:@supabase/supabase-js=npm:@supabase/supabase-js@2.119.0 --outfile=proposal.bundle.js`
