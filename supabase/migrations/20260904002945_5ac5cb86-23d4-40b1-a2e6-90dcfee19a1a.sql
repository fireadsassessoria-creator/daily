create or replace function public.forbid_link_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.clinic_id is distinct from old.clinic_id
     or new.professional_id is distinct from old.professional_id
     or (to_jsonb(new) ->> 'module_id') is distinct from (to_jsonb(old) ->> 'module_id')
     or (to_jsonb(new) ->> 'specialty_id') is distinct from (to_jsonb(old) ->> 'specialty_id') then
    raise exception 'Vínculo imutável: remova e crie novamente';
  end if;
  return new;
end;
$$;