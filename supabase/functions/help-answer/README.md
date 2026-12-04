# help-answer

Instant answer to a question sent from the Help box (migration 63). Reads the app guide (`packages/datasheet-reader/src/help-guide.ts`) with the Claude API and saves the answer on the message. The message stays `new`, so the ARMINO4 team still checks every answer in the Team inbox and can correct it with a reply.

- Request: `POST /functions/v1/help-answer` with the user's JWT, body `{ "message_id": "<uuid>" }`.
- Only the sender's own question, once, within an hour of sending; 10 a day per person, 300 a day in all (`help_ai_target`).
- Saved with the service role (`save_help_ai_answer`), never by the browser.
- Model `claude-opus-5-5`, effort low, cached guide, server-side refusal fallback. About ₱0.5–1 per question.

Deploy: `supabase functions deploy help-answer` (Verify JWT ON). Uses the existing `ANTHROPIC_API_KEY` secret.
