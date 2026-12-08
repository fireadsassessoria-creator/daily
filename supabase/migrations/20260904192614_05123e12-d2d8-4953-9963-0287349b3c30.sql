create policy "prontuario_anexo_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'prontuario' and public.attachment_object_writable(name));

create policy "prontuario_anexo_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'prontuario' and public.attachment_object_readable(name));