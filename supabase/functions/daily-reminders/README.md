# daily-reminders

One email each morning per installer company (migration 36) with what needs a follow-up today:

| Section | Rule |
|---|---|
| Maintenance due | After-sales plan per commissioned client: next due = last visit (or commissioning date) + interval. Due within `maintenance_days` (14) or overdue. Switched-off tasks are skipped. |
| Quotes about to expire | Each client's latest quote that went out (as in the sales dashboard), not signed online or approved, `valid_until` within `quote_days` (3) or in the last 7 days. Shows whether the proposal link was opened. |
| Permits running late | Permits tab steps marked Submitted that are past the legal working-day deadline (LGU electrical and building 3, CFEI 7, Meralco net metering 10; holidays not counted). |
| Service tickets | Open tickets that are urgent, or open 7 days or more. |

Nothing due = no email (unless "Also send on days with nothing due"). Test clients are left out. The list is
`reminder_digest()` in the database, so the Company tab preview, the email and the webhook always agree.

- **Schedule**: pg_cron job `armino4-daily-reminders` runs at :05 every hour and POSTs `{action:"cron"}` with the
  secret from `reminder_cron_config`. The function sends to companies whose hour (Manila, default 7 AM) has come and
  that have no finished email today (`reminder_log`, one per company per day; a failed send is retried up to 3 times).
- **Recipients**: confirmed sign-in emails of team members in the chosen roles (default: owners), plus up to 10 extra addresses.
- **Webhook (optional)**: the same list as JSON with a ready-made `text`, POSTed to an https link (e.g. an n8n
  workflow that forwards to Messenger, Viber or Telegram).
- **Test**: Company tab → Daily reminders → "Send me a test now" (owner, 5 an hour) sends today's list to the owner only.

## Deploy

1. SQL Editor: paste `migration36_daily_reminders.sql`. The check row should be all true (`cron_and_net_on` false means
   pg_cron or pg_net could not be turned on: enable both under Database → Extensions, then paste the file again).
2. Email provider (one of):
   - **Resend** (resend.com): add and verify your domain, create an API key → secret `RESEND_API_KEY`.
     Without a domain, Resend only delivers to your own Resend login email.
   - **Brevo** (brevo.com): verify a single sender email under Senders → secret `BREVO_API_KEY`. Works without a domain.
3. Secret `REMINDERS_FROM`, e.g. `ARMINO4 Solar <reminders@your-domain.ph>` (must be the verified domain or sender).
4. Edge Functions → Deploy a new function named `daily-reminders`, paste the bundle, **Verify JWT OFF**.

## Tests

```
deno test --allow-env --allow-read --config daily-reminders/deno.json daily-reminders/   # from supabase/functions
bash supabase/tests/run.sh                                                             # reminders_test.sql
npm test -w @armino4/web                                                               # reminders.test.ts (defaults match the app)
```

Bundle for the dashboard editor: `npx esbuild supabase/functions/daily-reminders/index.ts --bundle --format=esm --target=es2022 --external:'npm:*' --alias:@supabase/supabase-js=npm:@supabase/supabase-js@2.119.0 --outfile=daily-reminders.bundle.js`.
