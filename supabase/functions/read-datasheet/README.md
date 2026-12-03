# read-datasheet

Reads a supplier's panel, inverter or battery datasheet (PDF or photo in the private `supplier-files` bucket) with the Claude API and saves the values the safety checks use as **unverified** specs (migration 50). The ARMINO4 team or the supplier then checks them beside the PDF (Suppliers tab / supplier "My products") and marks them checked.

- Request: `POST /functions/v1/read-datasheet` with the user's JWT, body `{ "item_id": "<catalog item uuid>" }`
- Response: `{ specs, reading, problems, extraction }`. `422`/`502` with `manual_entry: true` when it can't be read (type the values in instead); `503` without the API key.
- Only the ARMINO4 team (platform admins) and the supplier that added the product may call it; 10 reads a day per product (`datasheet_read_target`).
- Every read is logged in `datasheet_reads` (model, tokens, what came back).
- Brand flags (Tier 1, known brand) come from the catalog, never from the datasheet.
- Model: `claude-opus-5-5`, structured output, server-side refusal fallback. Logic lives in `packages/datasheet-reader` (Vitest) and `packages/solar-engine/src/datasheet-spec.ts` (reading → spec, sanity checks).

Deploy:

```
supabase secrets set ANTHROPIC_API_KEY=<key>
supabase functions deploy read-datasheet
```
