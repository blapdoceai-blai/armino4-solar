# read-receipt

Reads one expense receipt (1–4 photos or a PDF already uploaded to the private `receipt-images` bucket under `<company_id>/<client_id>/`) with the Claude API for the Solar Construction Expenses Tracker (doc 09 Rev C, migration 74).

- Request: `POST /functions/v1/read-receipt` with the user's JWT, body `{ "client_id": "<uuid>", "image_paths": ["<company_id>/<client_id>/<file>.jpg"] }`
- Response: `{ extraction }` = supplier, TIN, document no., date, total, VAT and line items, each with a suggested discipline from the company's list. `422` with `manual_entry: true` when it can't be read.
- Saves nothing. The app assigns each item (remembered item text → keywords → this suggestion → Miscellaneous), the user checks, then the app saves the receipt and items.
- Runs with the caller's JWT, so RLS limits it to their company's projects, disciplines and files.
- Model: `claude-opus-5-5` with structured output and server-side refusal fallback. Logic lives in `packages/receipt-intake`.

Deploy:

```
supabase secrets set ANTHROPIC_API_KEY=<key>
supabase functions deploy read-receipt
```
