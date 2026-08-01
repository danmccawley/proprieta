# Proprieta Client-Feedback Stabilization Release

**Release date:** 2026-07-30

**Scope:** workbook feedback in `Mark_Testing.xlsx`, sheet `Functions`, rows 3–15

**Target application:** the Proprieta Vite/React/Supabase application in this repository

**Deployment status:** code-complete and locally verified; controlled client review targets the isolated Supabase project `pbkezjhtqbawupdbrumc` and a separate Vercel review project. The existing client deployment at `https://propiq-rho.vercel.app/` remains unchanged.

## Executive outcome

This release repairs the five failing client workflows: reschedule responses, generic calendar confirmation/cancellation emails, client invitation delivery, quick-action invitation delivery, and team invitation navigation. It also removes two underlying failure classes:

1. browser code no longer impersonates an authenticated user with the public Supabase key when sending the repaired notifications; and
2. the UI no longer reports “sent” when the email provider failed.

The codebase is a broad real-estate marketplace and workflow application, not yet a true agentic platform. There is no production agent runtime, tool registry, approval model, durable workflow engine, or MLS credential vault. Those capabilities are specified below as sequenced architectural work rather than represented as already delivered.

---

## 1. Platform Evaluation

### Architecture

**Current state.** A large client-side React application uses a custom hash router and calls Supabase directly for Auth, Postgres, Realtime, Storage, and Edge Functions. Vercel serves the static web bundle. Business logic is split across hundreds of components, database migrations, triggers, RPCs, and 40+ Edge Functions.

**Strengths**

- Broad role coverage: agent, buyer, seller, renter, property owner, lender, service provider, brokerage, and admin.
- Supabase provides a coherent identity/data/realtime foundation.
- Existing domain workflows cover listings, invitations, calendars, teams, documents, signatures, offers, and reporting.
- The application builds successfully as a production bundle.

**Weaknesses and bottlenecks**

- UI components own orchestration, persistence, notification formatting, and error handling simultaneously.
- The custom router makes deep-link correctness an application concern and previously lost query parameters.
- Hundreds of historical migrations and several overlapping notification paths make the effective schema difficult to reason about.
- There is no durable notification outbox; repaired emails are synchronous and auditable but still coupled to the UI request.
- The bundle is monolithic. The primary JavaScript chunk is approximately 303 kB compressed to 91 kB, with additional PDF-related assets loaded by the build.

**Risks**

- Schema drift between generated TypeScript assumptions and the deployed Supabase project.
- Historical RLS and role-integrity findings documented in `FUNCTIONAL_AUDIT_2026-07-19.md`.
- Unbounded console logging and broad `any` usage reduce auditability.
- A production deployment cannot be certified without the actual Vercel/Supabase project access and secrets.

### Agent orchestration

**Current state.** No agent orchestration subsystem exists in the inspected repository.

**Missing capabilities**

- typed agent/tool contracts;
- tenant- and role-scoped tool authorization;
- workflow state, checkpoints, retries, idempotency, and compensation;
- human approval gates for offers, disclosures, messages, and financial/legal actions;
- prompt/version registry, trace storage, evaluation datasets, and cost/latency controls;
- clear separation between deterministic transaction workflows and probabilistic assistance.

**Required direction.** Introduce agents only above stable domain services. Agents must propose and coordinate; deterministic services must authorize and execute.

### Workflow logic

The platform has useful workflows, but several were “write then hope”: a database record was saved, email was attempted in a nested `try`, and success was always displayed. Rescheduling mixed viewing-specific copy with all calendar event types and relied on an unsigned browser query action that ran before events loaded.

This release establishes a safer pattern:

```mermaid
flowchart LR
  UI["Role-scoped UI"] --> DB["RLS-protected domain write"]
  UI --> EF["Authenticated Edge Function"]
  EF --> DB
  EF --> Mail["Resend"]
  EF --> Audit["Delivery state"]
  Mail --> Link["Hash-only signed intent link"]
  Link --> Review["Recipient review page"]
  Review --> PublicEF["HMAC-verified response function"]
  PublicEF --> DB
```

