-- Nome de exibição: helper de leitura segura
create or replace function public.user_display_name(_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select nullif(btrim(coalesce(
           u.raw_user_meta_data->>'display_name',
           u.raw_user_meta_data->>'full_name',
           u.raw_user_meta_data->>'name',
           u.raw_user_meta_data->>'nome'
         )), '')
    from auth.users u
   where u.id = _user_id;
$$;
revoke all on function public.user_display_name(uuid) from public, anon;
grant execute on function public.user_display_name(uuid) to authenticated;

-- Equipe: incluir nome de exibição
drop function if exists public.list_clinic_members(uuid);
create or replace function public.list_clinic_members(_clinic_id uuid)
returns table(id uuid, user_id uuid, email text, display_name text, role text, professional_id uuid,
              active boolean, created_at timestamptz, is_self boolean,
              module_ids uuid[], permissions text[])
language sql stable security definer set search_path = public as $$
  select m.id, m.user_id, lower(u.email), public.user_display_name(m.user_id),
         m.role, m.professional_id, m.active, m.created_at,
         (m.user_id = auth.uid()),
         coalesce((select array_agg(mm.module_id) from public.clinic_member_modules mm where mm.member_id = m.id), '{}'::uuid[]),
         coalesce((select array_agg(p.permission::text) from public.clinic_member_permissions p where p.member_id = m.id), '{}'::text[])
    from public.clinic_members m
    join auth.users u on u.id = m.user_id
   where m.clinic_id = _clinic_id
     and public.has_clinic_perm(_clinic_id, 'equipe.gerenciar')
   order by (m.role = 'owner') desc, m.created_at;
$$;
revoke all on function public.list_clinic_members(uuid) from public, anon;
grant execute on function public.list_clinic_members(uuid) to authenticated;

-- Administração: nome do proprietário nas listagens
create or replace function public.platform_list_clinics(
  _search text default null,
  _status text default null,
  _page integer default 1,
  _page_size integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
DECLARE
  v_size integer := least(greatest(coalesce(_page_size, 20), 1), 50);
  v_page integer := greatest(coalesce(_page, 1), 1);
  v_total integer;
  v_rows jsonb;
  v_q text := nullif(btrim(coalesce(_search, '')), '');
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso restrito à administração da plataforma.';
  END IF;
  IF _status IS NOT NULL AND _status NOT IN ('teste','ativa','suspensa','cancelada') THEN
    RAISE EXCEPTION 'Situação inválida.';
  END IF;

  SELECT count(*) INTO v_total
    FROM public.clinics c
   WHERE (v_q IS NULL OR c.name ILIKE '%' || v_q || '%')
     AND (_status IS NULL OR c.lifecycle_status = _status);

  SELECT coalesce(jsonb_agg(r ORDER BY r->>'created_at' DESC), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT jsonb_build_object(
             'id', c.id,
             'name', c.name,
             'lifecycle_status', c.lifecycle_status,
             'created_at', c.created_at,
             'status_changed_at', c.status_changed_at,
             'owner_email', (
               SELECT u.email FROM public.clinic_members m
                 JOIN auth.users u ON u.id = m.user_id
                WHERE m.clinic_id = c.id AND m.role = 'owner' AND m.active
                ORDER BY m.created_at LIMIT 1),
             'owner_name', (
               SELECT public.user_display_name(m.user_id) FROM public.clinic_members m
                WHERE m.clinic_id = c.id AND m.role = 'owner' AND m.active
                ORDER BY m.created_at LIMIT 1),
             'plan_name', (SELECT p.name FROM public.clinic_subscriptions s
                             JOIN public.platform_plans p ON p.id = s.plan_id
                            WHERE s.clinic_id = c.id),
             'commercial_status', (SELECT s.commercial_status FROM public.clinic_subscriptions s
                                    WHERE s.clinic_id = c.id),
             'next_due_on', (SELECT s.next_due_on FROM public.clinic_subscriptions s WHERE s.clinic_id = c.id),
             'monthly_total_cents', (SELECT public.commercial_monthly_total_cents(s.plan_id, s.contracted_modules)
                                       FROM public.clinic_subscriptions s WHERE s.clinic_id = c.id),
             'modules_total', (SELECT count(*) FROM public.clinic_modules cm WHERE cm.clinic_id = c.id),
             'modules_active', (SELECT count(*) FROM public.clinic_modules cm WHERE cm.clinic_id = c.id AND cm.active),
             'members_active', (SELECT count(*) FROM public.clinic_members m WHERE m.clinic_id = c.id AND m.active)
           ) AS r
      FROM public.clinics c
     WHERE (v_q IS NULL OR c.name ILIKE '%' || v_q || '%')
       AND (_status IS NULL OR c.lifecycle_status = _status)
     ORDER BY c.created_at DESC
     LIMIT v_size OFFSET (v_page - 1) * v_size
  ) s;

  RETURN jsonb_build_object('total', v_total, 'page', v_page, 'page_size', v_size, 'rows', v_rows);
END $$;
revoke all on function public.platform_list_clinics(text, text, integer, integer) from public, anon;
grant execute on function public.platform_list_clinics(text, text, integer, integer) to authenticated;

CREATE OR REPLACE FUNCTION public.platform_get_clinic(_clinic_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_clinic jsonb; v_events jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso restrito à administração da plataforma.';
  END IF;

  SELECT jsonb_build_object(
           'id', c.id,
           'name', c.name,
           'lifecycle_status', c.lifecycle_status,
           'created_at', c.created_at,
           'status_changed_at', c.status_changed_at,
           'status_reason', c.status_reason,
           'timezone', c.timezone,
           'owner_email', (
             SELECT u.email FROM public.clinic_members m
               JOIN auth.users u ON u.id = m.user_id
              WHERE m.clinic_id = c.id AND m.role = 'owner' AND m.active
              ORDER BY m.created_at LIMIT 1),
           'owner_name', (
             SELECT public.user_display_name(m.user_id) FROM public.clinic_members m
              WHERE m.clinic_id = c.id AND m.role = 'owner' AND m.active
              ORDER BY m.created_at LIMIT 1),
           'modules_total', (SELECT count(*) FROM public.clinic_modules cm WHERE cm.clinic_id = c.id),
           'modules_active', (SELECT count(*) FROM public.clinic_modules cm WHERE cm.clinic_id = c.id AND cm.active),
           'members_active', (SELECT count(*) FROM public.clinic_members m WHERE m.clinic_id = c.id AND m.active)
         ) INTO v_clinic
    FROM public.clinics c WHERE c.id = _clinic_id;

  IF v_clinic IS NULL THEN RAISE EXCEPTION 'Clínica não encontrada.'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id, 'from_status', e.from_status, 'to_status', e.to_status,
           'reason', e.reason, 'created_at', e.created_at,
           'actor_email', (SELECT u.email FROM auth.users u WHERE u.id = e.actor)
         ) ORDER BY e.created_at DESC), '[]'::jsonb) INTO v_events
    FROM public.platform_clinic_events e WHERE e.clinic_id = _clinic_id;

  RETURN jsonb_build_object('clinic', v_clinic, 'events', v_events);
END $$;
revoke all on function public.platform_get_clinic(uuid) from public, anon;
grant execute on function public.platform_get_clinic(uuid) to authenticated;