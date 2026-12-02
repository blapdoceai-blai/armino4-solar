# portal

The client portal link (migration 30). Staff make it on the After-sales tab (Client portal card); the client
opens `https://armino4-solar.pages.dev/c/<token>` on a phone with no sign-in and sees their system, warranties,
maintenance due dates, the monitoring app link, their proposals, and can report a problem with photos.

- **Link**: one per client in `client_portals` (token: 32 random bytes, base64url). Staff can pause it, switch off
  problem reports, or make a new link (the old one stops at once). Made and changed through RLS (owner, engineer, sales).
- **Summary**: the installer's app stores the system line, battery, backup hours, expected saving and the suggested
  warranties in `client_portals.summary`, refreshed whenever staff open the After-sales tab. Saved warranty rows win.
- **What the client sees**: no ticket cost, crew name, warranty or visit notes.
- **Reports**: `service_tickets.source = 'portal'`, at most 5 a day and 10 open per client. Photos (JPEG/PNG/WebP,
  5 MB, shrunk to 1600 px in the browser) go to `install-photos/<company>/<client>/service/<ticket>/`, 6 per ticket,
  `service_photos.from_client = true`.

Deploy: name `portal`, **Verify JWT OFF**. No secrets needed.

Tests: `deno test --allow-env --allow-read --config portal/deno.json portal/` from `supabase/functions`; database: `bash supabase/tests/run.sh` (portal_test.sql).
