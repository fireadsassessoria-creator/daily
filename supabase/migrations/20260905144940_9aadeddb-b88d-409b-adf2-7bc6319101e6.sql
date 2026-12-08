-- ============================================================
-- Etapa 6B.1 — administração de clínicas clientes (plataforma)
-- ============================================================

-- 1) Administradores da plataforma -------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('owner','admin')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.platform_admins FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_admins TO service_role;
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
-- Sem políticas: acesso somente por RPC SECURITY DEFINER.

DROP TRIGGER IF EXISTS platform_admins_updated_at ON public.platform_admins;
CREATE TRIGGER platform_admins_updated_at BEFORE UPDATE ON public.platform_admins
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_admins a
     WHERE a.user_id = auth.uid() AND a.active
  );
$$;

CREATE OR REPLACE FUNCTION public.platform_admin_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT a.role FROM public.platform_admins a
   WHERE a.user_id = auth.uid() AND a.active LIMIT 1;
$$;

-- 2) Situação operacional da clínica -----------------------------------------
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS lifecycle_status text NOT NULL DEFAULT 'teste',
  ADD COLUMN IF NOT EXISTS status_changed_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS status_changed_by uuid,
  ADD COLUMN IF NOT EXISTS status_reason text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clinics_lifecycle_status_check') THEN
    ALTER TABLE public.clinics
      ADD CONSTRAINT clinics_lifecycle_status_check
      CHECK (lifecycle_status IN ('teste','ativa','suspensa','cancelada'));
  END IF;
END $$;

-- 3) Histórico imutável de mudanças de situação ------------------------------
CREATE TABLE IF NOT EXISTS public.platform_clinic_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES public.clinics(id),
  from_status text,
  to_status text NOT NULL,
  reason text,
  actor uuid,
  request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_clinic_events_request_uidx
  ON public.platform_clinic_events (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS platform_clinic_events_clinic_idx
  ON public.platform_clinic_events (clinic_id, created_at DESC);

REVOKE ALL ON public.platform_clinic_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_clinic_events TO service_role;
ALTER TABLE public.platform_clinic_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.forbid_platform_event_change()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  RAISE EXCEPTION 'Histórico da plataforma é imutável.';
END $$;

DROP TRIGGER IF EXISTS platform_clinic_events_immutable ON public.platform_clinic_events;
CREATE TRIGGER platform_clinic_events_immutable
  BEFORE UPDATE OR DELETE ON public.platform_clinic_events
  FOR EACH ROW EXECUTE FUNCTION public.forbid_platform_event_change();

-- 4) Helpers centrais: clínica utilizável somente em teste/ativa -------------
CREATE OR REPLACE FUNCTION public.clinic_is_operational(_clinic_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinics c
     WHERE c.id = _clinic_id AND c.lifecycle_status IN ('teste','ativa')
  );
$$;

-- Vínculo (independe da situação): usado só para a clínica continuar visível.
CREATE OR REPLACE FUNCTION public.is_clinic_linked(_clinic_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinic_members m
     WHERE m.clinic_id = _clinic_id AND m.user_id = auth.uid() AND m.active
  );
$$;

