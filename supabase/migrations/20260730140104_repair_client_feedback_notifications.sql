/*
  # Repair invitation delivery and calendar-response workflows

  - Adds auditable delivery state to client and team invitations.
  - Removes the hard-coded pg_net team-email trigger. The authenticated caller
    now invokes the Edge Function directly and receives a delivery result.
  - Leaves existing invitation status semantics unchanged.
*/

ALTER TABLE public.invitations
  ADD COLUMN IF NOT EXISTS delivery_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_provider_id text,
  ADD COLUMN IF NOT EXISTS delivery_error text;

ALTER TABLE public.team_invitations
  ADD COLUMN IF NOT EXISTS delivery_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_provider_id text,
  ADD COLUMN IF NOT EXISTS delivery_error text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'invitations_delivery_status_check'
      AND conrelid = 'public.invitations'::regclass
  ) THEN
    ALTER TABLE public.invitations
      ADD CONSTRAINT invitations_delivery_status_check
      CHECK (delivery_status IN ('pending', 'sent', 'failed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'team_invitations_delivery_status_check'
      AND conrelid = 'public.team_invitations'::regclass
  ) THEN
    ALTER TABLE public.team_invitations
      ADD CONSTRAINT team_invitations_delivery_status_check
      CHECK (delivery_status IN ('pending', 'sent', 'failed'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS invitations_delivery_status_idx
  ON public.invitations (delivery_status, created_at DESC);

CREATE INDEX IF NOT EXISTS team_invitations_delivery_status_idx
  ON public.team_invitations (delivery_status, created_at DESC);

DROP TRIGGER IF EXISTS trigger_notify_team_invitation_created
  ON public.team_invitations;

DROP FUNCTION IF EXISTS public.notify_team_invitation_created();

COMMENT ON COLUMN public.invitations.delivery_status IS
  'Email delivery lifecycle, updated by the authenticated invitation Edge Function.';

COMMENT ON COLUMN public.team_invitations.delivery_status IS
  'Email delivery lifecycle, updated by the authenticated team invitation Edge Function.';
