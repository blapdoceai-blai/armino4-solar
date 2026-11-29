# ARMINO4 Solar Edition — web app (Phase 1 preview)

Screens for doc 07 step 4: project & assumptions, sizing (Good / Better / Best), safety checks with engineer override, and the purchasing list (BOM).

```
npm install
npm run dev
```

All numbers come from `@armino4/solar-engine`.

The app has two modes.

**Local preview.** This is what you get with no settings. It shows the reference project and saves in this browser only.

**Supabase.** Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Both are public keys. In this mode:

- Users sign in. The first user starts a company and becomes its owner.
- You can open or create clients and edit their surfaces and assumptions, with a live preview.
- **Save** sends the inputs to the `save-design` function, which runs the engine again on the server and stores the designs and checks.
- Engineers and owners can override a red check on the saved design.
- Edits not yet saved survive a page reload on the same device.

Try it against a local Supabase (Docker):

```
supabase start                                   # applies migrations, serves functions
cp apps/web/.env.example apps/web/.env.local     # fill in the API URL and anon key it prints
npm run dev
```

Build for Cloudflare Pages with `npm run build -w @armino4/web` (output in `apps/web/dist`). Set the two `VITE_` variables in the Pages project.