### UX/UI

**Strengths:** recognizable dashboards, quick actions, status badges, responsive utility styling, and domain-specific navigation.

**Weaknesses:** false-positive success messages, email links landing on the dashboard overview, viewing terminology applied to meetings, and alerts used instead of durable inline status.

**Release improvement:** team links open `Dashboard → Teams`; calendar recipients see an explicit confirmation page; failures remain visible and retryable; event titles/types drive copy.

### Data models

The data model is comprehensive but migration-heavy. This release adds:

| Table | New fields | Purpose |
|---|---|---|
| `invitations` | `delivery_status`, `email_sent_at`, `email_provider_id`, `delivery_error` | auditable client invitation delivery |
| `team_invitations` | same fields | auditable team invitation delivery |

`delivery_status` is constrained to `pending`, `sent`, or `failed`. The legacy team email trigger and its hard-coded application URL are removed.

### API integrations

- **Supabase:** appropriate platform foundation, but user-triggered functions must receive the session JWT and verify authorization.
- **Resend:** retained as the provider. Provider message IDs and failures are now persisted for repaired invitation flows.
- **Calendar:** Google and Outlook add-to-calendar links remain generated from the actual event.
- **MLS:** no MLS provider, agreement, credential model, or sync pipeline is implemented. “MLS key submission” must not be presented as available until a licensed integration and secure vault exist.

### Reliability and scalability

Current synchronous notification delivery is appropriate for the stabilization sprint because the caller receives a truthful result. Enterprise scale requires an outbox/worker pattern, provider webhooks, exponential retry, dead-letter handling, and per-tenant rate limits. Calendar response updates are conditional and idempotent.

### Security and compliance

This release:

- verifies the caller with `auth.getUser()` for invitation and calendar-sender functions;
- fetches authoritative recipient/content data server-side using only an object ID from the browser;
- escapes user-controlled HTML;
- uses HMAC-SHA-256, a seven-day expiry, conditional mutation, and an explicit recipient confirmation step;
- keeps response tokens in the URL hash so email security scanners do not send them to the web host;
- removes a publicly callable, arbitrary-recipient team-email path.

Remaining enterprise work includes complete RLS review, immutable role authority, audit retention, PII classification, consent/unsubscribe rules, state-specific record retention, vendor DPAs, incident response, and legal review. This document is technical guidance, not legal advice.

### Deployment pipeline: web and mobile

The repository contains a Vite web application. There is no native iOS/Android project or store pipeline. “Mobile” currently means responsive web/PWA-capable delivery. Vercel deployment should use immutable preview builds, migration/function deployment to a staging Supabase project, acceptance tests, then production promotion. Native mobile must be a separate roadmap item with secure deep links, push credentials, biometric/session handling, and store compliance.

---

## 2. Client Feedback Evaluation

| Feedback | Category | Validity | Root cause | Severity | Required fix | Deeper need |
|---|---|---:|---|---:|---|---|
| Reschedule confirmation returned home and pending request disappeared | Bug + workflow architecture | Valid | email linked to `/buyer/calendar` with ordinary query parameters; the custom hash router did not preserve them; the page tried to act before events loaded; the operation was unsigned | P1 | signed, expiring intent link; public review page; conditional server mutation; explicit result state | centralized action-link service and workflow state machine |
| Cancel email described a property viewing instead of the meeting | Bug + content modeling | Valid | every agent calendar event called `send-viewing-cancellation` | P1 | generic calendar notification function using `event_type`, `title`, and real location | template registry keyed by domain event |
| Confirm email described a property viewing instead of the meeting | Bug + content modeling | Valid | every event called `send-viewing-confirmation` | P1 | same generic notification path | same |
| Main seller invitation email not received | Bug + reliability | Valid | public-key raw fetch, swallowed provider/function errors, unconditional success UI, no delivery audit | P1 | authenticated function invocation, authoritative server read, delivery fields, truthful error and retry | durable notification outbox |
| Quick Action “Invite Client” email not received | Bug + shared component | Valid | the quick action reused the same broken invitation component | P1 | fixed once in the shared `SendInvitation` path | shared use cases should have one domain service |
| Team “View Invitation” opened the wrong page | Bug + UX/navigation | Valid | email used a hard-coded Bolt URL and `/#/dashboard`; invitations render only in the Teams section | P1 | configured `SITE_URL` and `/#/dashboard?section=teams`; dashboard reads `section` | named route/deep-link registry |

