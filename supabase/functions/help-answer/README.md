# help-answer

Instant answer to a question sent from Ask ARMINO4 (migrations 63-64). Reads the app guide (`packages/datasheet-reader/src/help-guide.ts`) with the Claude API and saves the answer on the message. The message stays `new`, so the ARMINO4 team still checks every answer in the Team inbox and can correct it with a reply.

- Request: `POST /functions/v1/help-answer` with the user's JWT, body `{ "message_id": "<uuid>", "client_id": "<uuid>", "unsaved": false }` (`client_id` and `unsaved` optional).
- Open client (2026-12-04): with `client_id`, the function reads that client's last **saved** Good/Better/Best designs, strings and safety checks **with the caller's JWT** (row level security keeps it to their company) and adds a short summary to the question (`packages/datasheet-reader/src/design-context.ts`, at most 6,000 characters, repeated options written once). Owner, engineer and sales get pesos (savings, payback, materials total); crew get none; suppliers and portal clients get no summary. Nothing about the design is stored; only the answer is saved, and the model is told to write "this client", not the name.
- Screenshot (2026-12-27): a picture sent with the question is read from the private `feedback-files` bucket **with the caller's JWT** and shown to the model. A follow-up without its own picture uses the latest one in the same conversation. JPG, PNG, WebP or GIF up to 3.5 MB (the app shrinks it first). If it cannot be opened, the question is still answered and the user is asked to attach it again.
- Only the sender's own question, once, within an hour of sending; 10 a day per person, 300 a day in all (`help_ai_target`).
- Saved with the service role (`save_help_ai_answer`), never by the browser.
- Model `claude-opus-5-5`, effort low, cached guide, server-side refusal fallback. About ₱0.5–1 per question; a design summary adds up to about 1,500 input tokens, a screenshot up to about 5,000 (about ₱1.20).

Deploy: `supabase functions deploy help-answer` (Verify JWT ON). Uses the existing `ANTHROPIC_API_KEY` secret. No migration.
