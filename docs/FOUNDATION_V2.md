# Foundation V2 deployment guide

## What this branch establishes

- One canonical registry for ten platform roles and their dashboard fingerprints.
- Workspaces and workspace memberships as the future tenant boundary.
- Server-owned role capabilities rather than authorization from editable user metadata.
- One authenticated Edge Function for user creation, invitation lookup, suspension, reactivation, and deletion.
- An immutable user-lifecycle audit table.
- Empty default seed files and cleanup of known historical demonstration users/lenders.
- Admin creation UI for every role.
- Managed-user creation without changing the agent's browser session.
- Unit and all-role lifecycle test scripts.
- Exact current Supabase, Vite, React plugin, and jsPDF dependency pins with a zero-vulnerability audit.
- Explicit prototype mode with no hardcoded production service fallbacks.

For the client-testing scope and safety boundary, see `docs/CLIENT_PROTOTYPE_GUIDE.md`. Start from `.env.prototype.example` and use only a disposable Supabase project.

## Security incident checklist

Removing `public/download-env.html` prevents future builds from serving it, but does not revoke exposed credentials or erase Git history.

Before deployment:

1. Rotate DocuSign credentials/private key and every Stripe secret present in the removed file.
2. Review access and webhook logs for unauthorized activity.
3. Purge the file from all Git history and invalidate cached build artifacts.
4. Rotate any key referenced by the PropIQ AI accidental-key commit.
5. Configure secret scanning and push protection on GitHub.

## Supabase deployment order

1. Create a disposable Supabase branch/project with automatic demo seeding disabled.
2. Replay all migrations and confirm the final migration succeeds.
3. Verify the known demo users and `example.com` lenders do not exist.
4. Configure `SITE_URL` and/or comma-separated `ALLOWED_ORIGINS` for the Edge Function.
5. Deploy `admin-users` with authenticated invocation enabled.
6. Confirm the service-role/secret key exists only in Supabase Function secrets.
7. Run `npm run test:stakeholders` against the disposable project.
8. Inspect the Supabase Security Advisor and RLS tests before promoting the migration.

Supabase now requires explicit Data API grants for newly created tables on new projects. The foundation migration includes intentional grants and RLS policies instead of relying on older project defaults.

## Important tenant-boundary limitation

This migration secures the new identity tables. The legacy business tables do not yet all contain `workspace_id`, and their hundreds of historical RLS policies have not yet been replaced. Do not describe the entire legacy application as workspace-isolated until the next phase:

1. Inventory each business table and ownership path.
2. Add/backfill `workspace_id` in bounded modules.
3. Replace legacy permissive policies with workspace capability policies.
4. Run positive and negative RLS tests per module.
5. Remove obsolete policies only after parity is proven.

Recommended module order: relationships and invitations; listings; transactions/offers; documents/messages; calendars; lending; service jobs; rentals/property management.

## User deletion semantics

The function bans a user before deletion so new sign-ins and refreshes are blocked. A previously issued access token can remain valid until its expiry. Use a short JWT lifetime for sensitive environments and require session validation on highly privileged operations.

## Commands

```text
npm ci
npm run test:unit
npx deno check --node-modules-dir=none supabase/functions/admin-users/index.ts
npm run build
npm audit
```

With Docker Desktop running:

```text
npx supabase start
npx supabase db reset --local
npx supabase db lint --local --schema public --level warning
```

Then provide the test-only environment variables documented in `docs/STAKEHOLDER_ACCEPTANCE_TESTS.md` and run `npm run test:stakeholders`.