CREATE OR REPLACE FUNCTION public.is_clinic_member(_clinic_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.clinic_is_operational(_clinic_id) AND EXISTS (
    SELECT 1 FROM public.clinic_members m
     WHERE m.clinic_id = _clinic_id AND m.user_id = auth.uid() AND m.active
  );
$$;

CREATE OR REPLACE FUNCTION public.is_clinic_owner(_clinic_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.clinic_is_operational(_clinic_id) AND EXISTS (
    SELECT 1 FROM public.clinic_members m
    WHERE m.clinic_id = _clinic_id
      AND m.user_id = auth.uid()
      AND m.role = 'owner'
      AND m.active
  );
$$;

CREATE OR REPLACE FUNCTION public.clinic_role_of(_clinic_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT m.role FROM public.clinic_members m
   WHERE m.clinic_id = _clinic_id AND m.user_id = auth.uid() AND m.active
     AND public.clinic_is_operational(_clinic_id)
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.clinic_member_id(_clinic_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT m.id FROM public.clinic_members m
   WHERE m.clinic_id = _clinic_id AND m.user_id = auth.uid() AND m.active
     AND public.clinic_is_operational(_clinic_id)
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_clinic_perm(_clinic_id uuid, _perm app_permission)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.clinic_is_operational(_clinic_id) AND EXISTS (
    SELECT 1 FROM public.clinic_members m
     WHERE m.clinic_id = _clinic_id AND m.user_id = auth.uid() AND m.active
       AND ( m.role = 'owner'
             OR EXISTS (SELECT 1 FROM public.clinic_member_permissions p
                         WHERE p.member_id = m.id AND p.permission = _perm) )
  );
$$;

CREATE OR REPLACE FUNCTION public.has_module_perm(_clinic_id uuid, _module_id uuid, _perm app_permission)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.clinic_is_operational(_clinic_id) AND EXISTS (
    SELECT 1 FROM public.clinic_members m
     WHERE m.clinic_id = _clinic_id AND m.user_id = auth.uid() AND m.active
       AND ( m.role = 'owner'
             OR ( EXISTS (SELECT 1 FROM public.clinic_member_modules mm
                           WHERE mm.member_id = m.id AND mm.module_id = _module_id)
                  AND EXISTS (SELECT 1 FROM public.clinic_member_permissions p
                               WHERE p.member_id = m.id AND p.permission = _perm) ) )
  );
$$;

CREATE OR REPLACE FUNCTION public.has_any_module_perm(_clinic_id uuid, _perm app_permission)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.clinic_is_operational(_clinic_id) AND EXISTS (
    SELECT 1 FROM public.clinic_members m
     WHERE m.clinic_id = _clinic_id AND m.user_id = auth.uid() AND m.active
       AND ( m.role = 'owner'
             OR ( EXISTS (SELECT 1 FROM public.clinic_member_modules mm WHERE mm.member_id = m.id)
                  AND EXISTS (SELECT 1 FROM public.clinic_member_permissions p
                               WHERE p.member_id = m.id AND p.permission = _perm) ) )
  );
$$;

-- A clínica continua visível ao membro mesmo suspensa/cancelada.
DROP POLICY IF EXISTS clinics_select_member ON public.clinics;
CREATE POLICY clinics_select_member ON public.clinics
  FOR SELECT USING (public.is_clinic_linked(id));

-- 5) RPCs da plataforma ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.platform_session()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'is_admin', public.is_platform_admin(),
    'role', public.platform_admin_role()
  );
$$;

CREATE OR REPLACE FUNCTION public.platform_list_clinics(
  _search text DEFAULT NULL,
  _status text DEFAULT NULL,
  _page integer DEFAULT 1,
  _page_size integer DEFAULT 20
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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

CREATE OR REPLACE FUNCTION public.platform_set_clinic_status(
  _clinic_id uuid,
  _status text,
  _reason text DEFAULT NULL,
  _request_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_current text; v_reason text := nullif(btrim(coalesce(_reason, '')), '');
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso restrito à administração da plataforma.';
  END IF;
  IF _status NOT IN ('teste','ativa','suspensa','cancelada') THEN
    RAISE EXCEPTION 'Situação inválida.';
  END IF;
  IF _status IN ('suspensa','cancelada') AND v_reason IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo para suspender ou cancelar a clínica.';
  END IF;

  IF _request_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.platform_clinic_events e WHERE e.request_id = _request_id
  ) THEN
    RETURN jsonb_build_object('status', (SELECT lifecycle_status FROM public.clinics WHERE id = _clinic_id),
                              'changed', false);
  END IF;

  SELECT c.lifecycle_status INTO v_current FROM public.clinics c WHERE c.id = _clinic_id FOR UPDATE;
  IF v_current IS NULL THEN RAISE EXCEPTION 'Clínica não encontrada.'; END IF;

  IF v_current = _status THEN
    RETURN jsonb_build_object('status', v_current, 'changed', false);
  END IF;

  UPDATE public.clinics
     SET lifecycle_status = _status,
         status_changed_at = now(),
         status_changed_by = auth.uid(),
         status_reason = v_reason,
         updated_at = now()
   WHERE id = _clinic_id;

  INSERT INTO public.platform_clinic_events (clinic_id, from_status, to_status, reason, actor, request_id)
  VALUES (_clinic_id, v_current, _status, v_reason, auth.uid(), _request_id);

  RETURN jsonb_build_object('status', _status, 'changed', true);
END $$;

REVOKE ALL ON FUNCTION public.platform_session() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_list_clinics(text, text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_get_clinic(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_set_clinic_status(uuid, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_admin_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clinic_is_operational(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_clinic_linked(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.platform_session() TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_list_clinics(text, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_get_clinic(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_set_clinic_status(uuid, text, text, uuid) TO authenticated;