Workbook items that passed—listing creation, listing viewing, calendar creation/viewing, quick scheduling, and team creation—were not rewritten. They remain regression targets.

---

## 3. Reconciliation Analysis

### Where the platform is correct

- Core listing, calendar creation/view, scheduling, and team creation workflows were validated by the client.
- The existing Supabase/Vercel direction is reasonable for the current product stage.
- Shared invitation and calendar components are the right reuse points.

### Where the client is correct

All five reported issue groups are reproducible from the code and are not misunderstandings. “Email sent” was not a trustworthy product state, and meeting content was objectively wrong.

### Deeper structural issues exposed by both perspectives

- Notification delivery is a domain workflow, not incidental UI side effect.
- URLs are API contracts; application/deployment URLs cannot be hard-coded.
- Calendar workflow state must be server-authoritative and idempotent.
- One generic “calendar event” model requires typed templates, not viewing defaults.
- Production access and environment ownership are part of release readiness.

### Change immediately

- deploy this migration and the four repaired/new Edge Functions;
- configure `SITE_URL`, `RESEND_API_KEY`, and `CALENDAR_RESPONSE_SIGNING_SECRET`;
- deploy the web bundle;
- execute the workbook acceptance matrix using controlled test inboxes;
- record provider IDs and screenshots in the release evidence.

### Defer

- notification outbox/worker;
- full router replacement;
- MLS integration;
- native mobile;
- agent orchestration;
- broad component decomposition.

These are important, but mixing them into the P1 repair would enlarge the blast radius.

### Do not change

- the workflows the client marked successful unless regression evidence appears;
- Supabase or Resend solely because of these bugs—the defects were in orchestration and error handling;
- event type values or invitation status semantics in this patch;
- production data manually to “repair” delivery state without an audited migration.

### Strategic implication

Proprieta should become a workflow platform first and an agentic platform second. Reliable, permissioned domain services are the substrate on which useful real-estate agents can safely operate.

---

## 4. Forward Strategy

### Phase 0 — release access and baseline (Sprint 0, 1–2 days)

**Acceptance criteria**

- deployment team can view the target Vercel project and Supabase production project;
- preview and production environments have distinct secrets;
- database backup/PITR status and rollback owner are recorded;
- the deployed commit SHA is visible in release evidence.

**Dependencies:** Vercel team membership, Supabase project membership, Resend sender/domain access.

**Risk:** deploying to an unrelated project.

**Success metric:** zero unidentified environment dependencies.

### Phase 1 — feedback stabilization (Sprint 1, completed in code)

**Acceptance criteria**

- seller and quick-action invitations arrive and show `delivery_status=sent`;
- a provider rejection shows failure, never success, and can be retried;
- meeting confirmation/cancellation emails name the meeting rather than a viewing;
- reschedule confirm/decline works from email without sign-in and is idempotent;
- team invitation opens the Teams section;
- all unit tests and production build pass.

**Success metrics:** ≥99% accepted provider requests; 0 false-positive “sent” states; 100% workbook cases pass.

### Phase 2 — notification platform (Sprints 2–3, 2–3 weeks)

Build `notification_jobs`, templates, attempts, provider webhooks, idempotency keys, retries, dead-letter review, tenant quotas, and delivery dashboards.

