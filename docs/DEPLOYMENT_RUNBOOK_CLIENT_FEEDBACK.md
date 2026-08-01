# Client-Feedback Release Deployment Runbook

This runbook deploys the 2026-07-30 notification/calendar stabilization release to an isolated client-review environment. Do not run it against the existing protected client environment.

## Release order

1. back up and identify the database;
2. configure Edge Function secrets;
3. apply the migration;
4. deploy Edge Functions;
5. deploy the web preview;
6. run the workbook matrix;
7. package the client handoff;
8. monitor and retain evidence.

## 1. Confirm ownership in the dashboards

### Supabase

1. Open the Supabase dashboard.
2. Select project reference `pbkezjhtqbawupdbrumc` (`propiq-marketplace-prod`).
3. Open **Project Settings → General** and record project name/reference.
4. Open **Database → Backups** and confirm a recent backup or PITR window.
5. Open **Project Settings → API** and confirm the production URL matches the web environment.

### Vercel

1. Open the `AREOS` team.
2. Open the separate `propiq-client-review` project.
3. Open **Settings → Domains** and record the assigned review URL.
4. Open **Settings → Git** and confirm branch `codex/client-feedback-review`.
5. Open **Settings → Environment Variables** and confirm the Supabase URL is project `pbkezjhtqbawupdbrumc`.

Stop if any identifier differs.

## 2. Required environment

### Vercel Preview and Production

```text
VITE_SUPABASE_URL=https://pbkezjhtqbawupdbrumc.supabase.co
VITE_SUPABASE_ANON_KEY=<project publishable/anon key>
VITE_SITE_URL=<assigned-review-url>
```

### Supabase Edge Function secrets

Generate a secret with at least 32 cryptographically random characters and store it only in Supabase:

```powershell
npx supabase secrets set `
  SITE_URL=<assigned-review-url> `
  RESEND_API_KEY=<secret> `
  CALENDAR_RESPONSE_SIGNING_SECRET=<random-secret> `
  --project-ref pbkezjhtqbawupdbrumc
```

Confirm the Resend account has verified `proprieta.co` and permits `noreply@proprieta.co`.

## 3. Pre-deploy checks

```powershell
npm ci
npm run test:unit
npm run build
```

Expected: 28 release tests pass, the Vite build succeeds, and `npm audit --omit=dev` reports zero production vulnerabilities. The repository-wide typecheck has known legacy diagnostics; changed-file diagnostics must be reviewed independently until the baseline is repaired.

## 4. Database migration

Review:

```text
supabase/migrations/20260730140104_repair_client_feedback_notifications.sql
```

Then:

```powershell
npx supabase link --project-ref pbkezjhtqbawupdbrumc
npx supabase db push --dry-run
npx supabase db push
```

Verify in the Table Editor that both invitation tables have the four delivery columns. In SQL Editor, confirm the legacy trigger is absent:

```sql
select tgname
from pg_trigger
where tgname = 'trigger_notify_team_invitation_created';
```

Expected: zero rows.

## 5. Edge Functions

```powershell
npx supabase functions deploy send-invitation-email --project-ref pbkezjhtqbawupdbrumc
npx supabase functions deploy send-team-invitation-email --project-ref pbkezjhtqbawupdbrumc
npx supabase functions deploy send-calendar-event-notification --project-ref pbkezjhtqbawupdbrumc
npx supabase functions deploy send-viewing-reschedule --project-ref pbkezjhtqbawupdbrumc
npx supabase functions deploy respond-calendar-event --no-verify-jwt --project-ref pbkezjhtqbawupdbrumc
```

Only `respond-calendar-event` is public at the transport layer. It authorizes the mutation with the expiring HMAC tuple. All sender functions retain JWT verification.

## 6. Vercel preview

1. Push the release branch or create a Vercel preview from the verified commit.
2. Open **Deployments → Preview deployment → Build Logs**.
3. Confirm the Vite build and environment injection succeeded.
4. If Vercel Authentication is enabled, add the named acceptance testers.

Do not promote a build produced from a different commit than the migration/function release record.

## 7. Acceptance matrix

Use controlled inboxes and a non-production fixture account:

| Test | Evidence | Pass condition |
|---|---|---|
| Create listing, Save/Submit | screenshot + row ID | remains successful |
| Create listing, Save/View | screenshot + URL | remains successful |
| Calendar create/view | screenshot + event ID | remains successful |
| Schedule quick action | screenshot + event ID | remains successful |
| Reschedule meeting | email + event row | email names meeting; confirm page opens; state becomes confirmed |
| Decline reschedule | email + event row | original time restored once |
| Cancel meeting | email | email names actual meeting |
| Confirm meeting | email | email names actual meeting |
| Main seller invitation | email + invitation row | provider ID stored; link opens invitation |
| Quick Action invitation | same | same |
| Team invitation | email + route | opens dashboard Teams section |
| Forced provider failure | UI + row | no success shown; `delivery_status=failed`; retry works |

Record timestamps, recipient inbox, provider message ID, invitation/event ID, commit SHA, function version, and tester.

## 8. Client-review handoff and monitoring

1. Keep the accepted deployment isolated from `propiq-rho.vercel.app`.
2. Share the protected review URL and controlled credentials with named reviewers.
3. Repeat the seller invitation, meeting notification, reschedule confirmation, and team deep-link smoke tests.
4. Monitor Supabase Edge Function logs and Resend delivery during the review window.
5. Query failures:

```sql
select 'client' as kind, id, email, delivery_error, created_at
from public.invitations
where delivery_status = 'failed'
union all
select 'team', id, invitee_email, delivery_error, created_at
from public.team_invitations
where delivery_status = 'failed'
order by created_at desc;
```

## 9. Rollback

### Web

Use **Vercel → Deployments → last known-good deployment → Promote to Production**.

### Edge Functions

Redeploy the last known-good function source from its release tag. Do not make `send-*` functions public as a rollback shortcut.

### Database

The new nullable audit columns are backward-compatible. Prefer leaving them in place during web/function rollback. Re-create the removed trigger only if the prior application absolutely requires it and only after replacing its hard-coded URL and securing its endpoint. A destructive down migration is not recommended during an incident.

## 10. Mobile

No native app artifact exists in this repository. Validate responsive web on current Safari/iOS and Chrome/Android. Native store deployment instructions become applicable only after a native project, signing identities, deep-link association files, privacy manifests, and push environments are added.
