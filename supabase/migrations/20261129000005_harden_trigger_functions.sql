-- 29 Nov 2026: Supabase security advisor fixes.
-- Trigger functions run from their triggers only; nobody needs to call them through the API.
-- (Postgres checks EXECUTE when a trigger is created, not when it fires.)
alter function public.touch_updated_at() set search_path = public;
revoke execute on function public.assert_same_company(), public.guard_check_override(), public.guard_quote_send(), public.touch_updated_at() from public, anon, authenticated;
