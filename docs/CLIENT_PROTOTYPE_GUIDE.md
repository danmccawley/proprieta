# PropriOS client prototype guide

## What the client can test tonight

This branch is a functional product prototype for workflow, dashboard, and architecture feedback. It includes:

- administrator creation of all ten platform roles;
- role-specific dashboard routing and distinct dashboard focus;
- logout and login as each created user;
- suspend, reactivate, and delete lifecycle controls;
- a clean sandbox with no prefilled business data;
- lifecycle audit events and workspace memberships;
- automated stakeholder acceptance scripts;
- protected role fields and a separate superadmin-only user-creation
  permission;
- participant-only messaging and private signed document links.

The ten roles are administrator, brokerage, agent, managed user, buyer, seller, renter, property owner, service provider, and mortgage lender.

## Prototype safety boundary

Deploy this branch only against a new disposable Supabase project. Set `VITE_PROTOTYPE_MODE=true`.

Prototype mode displays a banner explaining that its data is for testing. Do not configure production Stripe, DocuSign, email, SMS, webhook, storage, or other third-party credentials. Payments and legal signatures are not represented as completed transactions. Screens that rely on an unconfigured external service may show a controlled error or remain unavailable.

Never point the prototype at the existing production Supabase URL. The removed credential page and any historically exposed credentials must be rotated before a production deployment.

## Suggested 30-minute client test

1. Sign in as the disposable administrator.
2. Open user management and create one user for each stakeholder type.
3. Log out, then log in as each new user.
4. Confirm the dashboard title, navigation, and primary actions fit that stakeholder.
5. Create one realistic record from scratch in each workflow being evaluated.
6. Return as administrator; suspend, reactivate, and delete test users.
7. Confirm a deleted user can no longer log in.

## Feedback to capture

Ask the client to classify feedback in four buckets:

- **Keep:** valuable and ready to refine.
- **Change:** correct workflow, but different copy, layout, steps, or permissions.
- **Missing:** required for a stakeholder to complete their job.
- **Remove:** unnecessary complexity.

For every change, capture the stakeholder, screen, desired outcome, urgency, and whether it blocks a pilot.

## Release gate for a real pilot

This prototype is not yet a production release. Before a real customer pilot:

1. Rotate exposed credentials and remove them from Git history.
2. Complete workspace isolation across legacy business tables.
3. Replace remaining legacy authorization policies module by module.
4. Configure real integration secrets in a non-production environment and test failure/retry behavior.
5. Add production monitoring, backups, rate limits, privacy controls, and incident procedures.
6. Complete legal review for payments, electronic signatures, lending, and personal data.

The current branch is a rebuilt, verified foundation around the client's
original application—not a from-scratch replacement of every legacy feature.
The original dashboards and feature modules remain available for client
workflow/design feedback while security and type-quality debt is removed in
bounded vertical slices.
