-- Storage buckets (private). Object paths start with the company id: <company_id>/<...>.
-- Shared catalog datasheets live under datasheets/shared/...
insert into storage.buckets (id, name, public) values
  ('bill-images', 'bill-images', false),
  ('datasheets',  'datasheets',  false),
  ('quote-pdfs',  'quote-pdfs',  false)
on conflict (id) do nothing;

create policy "staff read company objects" on storage.objects for select to authenticated
  using (bucket_id in ('bill-images','datasheets','quote-pdfs')
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.is_staff());

create policy "staff read shared datasheets" on storage.objects for select to authenticated
  using (bucket_id = 'datasheets' and (storage.foldername(name))[1] = 'shared' and public.is_staff());

create policy "editors upload company objects" on storage.objects for insert to authenticated
  with check (bucket_id in ('bill-images','datasheets','quote-pdfs')
              and (storage.foldername(name))[1] = public.current_company_id()::text
              and public.can_edit());

create policy "editors update company objects" on storage.objects for update to authenticated
  using (bucket_id in ('bill-images','datasheets','quote-pdfs')
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.can_edit());

create policy "owners delete company objects" on storage.objects for delete to authenticated
  using (bucket_id in ('bill-images','datasheets','quote-pdfs')
         and (storage.foldername(name))[1] = public.current_company_id()::text
         and public.current_role_is('owner','engineer'));

-- Client portal: a client may download the PDF of a quote that was sent to them.
create policy "clients read own quote pdfs" on storage.objects for select to authenticated
  using (bucket_id = 'quote-pdfs' and exists (
    select 1 from public.quotes q
      join public.designs d on d.id = q.design_id
      join public.clients c on c.id = d.client_id
    where q.pdf_path = storage.objects.name and q.status <> 'draft' and c.portal_user_id = auth.uid()));
