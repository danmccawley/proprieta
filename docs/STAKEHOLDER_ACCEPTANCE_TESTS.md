# Stakeholder acceptance tests

The executable lifecycle test is `tests/e2e/stakeholder-lifecycle.spec.ts`. It is designed to create every role, sign in as each user, verify the shared empty-state contract, sign out, delete the users, and confirm that deleted accounts cannot sign in.

The executable negative security test is
tests/e2e/security-boundaries.spec.ts. It verifies that a viewer administrator
cannot create users, a user cannot promote their own profile, messages are
isolated from nonparticipants, conversation ownership is immutable to ordinary
users, and private documents require signed URLs.

Current automated assertions cover profile role, workspace membership, empty properties/conversations/documents, login, logout, suspension, blocked login while suspended, reactivation, restored login, deletion, and rejected login after deletion. Dashboard fingerprints, role-specific feature records, and cross-workspace negative cases remain target coverage and must not be reported as automated until those assertions are added.

## Required environment

```text
TEST_SUPABASE_URL=
TEST_SUPABASE_ANON_KEY=
TEST_ADMIN_EMAIL=
TEST_ADMIN_PASSWORD=
```

Use a disposable Supabase sandbox. The administrator must be a `superadmin`. Never provide a service-role key to the test runner.

Run:

```text
npm run test:unit
npm run test:stakeholders
npm run test:security
npm run test:acceptance
```

## Target lifecycle acceptance for every role

Every role must pass all of these checks:

1. An authorized administrator creates the user with the `admin-users` Edge Function.
2. The Auth user, profile, workspace membership, and audit record are created together.
3. The creator remains signed in; creating another user never changes the active session.
4. The new user signs in independently.
5. The profile contains the requested canonical role.
6. The role sees its own dashboard fingerprint.
7. Properties, conversations, documents, and role-specific business records start empty.
8. The user creates one authorized record and cannot read another workspace's records.
9. The user signs out and another created role signs in successfully.
10. Suspension blocks new login and records the reason.
11. Reactivation restores login.
12. Deletion bans the account first, deletes it, preserves an audit event, and rejects subsequent login.

## Role and feature matrix

| Role | Dashboard fingerprint | Feature acceptance coverage |
|---|---|---|
| Administrator | Users, security, workspaces, audit | Create all roles; invite; suspend/reactivate; delete; search/filter; lifecycle audit; reject unauthorized administration |
| Brokerage | Agents, listings, transactions, compliance | Onboarding; invite agent; roster; analytics; listings; shared calendar; documents; team governance |
| Agent | Leads, clients, listings, offers | Onboarding; pipeline; prospects; follow-ups; managed accounts; listings; offers; transaction stages; calendar; messages; documents/checklists; analytics; services |
| Managed user | Assigned listings, tasks, documents, agent | Agent creates account without session swap; delegated create/edit/delete permissions; assigned listing isolation; login/logout |
| Buyer | Viewings, offers, financing, closing | Preferences; favorites; viewing scheduling; offer; preapproval; loan status; inspection; appraisal; closing checklist; reports |
| Seller | Listing activity, showings, offers, closing | Listing onboarding; analytics; showing calendar; offer comparison/response; documents; seller journey; closing |
| Renter | Rentals, viewings, applications, lease | Rental search; favorites; viewings; application; status; documents; approval; lease and move-in |
| Property owner | Properties, tenants, rent, maintenance | Onboarding; portfolio; rental listings; applications; assigned renters; leases; tenant management; rent/financials; maintenance; notes; calendar |
| Service provider | Leads, jobs, schedule, invoices | Onboarding/category; invitation; lead; accept/reject; job scheduling; photos; documents; report; invoice; payment status; revenue analytics |
| Mortgage lender | Preapprovals, applications, documents, consultations | Onboarding; lead; consultation; calculator; preapproval; loan application; document request/review; status; team; analytics |

## Golden cross-role workflows

### Brokerage transaction

Brokerage creates an agent; agent creates/invites buyer and seller; seller creates a listing; buyer schedules a viewing and submits an offer; seller responds; both parties exchange documents; the transaction checklist reaches closing. Verify each role sees only its permitted actions.

### Financing

Buyer requests preapproval; lender receives a lead; lender schedules a consultation, requests documents, records a decision, and updates loan status; buyer and agent see only the appropriate status and documents.

### Inspection/service job

Buyer or agent requests an inspection; provider receives and accepts the lead; both sides see the appointment; provider uploads photos/report and issues an invoice; transaction checklist updates.

### Rental and maintenance

Owner publishes a rental; renter views and applies; owner approves and creates the lease; renter signs; renter submits maintenance; provider accepts and completes the job; owner records resolution and cost.

## Release gates

- Unit tests pass.
- Edge Function type-check passes under Deno.
- Fresh migration replay succeeds in a disposable sandbox.
- Empty-state assertions pass before test-created data exists.
- All ten lifecycle scenarios pass.
- The four golden workflows pass.
- Cross-workspace negative tests return zero rows or an authorization error.
- `npm audit` reports zero known vulnerabilities.
- Production build succeeds.

## Latest local result

On 2026-07-15, a final clean sandbox replay passed 19 unit tests and all 15
acceptance tests using one worker. The acceptance suite is intentionally
serialized because it performs destructive identity lifecycle operations
against one disposable administrator.

The lifecycle and boundary tests are release gates that pass today. The four
golden workflows and full cross-workspace module coverage remain target gates
and must not yet be reported as automated.
