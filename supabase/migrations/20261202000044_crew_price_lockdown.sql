-- 2 Dec 2026: lock supplier costs and prices away from crew (Billy's call, 2 Dec 2026).
--
-- Crew install systems; they need the client, the design, strings, drawings, permits, installation
-- and after-sales records, not what the company pays or charges. Until now every staff role (crew
-- included) could read these through the API, even with the screens hidden:
--   * quotes            price snapshot (supplier cost per line, markup, labour, permits, contingency), totals
--   * boms, bom_lines   purchasing list with unit prices and suppliers
--   * supplier_prices   every supplier price (and the latest_prices view built on it)
--   * proposals, proposal_events, signatures   the client's price, deposit and signature
--   * quote-pdfs        the quote PDFs
-- From now on only the owner, engineers and sales read them (can_edit()).
--
-- Portal client accounts: the old quotes_portal_select let a client read their own quote row,
-- price snapshot (supplier costs and markup) included. Clients see their price on the proposal link
-- and portal page (both served by Edge Functions), so that direct read is removed.
--
-- Unchanged: suppliers keep reading their own price rows; owners/engineers/sales see what they saw.
-- RE-RUNNABLE: pasting this file twice finishes cleanly. Ends with a verification select.

-- ---------------------------------------------------------------- 1. quotes, boms, bom_lines
do $$
declare t text;
begin
  foreach t in array array['quotes', 'boms', 'bom_lines'] loop
    execute format('drop policy if exists %1$s_staff_select on public.%1$I', t);
    execute format('drop policy if exists %1$s_editor_select on public.%1$I', t);
    execute format($f$create policy %1$s_editor_select on public.%1$I for select to authenticated
                      using (company_id = public.current_company_id() and public.can_edit())$f$, t);
  end loop;
end $$;
drop policy if exists quotes_portal_select on public.quotes;

-- ---------------------------------------------------------------- 2. supplier prices
drop policy if exists supplier_prices_select on public.supplier_prices;
create policy supplier_prices_select on public.supplier_prices for select to authenticated
  using (
    (public.can_edit()
      and (company_id is null or company_id = public.current_company_id())
      and (for_company_id is null or for_company_id = public.current_company_id())
      and public.supplier_visible(supplier_id))
    or supplier_id = public.my_supplier_id());

-- ---------------------------------------------------------------- 3. proposals
drop policy if exists proposals_staff_select on public.proposals;
drop policy if exists proposals_editor_select on public.proposals;
create policy proposals_editor_select on public.proposals for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit());
drop policy if exists proposal_events_staff_select on public.proposal_events;
drop policy if exists proposal_events_editor_select on public.proposal_events;
create policy proposal_events_editor_select on public.proposal_events for select to authenticated
  using (company_id = public.current_company_id() and public.can_edit());

-- ---------------------------------------------------------------- 4. files: quote PDFs and signatures
-- Bill photos and datasheets stay readable by all staff; quote PDFs only by owner/engineer/sales.
drop policy if exists "staff read company objects" on storage.objects;
drop policy if exists "staff read bills and datasheets" on storage.objects;
drop policy if exists "editors read quote pdfs" on storage.objects;
create policy "staff read bills and datasheets" on storage.objects for select to authenticated
  using (bucket_id in ('bill-images', 'datasheets')
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.is_staff());
create policy "editors read quote pdfs" on storage.objects for select to authenticated
  using (bucket_id = 'quote-pdfs'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.can_edit());
drop policy if exists "staff read proposal signatures" on storage.objects;
drop policy if exists "editors read proposal signatures" on storage.objects;
create policy "editors read proposal signatures" on storage.objects for select to authenticated
  using (bucket_id = 'proposal-signatures'
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.can_edit());

-- ---------------------------------------------------------------- 5. verification
select
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('quotes', 'boms', 'bom_lines')
              and policyname like '%staff_select') as quotes_boms_locked,
  not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'quotes_portal_select') as portal_quote_read_removed,
  (select qual like '%can_edit%' from pg_policies where schemaname = 'public' and policyname = 'supplier_prices_select') as supplier_prices_locked,
  exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'proposals_editor_select') as proposals_locked,
  exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'editors read quote pdfs') as quote_pdfs_locked,
  not exists (select 1 from pg_policies where schemaname = 'storage' and policyname in ('staff read company objects', 'staff read proposal signatures')) as old_file_rules_gone;
