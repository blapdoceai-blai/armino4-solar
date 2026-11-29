-- 29 Nov 2026: quotes are priced and rendered by the create-quote Edge Function from the saved design,
-- so the browser can no longer write totals, price snapshots or PDFs itself. It can still move a quote's
-- status along (draft → sent → approved …), which guard_quote_send checks against red safety checks.

alter table public.quotes add column quote_no text;
create unique index quotes_company_quote_no_uq on public.quotes (company_id, quote_no) where quote_no is not null;

drop policy if exists quotes_staff_insert on public.quotes;
revoke insert on public.quotes from authenticated;
revoke update on public.quotes from authenticated;
grant update (status) on public.quotes to authenticated;

-- Quote PDFs: only the server uploads them. Staff and portal clients keep read access (migration 2).
drop policy if exists "editors upload company objects" on storage.objects;
drop policy if exists "editors update company objects" on storage.objects;
create policy "editors upload company objects" on storage.objects for insert to authenticated
  with check (bucket_id in ('bill-images','datasheets')
              and (storage.foldername(name))[1] = public.current_company_id()::text
              and public.can_edit());
create policy "editors update company objects" on storage.objects for update to authenticated
  using (bucket_id in ('bill-images','datasheets')
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.can_edit());