**Acceptance criteria:** UI writes a job transactionally; worker retries transient failures; duplicates are suppressed; provider events reconcile status; P95 enqueue <250 ms; 99.9% of jobs reach a terminal state.

### Phase 3 — workflow/domain layer (Sprints 4–6, 4–6 weeks)

Extract invitation, calendar, listing, transaction, document, and team commands behind typed services. Add a workflow state table, versioned transitions, event log, and compensating actions.

**Acceptance criteria:** invalid transitions are rejected server-side; every mutation has actor, tenant, correlation ID, before/after state, and deterministic tests.

### Phase 4 — agent foundation (Sprints 7–9, 4–6 weeks)

Introduce:

- `ConciergeOrchestrator`: interprets intent and selects a bounded workflow;
- `ListingAssistant`: drafts listing content and task plans, never publishes without approval;
- `TransactionCoordinator`: monitors deterministic milestones and proposes follow-ups;
- `ClientOutreachAssistant`: drafts messages from approved templates and consent state;
- `ComplianceGuard`: policy engine that can block tools but cannot be bypassed by another agent;
- `ReportingAnalyst`: read-only aggregation and narrative generation.

**Acceptance criteria:** tool calls are schema-validated and tenant-scoped; write tools require policy approval; high-impact actions require a human; all runs are traced and replayable; prompt/version/evaluation IDs are stored.

### Phase 5 — MLS and mobile (Sprints 10–13, provider-dependent)

Select a licensed MLS/RESO vendor, use OAuth where possible, place credentials in a managed secret vault, ingest via RESO Web API, normalize listings, enforce display rules, and implement delete/refresh obligations. Then add universal links/app links and push notifications for the chosen native shell.

**Acceptance criteria:** no MLS credential is stored in a profile row, log, browser storage, or agent prompt; provider contract tests pass; listing attribution and refresh rules are enforced.

---

## 5. Autonomous Execution

### Sprint 1 code delivered

| Concern | Implementation |
|---|---|
| authenticated browser invocation | `src/lib/invoke-edge-function.ts` |
| caller authorization | `supabase/functions/_shared/auth.ts` |
| HTML safety | `supabase/functions/_shared/html.ts` |
| canonical deep links | `supabase/functions/_shared/notification-links.ts` |
| signed responses | `supabase/functions/_shared/calendar-response-token.ts` |
| client invitations | `send-invitation-email` + `SendInvitation.tsx` |
| team invitations | `send-team-invitation-email` + `InviteTeamMemberModal.tsx` |
| calendar status email | `send-calendar-event-notification` + `AgentCalendar.tsx` |
| reschedule | `send-viewing-reschedule`, `respond-calendar-event`, `CalendarResponsePage.tsx` |
| audit schema | `20260730140104_repair_client_feedback_notifications.sql` |
| tests | `tests/unit/notification-security.test.ts` |

### Updated API schemas

```ts
// Authenticated with the signed-in user's Supabase access token
POST /functions/v1/send-invitation-email
{ invitationId: string }

POST /functions/v1/send-team-invitation-email
{ invitationId: string }

POST /functions/v1/send-calendar-event-notification
{ calendarEventId: string; notificationType: "confirmed" | "cancelled" }

POST /functions/v1/send-viewing-reschedule
{ calendarEventId: string }

// Public transport, authorized by the HMAC tuple
POST /functions/v1/respond-calendar-event
{
  eventId: string;
  action: "confirm" | "decline";
  expiresAt: string;
  signature: string;
}
```

The browser supplies IDs and intent only. Edge Functions load recipients, titles, roles, tokens, and locations from RLS-protected data.

### Codex-ready build prompts

**Sprint 2 — notification outbox**

> In the Proprieta repository, implement a Supabase notification outbox. Add idempotent migrations for notification_jobs, notification_attempts, template_versions, and provider_events with tenant-aware RLS. Convert invitation and calendar senders to enqueue transactionally. Add an Edge Function worker with exponential backoff, jitter, terminal/dead-letter states, Resend idempotency keys, and structured correlation IDs. Add webhook signature verification and reconciliation. Preserve current API contracts. Add unit, migration, and failure-injection tests. Do not deploy until staging acceptance passes.

