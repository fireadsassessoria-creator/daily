create or replace function public.guard_clinic_member_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role = 'professional' then
    if new.professional_id is null then
      raise exception 'Vincule a conta a um profissional antes de ativar este papel';
    end if;
    if not exists (
      select 1 from public.professionals p
       where p.id = new.professional_id
         and p.clinic_id = new.clinic_id
         and p.active
    ) then
      raise exception 'O profissional vinculado precisa estar ativo nesta clínica';
    end if;
    if exists (
      select 1 from public.clinic_member_modules mm
       where mm.member_id = new.id
         and not exists (
           select 1 from public.professional_modules pm
            where pm.clinic_id = new.clinic_id
              and pm.professional_id = new.professional_id
              and pm.module_id = mm.module_id
         )
    ) then
      raise exception 'O profissional vinculado precisa atender em todos os módulos liberados para a conta';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_clinic_member_change() from public, anon, authenticated;