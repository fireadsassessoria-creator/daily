-- 1) clinic_subscription_overview sem campos administrativos (admin_notes etc.)
CREATE OR REPLACE FUNCTION public.clinic_subscription_overview(_clinic_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare snap jsonb;
begin
  if not exists (
    select 1 from public.clinic_members m
    where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active and m.role in ('owner','admin')
  ) then
    raise exception 'Somente o proprietário ou o administrador da clínica pode consultar o plano.';
  end if;
  snap := public.clinic_commercial_snapshot(_clinic_id);
  return jsonb_build_object(
    'subscription', case when snap->'subscription' is null or snap->'subscription' = 'null'::jsonb then null else jsonb_build_object(
      'plan_id', snap#>>'{subscription,plan_id}',
      'commercial_status', snap#>>'{subscription,commercial_status}',
      'started_on', snap#>>'{subscription,started_on}',
      'trial_ends_on', snap#>>'{subscription,trial_ends_on}',
      'next_due_on', snap#>>'{subscription,next_due_on}',
      'module_limit', (snap#>>'{subscription,module_limit}')::int,
      'user_limit', (snap#>>'{subscription,user_limit}')::int) end,
    'plan', case when snap->'plan' is null or snap->'plan' = 'null'::jsonb then null else jsonb_build_object(
      'name', snap#>>'{plan,name}', 'description', snap#>>'{plan,description}') end,
    'usage', snap->'usage');
end
$function$;

-- 2) unicidade de request_id no histórico comercial (sem duplicatas existentes — verificado)
CREATE UNIQUE INDEX IF NOT EXISTS platform_subscription_events_request_id_key
  ON public.platform_subscription_events (request_id)
  WHERE request_id IS NOT NULL;