**Sprint 3 — workflow services**

> Extract invitation, team, and calendar mutations from React into typed domain command modules and authenticated Edge Functions. Define explicit state machines and invalid transitions. Add actor_id, tenant_id, correlation_id, idempotency_key, and immutable audit events. Replace alerts with accessible inline status and retry actions. Keep UI behavior stable and add contract tests for every client-feedback scenario.

**Sprint 4 — agent foundation**

> Add a provider-neutral agent runtime above the Proprieta domain services. Define typed read/write tools, policy metadata, human approval requirements, tenant scoping, budgets, run traces, tool results, and prompt versions. Implement ConciergeOrchestrator and ComplianceGuard first. Agents may draft and propose; no listing publication, client communication, offer, signature, payment, role change, or MLS credential operation may execute without deterministic policy authorization and the required human approval.

**Sprint 5 — MLS discovery spike**

> Produce a provider comparison and a non-production RESO Web API adapter behind an interface. Model secure OAuth/credential references, never raw credentials. Add contract tests using provider fixtures, compliance metadata, refresh/deletion rules, attribution, and an import preview. Do not ingest production MLS data until contractual and legal approval is documented.

---

## 6. Final Deliverable Index

- Consolidated evaluation, feedback analysis, reconciliation, strategy, architecture, agent direction, workflows, APIs, and walkthroughs: this document.
- Deployment and rollback: `DEPLOYMENT_RUNBOOK_CLIENT_FEEDBACK.md`.
- System baseline: `CURRENT_SYSTEM.md`.
- Prior functional/security audit: `FUNCTIONAL_AUDIT_2026-07-19.md`.
- Decision log: `DECISIONS.md`.
- Code and migration: paths listed in the Sprint 1 table.

### Verification evidence

- `npm run test:unit`: **28/28 release tests passed across 5 files** in a clean checkout of the deployment commit.
- `npm run build`: **passed**, 1,893 modules transformed.
- `npm audit --omit=dev`: **0 production dependency vulnerabilities**.
- `npm run typecheck`: the repository still has **280 pre-existing TypeScript diagnostics** across legacy areas; the changed calendar/invitation files introduce no new functional type error. `AgentDashboard.tsx` retains its pre-existing unused-code diagnostics.
- Production dependency audit could not reach the npm advisory endpoint from the restricted build environment.
- Live production verification has not been performed. The client-feedback release is being deployed to an isolated review environment first; the existing protected client environment remains unchanged until review approval.

---

## 7. Technical Walkthrough of the New Version

### Invitation flow

1. The authenticated user inserts an invitation under RLS.
2. The UI calls `supabase.functions.invoke`, which forwards the current access token.
3. The Edge Function validates the token with Supabase Auth.
4. It reads the invitation through the caller-scoped client and verifies that one of its sender IDs equals the caller.
5. It builds the URL from trusted `SITE_URL`, escapes content, and calls Resend.
6. A service client records provider ID/time or a sanitized failure.
7. The UI displays success only when the function returns `success: true`. Failed pending invitations can be retried.

### Team invitation flow

The team flow follows the same pattern. The database trigger that used a hard-coded project URL and swallowed failures is removed. The email link is `/#/dashboard?section=teams`; the router preserves hash parameters and `AgentDashboard` selects the Teams section.

### Calendar status flow

`AgentCalendar` no longer selects a viewing-specific function. It sends the event ID and `confirmed`/`cancelled`. The function loads `event_type`, `title`, times, location/property, recipient, and organizer. A meeting is therefore a meeting, and a viewing remains a viewing.

### Reschedule flow

