create or replace function public.audit_row()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  _entity text := tg_argv[0];
  _col text := tg_argv[1];
  _r jsonb; _o jsonb; _k text; _action text;
  _changes jsonb := '{}'::jsonb;
  _ops text[] := array['status','starts_at','ends_at','professional_id','active','amount_cents','payer',
    'plan_id','due_date','payer_type','preferred_plan_id','allow_overlap','arrived_at','paid_on','method',
    'plan_billing_status','plan_expected_cents','valid_until','color','refunded_on'];
  _uid uuid := auth.uid(); _clinic uuid; _module uuid; _eid uuid;
begin
  _r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  _clinic := (_r->>'clinic_id')::uuid;
  _eid := (_r->>_col)::uuid;
  _module := nullif(_r->>'module_id','')::uuid;
  if _module is null and _r ? 'charge_id' then
    select c.module_id into _module from public.charges c where c.id = (_r->>'charge_id')::uuid;
  end if;

  if tg_op = 'UPDATE' then
    _o := to_jsonb(old);
    for _k in select jsonb_object_keys(_r) loop
      continue when _k in ('updated_at','request_id');
      if (_r->_k) is distinct from (_o->_k) then
        if _k = any(_ops) then
          _changes := _changes || jsonb_build_object(_k, jsonb_build_object('de', _o->_k, 'para', _r->_k));
        else
          _changes := _changes || jsonb_build_object(_k, true);
        end if;
      end if;
    end loop;
    if _changes = '{}'::jsonb then return new; end if;
  else
    for _k in select jsonb_object_keys(_r) loop
      if _k = any(_ops) and _k not in ('status') and (_r->_k) <> 'null'::jsonb then
        _changes := _changes || jsonb_build_object(_k, _r->_k);
      end if;
    end loop;
  end if;

  -- resumo mínimo para consultar exclusões depois que a linha deixa de existir
  if tg_table_name = 'appointments' and tg_op = 'DELETE' then
    _changes := _changes || jsonb_build_object(
      'patient_id', _r->'patient_id',
      'patient_name', (select p.name from public.patients p where p.id = (_r->>'patient_id')::uuid),
      'professional_name', (select pr.name from public.professionals pr where pr.id = (_r->>'professional_id')::uuid),
      'status', _r->'status');
  end if;

  _action := case tg_op when 'INSERT' then 'criado' when 'DELETE' then 'excluido' else 'alterado' end;
  if tg_table_name = 'appointments' and tg_op = 'UPDATE' then
    _action := case
      when _r->>'status' = 'cancelado' and _o->>'status' <> 'cancelado' then 'cancelado'
      when _r->>'arrived_at' is not null and _o->>'arrived_at' is null then 'chegada'
      when _changes ?| array['starts_at','ends_at','professional_id'] then 'remarcado'
      when _changes ? 'notes' and (select count(*) from jsonb_object_keys(_changes)) = 1 then 'observacao'
      else 'alterado' end;
  elsif tg_table_name = 'charges' and tg_op = 'UPDATE' and _r->>'status' = 'cancelado'
        and _o->>'status' is distinct from 'cancelado' then
    _action := 'cancelado';
  elsif tg_table_name = 'charge_payments' then
    _action := case tg_op when 'INSERT' then 'recebimento' else 'recebimento_' || lower(tg_op) end;
  elsif tg_table_name = 'charge_refunds' then
    _action := case tg_op when 'INSERT' then 'estorno' else 'estorno_' || lower(tg_op) end;
  elsif tg_table_name = 'patient_plans' then
    _action := case tg_op when 'INSERT' then 'convenio_vinculado' when 'DELETE' then 'convenio_removido'
                          else 'convenio_alterado' end;
  end if;

  insert into public.audit_log (clinic_id, module_id, entity, entity_id, source_table, action, changes,
                                actor, actor_name, actor_email)
  values (_clinic, _module, _entity, _eid, tg_table_name, _action, nullif(_changes, '{}'::jsonb), _uid,
          case when _uid is not null then public.user_display_name(_uid) end,
          case when _uid is not null then (select u.email from auth.users u where u.id = _uid) end);
  return case when tg_op = 'DELETE' then old else new end;
end $function$;
revoke all on function public.audit_row() from public, anon, authenticated;

create or replace function public.list_deleted_appointments(_clinic_id uuid, _module_ids uuid[] default null, _limit integer default 30)
returns table(appointment_id uuid, module_id uuid, patient_name text, professional_name text,
              starts_at timestamptz, ends_at timestamptz, actor_name text, deleted_at timestamptz)
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  return query
    select l.entity_id, l.module_id,
           coalesce(l.changes->>'patient_name', p.name, 'Paciente'),
           coalesce(l.changes->>'professional_name', pr.name),
           (l.changes->>'starts_at')::timestamptz, (l.changes->>'ends_at')::timestamptz,
           coalesce(l.actor_name, l.actor_email, 'Sistema'), l.created_at
      from public.audit_log l
      left join public.patients p on p.id = (l.changes->>'patient_id')::uuid and p.clinic_id = l.clinic_id
      left join public.professionals pr on pr.id = (l.changes->>'professional_id')::uuid and pr.clinic_id = l.clinic_id
     where l.clinic_id = _clinic_id
       and l.entity = 'appointment' and l.action = 'excluido'
       and (_module_ids is null or l.module_id = any(_module_ids))
       and public.can_see_appointment(l.clinic_id, l.module_id, (l.changes->>'professional_id')::uuid)
     order by l.created_at desc
     limit least(greatest(coalesce(_limit, 30), 1), 100);
end $function$;
revoke all on function public.list_deleted_appointments(uuid, uuid[], integer) from public, anon;
grant execute on function public.list_deleted_appointments(uuid, uuid[], integer) to authenticated;