-- 6B.1 fix: proteger campos administrativos de public.clinics e exigir request_id

-- 1) Trigger: apenas platform admin ativo pode alterar os campos administrativos.
--    Sem JWT (service_role/backend) é permitido; autenticado comum só é barrado
--    se tentar mexer nesses quatro campos (nome etc. seguem editáveis).
create or replace function public.guard_clinic_lifecycle_fields()
returns trigger
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if (new.lifecycle_status is distinct from old.lifecycle_status)
     or (new.status_changed_at is distinct from old.status_changed_at)
     or (new.status_changed_by is distinct from old.status_changed_by)
     or (new.status_reason is distinct from old.status_reason) then
    if auth.uid() is not null and not public.is_platform_admin() then
      raise exception 'Somente a administração da plataforma pode alterar a situação da clínica.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_clinic_lifecycle_fields on public.clinics;
create trigger guard_clinic_lifecycle_fields
  before update on public.clinics
  for each row execute function public.guard_clinic_lifecycle_fields();

revoke execute on function public.guard_clinic_lifecycle_fields() from public, anon, authenticated;

-- 2) request_id obrigatório na RPC (validação em código; a coluna do histórico
--    permanece anulável por causa dos eventos antigos). Assinatura e retorno inalterados.
create or replace function public.platform_set_clinic_status(_clinic_id uuid, _status text, _reason text default null::text, _request_id uuid default null::uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_current text; v_reason text := nullif(btrim(coalesce(_reason, '')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito à administração da plataforma.';
  end if;
  if _request_id is null then
    raise exception 'request_id é obrigatório.' using errcode = '22023';
  end if;
  if _status not in ('teste','ativa','suspensa','cancelada') then
    raise exception 'Situação inválida.';
  end if;
  if _status in ('suspensa','cancelada') and v_reason is null then
    raise exception 'Informe o motivo para suspender ou cancelar a clínica.';
  end if;

  if exists (
    select 1 from public.platform_clinic_events e where e.request_id = _request_id
  ) then
    return jsonb_build_object('status', (select lifecycle_status from public.clinics where id = _clinic_id),
                              'changed', false);
  end if;

  select c.lifecycle_status into v_current from public.clinics c where c.id = _clinic_id for update;
  if v_current is null then raise exception 'Clínica não encontrada.'; end if;

  if v_current = _status then
    return jsonb_build_object('status', v_current, 'changed', false);
  end if;

  update public.clinics
     set lifecycle_status = _status,
         status_changed_at = now(),
         status_changed_by = auth.uid(),
         status_reason = v_reason,
         updated_at = now()
   where id = _clinic_id;

  insert into public.platform_clinic_events (clinic_id, from_status, to_status, reason, actor, request_id)
  values (_clinic_id, v_current, _status, v_reason, auth.uid(), _request_id);

  return jsonb_build_object('status', _status, 'changed', true);
end
$function$;

revoke execute on function public.platform_set_clinic_status(uuid, text, text, uuid) from public, anon;
grant execute on function public.platform_set_clinic_status(uuid, text, text, uuid) to authenticated;