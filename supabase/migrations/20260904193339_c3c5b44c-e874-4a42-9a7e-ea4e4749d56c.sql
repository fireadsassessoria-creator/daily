create or replace function public.attachment_object_readable(_name text)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $$
  select exists (select 1 from public.clinical_attachments a
                  where a.storage_path = _name
                    and a.status = 'pronto'
                    and public.can_see_clinical_patient(a.clinic_id, a.module_id, a.patient_id));
$$;

create or replace function public.attachment_object_writable(_name text)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $$
  select exists (select 1 from public.clinical_attachments a
                  where a.storage_path = _name
                    and a.status = 'pendente'
                    and a.created_by = auth.uid()
                    and public.has_module_perm(a.clinic_id, a.module_id, 'prontuario.evoluir')
                    and public.can_see_clinical_patient(a.clinic_id, a.module_id, a.patient_id));
$$;

revoke all on function public.attachment_object_readable(text) from public, anon;
revoke all on function public.attachment_object_writable(text) from public, anon;
grant execute on function public.attachment_object_readable(text) to authenticated;
grant execute on function public.attachment_object_writable(text) to authenticated;

create or replace function public.finalize_clinical_attachment(_attachment_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare _a public.clinical_attachments%rowtype; _size bigint; _mime text;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _a from public.clinical_attachments where id = _attachment_id;
  if _a.id is null or _a.created_by <> auth.uid() then raise exception 'Anexo não encontrado'; end if;
  if not public.can_see_clinical_patient(_a.clinic_id, _a.module_id, _a.patient_id) then
    raise exception 'Anexo não encontrado';
  end if;
  if not public.has_module_perm(_a.clinic_id, _a.module_id, 'prontuario.evoluir') then
    raise exception 'Sem permissão para anexar neste módulo';
  end if;
  if _a.status = 'pronto' then return; end if;

  select (o.metadata ->> 'size')::bigint, o.metadata ->> 'mimetype' into _size, _mime
    from storage.objects o where o.bucket_id = 'prontuario' and o.name = _a.storage_path;
  if _size is null then raise exception 'O envio do arquivo não foi concluído'; end if;
  if _size > 10485760 then raise exception 'O arquivo deve ter até 10 MB'; end if;
  if _mime is not null and _mime not in ('application/pdf','image/jpeg','image/png') then
    raise exception 'Somente PDF, JPG ou PNG são aceitos';
  end if;

  perform set_config('app.attachment_finalize', 'on', true);
  update public.clinical_attachments set status = 'pronto', size_bytes = _size::int where id = _a.id;
  perform set_config('app.attachment_finalize', 'off', true);
end $$;

revoke all on function public.finalize_clinical_attachment(uuid) from public, anon;
grant execute on function public.finalize_clinical_attachment(uuid) to authenticated;