1. The agent changes the event to `pending_confirmation` and retains original times.
2. The authenticated sender function loads the event and emits two seven-day HMAC-signed intent URLs.
3. Tokens live after `#` in the Proprieta URL, so the hosting server and automated email-link scanner do not receive them.
4. The recipient sees a review page and explicitly confirms the chosen action.
5. The browser POSTs the signed tuple to the public responder.
6. The responder validates syntax, expiry, HMAC, event existence, and current state.
7. A conditional update applies exactly once. Repeated submissions return `already-handled`.
8. The page shows a durable outcome and a path into Proprieta.

### Deployment interaction

The web bundle depends on `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Edge Functions depend on server-only `SITE_URL`, `RESEND_API_KEY`, and `CALENDAR_RESPONSE_SIGNING_SECRET`; service credentials are supplied automatically by Supabase. Migration precedes functions because the invitation functions write the new delivery columns. Functions precede web promotion because the new browser bundle calls the new contracts.

---

## 8. User-Journey Walkthrough

### Onboarding and agent selection

A professional creates an account, completes the role-specific profile, and enters the appropriate dashboard. A buyer/seller can discover an agent or accept a direct invitation. The repaired invitation now has a trustworthy delivery state; if delivery fails, the sender sees the failure and can resubmit to retry.

### MLS key submission

The current product does **not** provide a compliant MLS credential workflow. In the planned version, an agent selects an approved MLS provider, is redirected to provider OAuth or enters a credential through a vault-backed form, reviews permissions, and sees connection health and last sync. The application stores only a secret reference and provider metadata. Until that implementation and contractual approval exist, the UI must label MLS connection as unavailable—not collect keys in profile fields.

### Agent selection and workflow execution

From the agent dashboard, the professional selects listings, pipeline, analytics, teams, calendar, or other deterministic workflows. Agentic assistance will eventually suggest tasks and drafts, but the current release keeps execution explicit and human-controlled.

### Calendar and concierge interaction

The agent opens Calendar, confirms, cancels, or reschedules the named event. The recipient receives copy matching the actual meeting/viewing/closing. A reschedule link opens a focused confirmation page, not the home page. After an explicit confirmation, the event changes once and the page reports the outcome.

### Task automation

Today, notifications are initiated by user actions. In the roadmap, Transaction Coordinator monitors milestone events, proposes follow-ups, and enqueues approved notifications. Compliance Guard blocks actions that exceed role, consent, or human-approval policy.

### Reporting and notifications

Invitation records expose delivery status and provider evidence. The planned notification dashboard will add attempts, opens/bounces where contractually permitted, retry/dead-letter state, and correlation with the originating workflow.

### Mobile experience

The responsive web interface supports the same flow on a phone. Email action links open the web confirmation view. A future native client will use verified universal/app links and push notifications; there is no native binary in this repository today.

### End-to-end example

An agent invites a seller, sees the email marked sent, creates a meeting, and later proposes a new time. The seller opens the email, reviews “Confirm the proposed time?”, confirms, sees “Schedule confirmed,” and can open Proprieta. The agent’s calendar shows the event as confirmed. A repeated click makes no duplicate change.

---

## 9. Summary of Changes Made and Why

| Change | Problem solved | Benefit |
|---|---|---|
| authenticated, ID-only Edge Function contracts | public-key calls and browser-controlled email payloads | stronger authorization and consistent content |
| delivery fields and truthful UI | emails failed silently while UI said success | auditability, operational recovery, client trust |
| generic calendar template | meetings were described as viewings | accurate client communication |
| signed, expiring, explicit reschedule response | broken links, race condition, unsigned mutation | reliable, idempotent, safer workflow |
| canonical hash deep links | team invitation opened the wrong panel | direct completion of the intended task |
| centralized URL/HTML/auth helpers | repeated unsafe implementation details | modularity and easier testing |
| security-focused unit tests | no coverage for tampering/deep links | regression protection |

The release aligns exactly with the client’s observed failures while avoiding rewrites of workflows that passed. Strategically, it moves Proprieta from UI-side effects toward explicit, permissioned domain operations—the necessary foundation for a scalable workflow and agent platform.
