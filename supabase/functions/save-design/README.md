# save-design

Saves a client's Good / Better / Best designs. The browser sends the inputs:

- monthly kWh
- panel and battery
- assumptions
- BOM edits

This function then does the rest on the server:

1. Checks the caller's company and role (owner, engineer or sales).
2. Reads the site's surfaces, the catalog, the latest prices and the written compatibility confirmations, using the caller's JWT so RLS applies.
3. Runs the solar engine. This is the same code as the web app, bundled into `../_shared/solar-engine.js`.
4. Stores the designs, arrays, strings, safety checks and BOM in one transaction through `public.save_design_bundle`, using the service role.

The browser cannot insert or change designs or checks itself (migration `20261129000003`). That means a red check can only be cleared in two ways: fix the design, or have an engineer override it. An override carries over a re-save when the same check fails with the same value.

```
npm run bundle:edge -w @armino4/solar-engine     # after any engine change (a test fails if you forget)
deno test --allow-read supabase/functions/save-design/logic_test.ts
supabase functions deploy save-design
```

No secrets are needed beyond those Supabase provides: `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`.
