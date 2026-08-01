/*
  Restrict SECURITY DEFINER email RPCs to their intended authenticated callers.
  PostgreSQL grants EXECUTE to PUBLIC by default, so granting authenticated alone
  does not remove anonymous access.
*/

CREATE OR REPLACE FUNCTION public.admin_get_users_with_emails()
RETURNS TABLE (
  id uuid,
  full_name text,
  phone_number text,
  user_type text,
  profile_photo_url text,
  is_suspended boolean,
  suspended_at timestamptz,
  suspension_reason text,
  created_at timestamptz,
  updated_at timestamptz,
  last_login_at timestamptz,
  email text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users AS admins
    WHERE admins.id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    profiles.id,
    profiles.full_name,
    profiles.phone_number,
    profiles.user_type,
    profiles.profile_photo_url,
    profiles.is_suspended,
    profiles.suspended_at,
    profiles.suspension_reason,
    profiles.created_at,
    profiles.updated_at,
    profiles.last_login_at,
    users.email::text
  FROM public.profiles AS profiles
  LEFT JOIN auth.users AS users ON users.id = profiles.id
  ORDER BY profiles.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_property_owners_with_email()
RETURNS TABLE (
  id uuid,
  full_name text,
  email text,
  phone_number text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    EXISTS (
      SELECT 1
      FROM public.profiles AS caller
      WHERE caller.id = auth.uid()
        AND caller.user_type = 'service_provider'
    )
    OR EXISTS (
      SELECT 1
      FROM public.admin_users AS admins
      WHERE admins.id = auth.uid()
    )
  ) THEN
    RAISE EXCEPTION 'Service provider or admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    owners.id,
    owners.full_name,
    users.email::text,
    owners.phone_number
  FROM public.profiles AS owners
  JOIN auth.users AS users ON users.id = owners.id
  WHERE owners.user_type = 'property_owner'
  ORDER BY owners.full_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_agent_clients_with_email(p_agent_id uuid)
RETURNS TABLE (
  id uuid,
  full_name text,
  email text,
  user_type text,
  phone_number text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    auth.uid() = p_agent_id
    OR EXISTS (
      SELECT 1
      FROM public.admin_users AS admins
      WHERE admins.id = auth.uid()
    )
  ) THEN
    RAISE EXCEPTION 'Agent or admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    clients.id,
    clients.full_name,
    COALESCE(users.email::text, ''),
    clients.user_type,
    clients.phone_number
  FROM public.profiles AS clients
  LEFT JOIN auth.users AS users ON users.id = clients.id
  WHERE (clients.assigned_agent_id = p_agent_id OR clients.managed_by_agent_id = p_agent_id)
    AND clients.user_type IN ('buyer', 'seller')
  ORDER BY clients.full_name;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_users_with_emails() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_property_owners_with_email() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_agent_clients_with_email(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_user_email(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_users_with_emails() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_property_owners_with_email() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_agent_clients_with_email(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_email(uuid) TO authenticated;
