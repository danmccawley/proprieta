/*
  Repair legacy functions that referenced objects removed or renamed by later
  migrations. These fixes keep the clean sandbox lintable and remove the old
  privileged SQL user-deletion path in favor of the admin-users Edge Function.
*/

DROP FUNCTION IF EXISTS public.create_verification_code(uuid, text);
DROP FUNCTION IF EXISTS public.verify_phone_code(uuid, text, text);
DROP FUNCTION IF EXISTS public.cleanup_expired_verification_codes();

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, authenticated;
DROP FUNCTION IF EXISTS public.admin_delete_user(uuid);

CREATE OR REPLACE FUNCTION public.owns_calendar_event(event_id uuid, user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.calendar_events AS ce
    WHERE ce.id = $1
      AND ce.agent_id = $2
  );
$$;

REVOKE ALL ON FUNCTION public.owns_calendar_event(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.owns_calendar_event(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_last_login()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.profiles
  SET last_login_at = now()
  WHERE id = (SELECT auth.uid());
$$;

REVOKE ALL ON FUNCTION public.update_last_login() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_last_login() TO authenticated;

CREATE OR REPLACE FUNCTION public.check_due_prospect_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  reminder_record record;
  prospect_name text;
BEGIN
  FOR reminder_record IN
    SELECT *
    FROM public.prospect_reminders
    WHERE completed = false
      AND reminder_date <= now()
      AND reminder_date > now() - interval '1 hour'
  LOOP
    SELECT full_name
    INTO prospect_name
    FROM public.prospects
    WHERE id = reminder_record.prospect_id;

    PERFORM public.create_activity(
      reminder_record.agent_id,
      NULL,
      'prospect_reminder_due',
      'Reminder: Contact ' || prospect_name,
      'Time to ' || reminder_record.reminder_type || ' ' || prospect_name ||
        CASE WHEN reminder_record.notes IS NOT NULL
          THEN '. Notes: ' || reminder_record.notes ELSE '' END,
      reminder_record.prospect_id,
      'prospect',
      jsonb_build_object(
        'reminder_id', reminder_record.id,
        'reminder_type', reminder_record.reminder_type,
        'prospect_name', prospect_name,
        'notes', reminder_record.notes
      )
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.check_due_prospect_reminders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_due_prospect_reminders() TO service_role;

CREATE OR REPLACE FUNCTION public.process_viewing_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  reminder_record record;
  property_address text;
  viewing_time text;
  agent_name text;
  agent_phone text;
  agent_email text;
  supabase_url text;
  service_role_key text;
BEGIN
  supabase_url := current_setting('app.supabase_url', true);
  service_role_key := current_setting('app.supabase_service_role_key', true);

  FOR reminder_record IN
    SELECT vr.*, ce.start_time, ce.property_id, ce.requestor_name,
      ce.requestor_email, ce.requestor_phone
    FROM public.viewing_reminders AS vr
    JOIN public.calendar_events AS ce ON ce.id = vr.event_id
    WHERE vr.sent = false
      AND vr.reminder_date <= now()
      AND ce.status = 'confirmed'
      AND ce.start_time > now()
    ORDER BY vr.reminder_date
    LIMIT 100
  LOOP
    BEGIN
      SELECT concat_ws(', ', address_line1, city, state)
      INTO property_address
      FROM public.properties
      WHERE id = reminder_record.property_id;

      SELECT p.full_name, p.phone_number, public.get_user_email(p.id)
      INTO agent_name, agent_phone, agent_email
      FROM public.profiles AS p
      WHERE p.id = reminder_record.agent_id;

      viewing_time := to_char(
        reminder_record.start_time,
        'FMDay, Month DD, YYYY at HH12:MI AM'
      );

      INSERT INTO public.activity_feed (
        user_id, activity_type, title, description, reference_id, metadata
      ) VALUES (
        reminder_record.agent_id,
        'viewing_reminder',
        'Upcoming Viewing Reminder',
        'You have a property viewing with ' ||
          coalesce(reminder_record.requestor_name, 'a client') || ' in ' ||
          reminder_record.reminder_days || ' day' ||
          CASE WHEN reminder_record.reminder_days > 1 THEN 's' ELSE '' END ||
          ' at ' || coalesce(property_address, 'a property'),
        reminder_record.event_id,
        jsonb_build_object(
          'property_address', property_address,
          'viewing_time', viewing_time,
          'reminder_days', reminder_record.reminder_days,
          'visitor_name', reminder_record.requestor_name,
          'visitor_email', reminder_record.requestor_email
        )
      );

      IF reminder_record.requestor_email IS NOT NULL
        AND nullif(supabase_url, '') IS NOT NULL
        AND nullif(service_role_key, '') IS NOT NULL THEN
        PERFORM net.http_post(
          url := supabase_url || '/functions/v1/send-viewing-reminder',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || service_role_key
          ),
          body := jsonb_build_object(
            'agentEmail', agent_email,
            'agentName', coalesce(agent_name, 'Your Agent'),
            'agentPhone', agent_phone,
            'visitorEmail', reminder_record.requestor_email,
            'visitorName', coalesce(reminder_record.requestor_name, 'Valued Client'),
            'propertyAddress', coalesce(property_address, 'Property'),
            'viewingTime', viewing_time,
            'reminderDays', reminder_record.reminder_days
          )
        );
      END IF;

      UPDATE public.viewing_reminders
      SET sent = true, sent_at = now()
      WHERE id = reminder_record.id;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Error processing reminder %: %', reminder_record.id, SQLERRM;
    END;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.process_viewing_reminders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_viewing_reminders() TO service_role;

CREATE OR REPLACE FUNCTION public.get_engagement_trend(
  property_uuid uuid,
  days integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH date_series AS (
    SELECT generate_series(
      date_trunc('day', now() - ($2 * interval '1 day')),
      date_trunc('day', now()),
      interval '1 day'
    )::date AS date
  ),
  daily_views AS (
    SELECT date_trunc('day', pv.viewed_at)::date AS date,
      sum(pv.view_count)::bigint AS view_count
    FROM public.property_views AS pv
    WHERE pv.property_id = $1
      AND pv.viewed_at >= now() - ($2 * interval '1 day')
    GROUP BY 1
    UNION ALL
    SELECT date_trunc('day', apv.viewed_at)::date,
      count(*)::bigint
    FROM public.anonymous_property_views AS apv
    WHERE apv.property_id = $1
      AND apv.viewed_at >= now() - ($2 * interval '1 day')
    GROUP BY 1
  ),
  view_totals AS (
    SELECT date, sum(view_count) AS total_views
    FROM daily_views
    GROUP BY date
  ),
  daily_favorites AS (
    SELECT date_trunc('day', f.created_at)::date AS date,
      count(*) AS favorite_count
    FROM public.favorites AS f
    WHERE f.property_id = $1
      AND f.created_at >= now() - ($2 * interval '1 day')
    GROUP BY 1
  ),
  daily_viewings AS (
    SELECT date_trunc('day', ce.created_at)::date AS date,
      count(*) AS viewing_count
    FROM public.calendar_events AS ce
    WHERE ce.property_id = $1
      AND ce.event_type = 'viewing'
      AND ce.created_at >= now() - ($2 * interval '1 day')
    GROUP BY 1
  ),
  daily_offers AS (
    SELECT date_trunc('day', po.created_at)::date AS date,
      count(*) AS offer_count
    FROM public.property_offers AS po
    WHERE po.property_id = $1
      AND po.created_at >= now() - ($2 * interval '1 day')
    GROUP BY 1
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'date', ds.date,
        'views', coalesce(vt.total_views, 0),
        'favorites', coalesce(df.favorite_count, 0),
        'viewings', coalesce(dv.viewing_count, 0),
        'offers', coalesce(doff.offer_count, 0)
      ) ORDER BY ds.date
    ),
    '[]'::jsonb
  )
  FROM date_series AS ds
  LEFT JOIN view_totals AS vt ON vt.date = ds.date
  LEFT JOIN daily_favorites AS df ON df.date = ds.date
  LEFT JOIN daily_viewings AS dv ON dv.date = ds.date
  LEFT JOIN daily_offers AS doff ON doff.date = ds.date;
$$;

REVOKE ALL ON FUNCTION public.get_engagement_trend(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_engagement_trend(uuid, integer) TO authenticated;
