create or replace function public.list_patient_plan_options(_module_id uuid)
returns table(id uuid, name text, operator text)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.name, p.operator
    from public.budget_plans p
   where p.module_id = _module_id and p.active
     and (public.has_module_perm(p.clinic_id, p.module_id, 'pacientes.criar')
          or public.has_module_perm(p.clinic_id, p.module_id, 'pacientes.editar')
          or public.has_module_perm(p.clinic_id, p.module_id, 'orcamentos.ver'))
   order by p.name;
$$;
revoke all on function public.list_patient_plan_options(uuid) from public, anon;
grant execute on function public.list_patient_plan_options(uuid) to authenticated;