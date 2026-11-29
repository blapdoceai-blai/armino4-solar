# parse-bill

Reads a Meralco bill (1–4 photos or a PDF already uploaded to the private `bill-images` bucket) with the Claude API and saves **unconfirmed** rows in `public.bills`. The installer checks or edits them on the Bill intake screen, then confirms.

- Request: `POST /functions/v1/parse-bill` with the user's JWT, body `{ "client_id": "<uuid>", "image_paths": ["<company_id>/<file>.jpg"] }`
- Response: `{ extraction, warnings, bills }`. `422` with `manual_entry: true` when the bill can't be read, so the screen falls back to manual entry.
- Saves this month's kWh, ₱ and effective rate, plus the 12-month kWh history printed on the bill (months not already on file). Never overwrites a confirmed month.
- Runs with the caller's JWT, so RLS limits it to their company's clients and files.
- Model: `claude-opus-5-5` with structured output and server-side refusal fallback. Logic lives in `packages/bill-intake` (unit-tested with Vitest).

Deploy:

```
supabase secrets set ANTHROPIC_API_KEY=<key>
supabase functions deploy parse-bill
```
