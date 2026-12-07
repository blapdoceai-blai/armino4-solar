# billing-checkout and paymongo-webhook

Subscription billing, first stage: the free trial, pay per quote and the Solo plan (migration 31).

- **Prices** live in `billing_products` (VAT inclusive) and the trial size in `billing_config`, so they can change without a code change:
  `update billing_products set price_php = 1490 where code = 'solo_month';`
  Team rows are there but `active = false` until team invites are built.
- **billing-checkout** (POST `{ product_code }`, company owner only): records a pending `billing_payments` row and opens a PayMongo Checkout Session (`POST https://api.paymongo.com/v2/checkout_sessions`, amounts in centavos). Returns `{ checkout_url }`. Nothing is granted here.
- **paymongo-webhook**: PayMongo calls it on `checkout_session.payment.paid`. It checks the `Paymongo-Signature` header (HMAC-SHA256 of `t.rawBody` with the webhook secret; `te` for test, `li` for live), then `apply_payment()` adds the months or quote credits once (retries and duplicate events change nothing; the amount must match the price at checkout).
- **create-quote** asks `claim_quote()` before making the PDF and counts the quote after it is stored. DRAFT PDFs and a new version for a client already quoted within `reissue_free_days` (90) are free; otherwise an active plan, then the trial, then a prepaid credit. No quotes left → HTTP 402 with the reason.

## Setting up PayMongo (once)

1. Sign up at paymongo.com as a business and finish the account activation (business documents). Test mode works before activation.
2. Developers → API keys: copy the **secret key** (`sk_test_…` first, `sk_live_…` at launch).
3. Supabase → Edge Functions → Secrets: `PAYMONGO_SECRET_KEY` = that key. Optional: `PAYMONGO_METHODS` (default `qrph,gcash,paymaya,card`; only methods enabled on the PayMongo account work), `APP_URL` (default `https://armino4solar.com,https://www.armino4solar.com,https://armino4-solar.pages.dev`; the first is the fallback; comma-separate a branch preview too).
4. Deploy `paymongo-webhook` with **Verify JWT turned off** (PayMongo cannot sign in; the signature is the check).
5. PayMongo → Developers → Webhooks → Add endpoint: `https://<project-ref>.supabase.co/functions/v1/paymongo-webhook`, event `checkout_session.payment.paid`. Copy the webhook's secret key into `PAYMONGO_WEBHOOK_SECRET` (test and live secrets comma-separated).
6. At launch: switch to the live keys and set `PAYMONGO_LIVE=true`, so test-mode payments never add a plan.

Your own company: `update company_billing set plan = 'enterprise', plan_until = null where company_id = '<id>';` (no end date, no charge).

## Deposits on the proposal link (migration 40)

Client deposits never reach ARMINO4's PayMongo account. When an installer's owner pastes their own secret key (Clients → proposal card → Deposit settings), the `proposal` function registers a webhook **in the installer's PayMongo account** pointing at `paymongo-webhook?company=<company_id>` (event `checkout_session.payment.paid`) and stores its signing secret in `company_payment_keys.webhook_secret`. This function checks those calls with that company's secret (not `PAYMONGO_WEBHOOK_SECRET`) and `apply_deposit_payment()` marks the proposal paid once: right company, same test/live mode as the key, amount at least the deposit (a short amount is logged as `payment_mismatch`). Disconnecting or replacing the key disables the old webhook. If registering fails, the owner sees why and a "Turn on automatic confirmation" button; payments still confirm when the client returns to the link or staff press "Check payment".

## Tests

```
deno test --config billing-checkout/deno.json billing-checkout/      # from supabase/functions
deno test --config paymongo-webhook/deno.json paymongo-webhook/
bash supabase/tests/run.sh                                           # billing_test.sql
```

Bundle for the dashboard editor: `npx esbuild supabase/functions/<name>/index.ts --bundle --format=esm --target=es2022 --external:'npm:*' --alias:@supabase/supabase-js=npm:@supabase/supabase-js@2.119.0 --outfile=<name>.bundle.js`.
