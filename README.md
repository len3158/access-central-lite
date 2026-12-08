# Access Central lite

> Weekend project showcase. Not production ready. 
> The point is to show my reasoning skills and design decisions: idempotency, separation of duties, revocation reconciliation, auditability.

**Demo video:** a short walkthrough of the app, on YouTube: https://youtu.be/0sQOkE4RRKs

[![Access Central lite demo video](https://img.youtube.com/vi/0sQOkE4RRKs/maxresdefault.jpg)](https://youtu.be/0sQOkE4RRKs)

A small service for **requesting, approving and revoking access** to internal systems. 
It keeps an audit trail of every change and runs a reconciliation job that catches revocations the downstream system never confirmed.

Built on **Java 21 · Spring Boot 4.2 · Spring Security 7 · Hibernate 7 · Flyway · H2 · Maven**, with a small **Angular 22** UI in `ui/`.

---

## How To Run it

Requires **Java 21**. Maven is included through the wrapper (`./mvnw`).

```bash
./mvnw test              # 85 tests; every business rule below is proven here
./mvnw spring-boot:run   # http://127.0.0.1:8080
```

Smoke test: start the API, wait until it answers, run `scripts/smoke-test.sh` against it, then stop it:

```bash
./mvnw -q spring-boot:run & until curl -s -o /dev/null http://127.0.0.1:8080/api/me; do sleep 1; done; ./scripts/smoke-test.sh; kill $!
```

**The UI** needs Node 22.22+, 24.15+ or 26+. Start it in a second terminal while the API runs:

```bash
cd ui
npm install
npm start                # http://localhost:4200, pick a demo user to sign in
npm test                 # type check, lint, then 90 component tests
```

**Smoke test.** With the API running, `scripts/smoke-test.sh` checks a live instance over HTTP in a few seconds. It needs only bash and curl.

```bash
./scripts/smoke-test.sh                                 # http://127.0.0.1:8080
BASE_URL=http://host:port ./scripts/smoke-test.sh       # another instance
```

It prints PASS or FAIL for each check and exits with 0 when everything passes, 1 otherwise. It checks:
- logins and roles: no login is 401, a requester can't approve, only the auditor reads the audit log
- idempotency: a replay is 200, the same key with a different body is 422
- the approval path: approve, then a duplicate approval as a harmless no-op
- revoke

It leaves one request by alice in the database (approved, then revoked).

All users share the password **`demo-password`**:

## User Roles

| User  | Roles                | Can                                                        |
|-------|----------------------|------------------------------------------------------------|
| alice | REQUESTER            | request access, see and revoke her own requests             |
| bob   | REQUESTER + APPROVER | request, approve and reject *others'* requests, revoke and view pending revocations |
| carol | AUDITOR              | read everything, including the audit log; change nothing   |

You can try requesting access with:

```bash
curl -u alice:demo-password http://127.0.0.1:8080/api/access-requests
```

The DB should already be provisioned upon launching the application.

- The **Data** lives in `./data/accesscentral.mv.db`, so the DB can survive a crash/restart. 
- Delete `./data` to start the DB from scratch. 
- Tests always use a fresh in-memory database.

---

## Design Architecture

```
                 HTTP Request (users + authorities tables, BCrypt)
                                   │
              ┌────────────────────▼─────────────────────┐
              │  SecurityConfig: coarse, by ROLE         │  wrong role ─────────► 403
              │  every endpoint listed; the rest denied  │  unknown endpoint ───► 403
              └────────────────────┬─────────────────────┘
                                   │
   ┌───────────────────────────────▼────────────────────────────────┐
   │ AccessRequestController   AuditController   ReconciliationCtrl │
   └───────────────┬───────────────────────────────────┬────────────┘
                   │                                   │
   ┌───────────────▼───────────────┐   ┌───────────────▼──────────────┐
   │ AccessRequestService          │   │ RevocationService            │
   │  fine, by RECORD:             │   │  1. tx: REVOKE_PENDING +     │
   │  · own requests only (→ 404)  │   │     claim an attempt         │
   │  · SoD: requester ≠ approver  │   │  2. downstream call, no tx ──┼──► DownstreamAdapter
   │  · idempotency key            │   │  3. tx: REVOKED or FAILED +  │    (stub; can be
   │  · row lock on approve        │   │     schedule a retry         │     made to fail)
   └───────────────┬───────────────┘   └──────▲───────────────┬───────┘
                   │                          │               │
                   │       ScheduledTasks ────┤ every 1 s:    │
                   │                          │ retry due     │
                   │       ReconciliationJob ─┘ every 15 s:   │
                   │        escalate exhausted or > 15 min    │
                   │                                          │
   ┌───────────────▼──────────────────────────────────────────▼───────┐
   │ AuditService (MANDATORY: joins the caller's transaction)         │
   └───────────────┬──────────────────────────────────────────────────┘
                   ▼
   ┌───────────────────────────────────────────────────────────────────┐
   │ H2 (file) · schema owned by Flyway, Hibernate only validates      │
   │ users · authorities · access_request · entitlement · audit_log    │
   └───────────────────────────────────────────────────────────────────┘
```

**Lifecycle**

```
 access request:  PENDING ──approve──► APPROVED ──revoke──► REVOKE_PENDING ──confirmed──► REVOKED
                     │                                        │   ▲
                     └──reject──► REJECTED                    │   │ retry (3s, 6s) / manual retry
                                                              └───┘
                                                     exhausted or > 15 min ──► escalated (still pending)

 entitlement:     ACTIVE ──────────────────────────► REVOKE_PENDING ─────────────► REVOKED
```

## API Endpoints

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/access-requests` | REQUESTER | Requires the `Idempotency-Key` header (a UUID). Returns 201, or 200 for a replay. |
| GET | `/api/access-requests?status=&page=&size=` | any user | Requesters see only their own requests. |
| GET | `/api/access-requests/{id}` | any user | Someone else's request returns 404 for a requester. |
| POST | `/api/access-requests/{id}/approve` | APPROVER | Not your own request (SoD). A duplicate is a 200 no-op. |
| POST | `/api/access-requests/{id}/reject` | APPROVER | Body: `{"reason": "..."}`. |
| POST | `/api/access-requests/{id}/revoke` | approver, or the owner | Returns 200 `REVOKED`, or 202 `REVOKE_PENDING` if the downstream system didn't confirm. |
| GET | `/api/reconciliation/pending` | APPROVER, AUDITOR | Unconfirmed revocations, showing `escalated`. |
| GET | `/api/audit-log?page=&size=&actions=` | AUDITOR | Oldest first. `actions` (optional, comma-separated) filters the whole log; an unknown action is a 400. |
| GET | `/api/me` | any user | `{username, roles}`: how the UI checks a login and picks the tabs. |
| GET | `/api/systems` | any user | The target systems a request can name. |
| POST | `/api/admin/downstream/fail-toggle` | APPROVER | **Demo only.** Off unless `access.demo.fail-toggle-enabled=true`. |
| GET | `/api/admin/downstream/fail-toggle` | APPROVER | **Demo only.** The switch's position, so the UI can show it. |

Errors are returned as RFC 9457 `application/problem+json`.

## The UI

One screen per role story. A tab only appears for the roles that can use it.

| Screen | Who | Shows |
|---|---|---|
| **Sign in** | everyone | pick alice, bob or carol; the login is checked against `/api/me` |
| **My / All requests** | everyone | the request form (with its idempotency key), the list, Revoke |
| **Approval queue** | APPROVER | Approve, Reject with a reason, the SoD refusal |
| **Revocations** | APPROVER, AUDITOR | counts, retry state, escalations, auto-refresh; Retry now and the demo switch for approvers |
| **Audit log** | AUDITOR | read-only, newest first, filtered by requests, revocations or escalations |

### Decisions in the UI

- **The server is the only gatekeeper.** Hiding a tab is a convenience, not a control: every rule is enforced by the API, and the UI shows the API's answer. Bob's own pending request stays in his queue, marked "You"; if he approves it, the screen shows the server's 403 rather than a button that was never there.
- **No CORS.** In development, Angular's proxy forwards `/api` to the backend, so the browser only ever talks to one origin and `SecurityConfig` needs no CORS rules.
- **No browser login popup.** Every call sends `X-Requested-With: XMLHttpRequest`, so Spring answers a bad login with a plain 401 instead of asking the browser for a password.
- **Credentials live in memory only.** Refreshing the page signs you out, and any 401 sends you back to Sign in. That matches the stateless API.
- **Idempotency is visible.** The form makes a new `Idempotency-Key` whenever its content changes, and keeps it for retries. Sending the same form twice gives 201, then 200 with the same request. A retry after a network error can't create a second request.
- **The UI mirrors the server's enums.** Statuses and audit actions are TypeScript enums matching the Java ones. Lookups such as each action's colour and filter are a `Record` over the enum, so a new server value the UI doesn't handle is a compile error.
- **Settings in one place.** Page sizes, refresh rates, field limits and the API's base URL are in `ui/src/environments`. The production build has no demo accounts.
- **Audit filtering happens on the server**, so a filter covers the whole log, not just the page on screen.

---

## Design decisions and the thinking behind them

### Idempotency: a retry must never create a second request
- `POST /api/access-requests` requires an `Idempotency-Key`. The key is stored on the request with a **unique constraint**.
- **Same key, same body → gives a 200 OK** by returning the original request. The client's retry is answered and nothing new is created. We assume an honest network error and not a malicious attempt. Vulnerable to DDOS attacks as the system stands.
- **Same key, different body (or another user) → 422.** The key is being reused for a different operation. Silently returning the old result would hide a client bug. This follows [Stripe](https://docs.stripe.com/api/idempotent_requests) and the [IETF Idempotency-Key draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/).
- **Races:** when two identical requests arrive at the same moment, the database decides, not the application. The loser hits the unique constraint and replays the winner's result.

### Separation of duties: requester ≠ approver
- Bob has both roles on purpose, so the role check alone can't stop him. The rule is enforced in the service, **before anything is written**.
- A blocked attempt changed nothing, so it writes **no audit entry**: the audit log records state changes only. It is still worth knowing about, so it is logged as a `WARN` on a dedicated `security-events` logger. 
In a production environment, that logger would be flagged to the security monitoring system (SIEM) for the security team.

### Approving twice is harmless
- An approval takes a **pessimistic row lock** on the request. On top of that, `entitlement.request_id` has a **unique** constraint, so there can never be two entitlements given for the same request.
- A duplicate approval returns **200 with the current state** and not an error. Redelivered messages and double clicks can happen. A harmless repeat shouldn't look like a failure.
- I chose a pessimistic lock over an optimistic `@Version` because duplicates *are expected* here. Locking transactions queues them cleanly instead of failing only one of them for atomicity.
- **A late duplicate never re-grants access.** Approving an already-revoked request returns a *200 OK* and leaves it as `REVOKED`.

### The authorization process is split into two layers. A default request denies.
- **Coarse, by role** (`SecurityConfig`): every endpoint is listed with the roles allowed to call it, and **anything not listed is denied**. Adding an endpoint without deciding who can call will fail.
- **Fine, by record** (services): "is this your request?" and "is this your own approval?". A URL rule can't express those.
- **Someone else's request returns 404, not 403.** A *403* error code is technically more accurate ("it exists, but it isn't yours to see"). I chose 404 deliberately so request ids can't be probed to learn which requests exist and attempt to reverse engineer the API. This is [OWASP's guidance on IDOR](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html), and GitHub does the same for private repositories. The wrong *role* for an endpoint still returns 403, because there's nothing to hide about the endpoint itself.
- **Approvers can't read the audit log.** Only the auditor can, because the people who take actions shouldn't review the record of those actions.

### Audit: written with the change, never after it
- `AuditService.record` uses `Propagation.MANDATORY`. It **must** run inside the caller's transaction, so the audit entry and the state change commit or roll back together. A log entry is never inserted without a change and a change is not inserted without a log entry.
- `AuditLogEntry` is `@Immutable`, and its repository extends `Repository` rather than `JpaRepository`. The code can only **add and read** entries. There is no update or delete to call by mistake.
- THe **No foreign key from `audit_log` to users** clause is made on purpose. The log history must survive anything that happens to a user row. Especially in case of recovery/failure.
- System actors are named (`system:retry-scheduler`, `system:reconciliation`), so the log never confuses a person with a background job.

### Revocation: detect, retry, reconcile, escalate
You can't roll back an HTTP call. If revoking was performed in one transaction, two consecutive failures would be possible:
- A crash before the commit loses the fact that a revoke was ever requested.
- A downstream success followed by a failed commit would leave our records in a dirty state, where an `ACTIVE` state would be live while in truth, it may have been already revoked.

So revocation runs in **three phases**:
1. **Transaction:** marks `REVOKE_PENDING` and claims an attempt. The claim has a 30 s lease, so two workers never call the downstream system for the same entitlement at once.
2. **The downstream call, with no transaction or lock held.** A slow external system can't hold our entire database/table hostage, even if we use POSTGRES or another DB Driver here.
3. **Transaction:** records `REVOKED` or the failure, and schedule the next attempt.

A crash at any point leaves a `REVOKE_PENDING` row for the retry job to find. **Nothing is marked as `REVOKED` until the downstream system confirms it.**

- **Retries:** 3 attempts in total, with exponential backoff (3 s, then 6 s). The delays are short so the demo stays watchable. In a production environment, they'd likely be in minutes.
- **Reconciliation** escalates **once**, in either of the two cases:
  - **All the attempts are exhausted.**
  - **The revoke has been pending for longer than 15 minutes, even with attempts left.** Retries can stall silently, for example when the scheduler is down, and counting attempts can't catch attempts that never happen. A time limit can. It's a promise: no revocation stays unconfirmed for more than 15 minutes without a person knowing.
- **Escalating doesn't suspend anything.** The user **may still have access** downstream, which is exactly why escalation writes two audit entries, logs a `WARN` on `security-events` and appears in `/api/reconciliation/pending`. A person then fixes the target system and triggers the revoke again. That counts as a manual retry and is logged as one.
- In a bank, repeated failures in a short amount of time should raise an operational alert, not just a silent retry.

### Revoking means ending sessions too
There are two kinds of access to cut off:
- **Login to this API.** HTTP Basic with no server sessions, so disabling a user takes effect on the **very next request**.
- **The entitlement on the downstream system.** The `DownstreamAdapter` contract says revoke = **remove the grant and terminate any active user sessions and tokens**, and return only once that's confirmed. Ending live sessions is the downstream system's job, triggered by our call. In a production environment, short-lived tokens limit how long a missed session can stay open.

### The demo failure switch
- The failure path is **proven by tests** only: `RevocationReconciliationTest` flips the stub in the code and moves a test clock forward instead of sleeping. My first instinct was that the test suite alone would show this. The endpoint exists only to *demonstrate* the failure recovery capability.
- Because a "break the downstream system" button is dangerous, it is fenced twice:
  - it **doesn't exist** unless `access.demo.fail-toggle-enabled=true` (proven by `DemoSwitchDisabledTest`)
  - even then, only an APPROVER can call it

### Identity: the users table stands in for the corporate directory
- `users` and `authorities` use SpringBoot Security standard schema, with BCrypt hashes. In a bank, this would be the corporate directory (Active Directory or Okta), fed by a HR joiner, mover and leaver events. This service would **consume** the directory, not own it.
- **There is no admin API for users.** A change to the users is made through a new Flyway migration, which is a reviewed, controlled change, mirroring "the directory is managed elsewhere" idea. An admin endpoint would add an attack surface for something this service shouldn't own.
- **Users are disabled but never deleted** (the `enabled` flag). When an employee leaves: disable the identity, then revoke each entitlement. This could potentially be a privacy law violation in some E.U. countries, states or provinces.

### Data: H2 in a file, schema owned by Flyway
- Flyway creates the schema, and Hibernate only **validates** that the entities match it (`ddl-auto=validate`). The schema is a versioned, reviewed SQL, and never generated at runtime.
- **Migrations are forward-only.** The retry columns came later as `V2__revocation_retry.sql` instead of an edit to `V1`. Flyway checksums every applied migration. Editing one will break the startup process. So a schema history can't be rewritten. This can be seen as a limitation or as a good way to not alter the bank data by malevolent actors.
- **H2 in file mode** keeps the setup at zero while the data still survives a restart. Restarting is safe: the seed data replays it by its fixed idempotency key; and pending revocations resume.
- **PostgreSQL** would be my choice of DB driver for a real deployment. Here, it would mean running and managing a separate database service, which is too heavy for the scope of this project. Since Flyway owns the db schema, switching to Postgres would mean adding the driver and changing the db URL. I also considered SQLite but ended up dropping it as it can't lock a single row (no `SELECT … FOR UPDATE`), which is a problem since the approval flow require transactions. As we said before, we don't want to lock the entire database.

---

## What's stubbed, and why

| Stubbed | Why | What a production `env` would have |
|---|---|---|
| **Downstream systems** (`FailingDownstreamAdapter`) | The downstream system is a blackbox to us so we don't care about it's behaviour. Only that it fails. | One adapter per target system (LDAP, SaaS APIs, database grants), each idempotent. |
| **The directory** (`users` table) | Zero setup, and a real login with real BCrypt hashes. | AD or Okta via SSO; HR-driven joiner, mover and leaver events. |
| **Authentication** (HTTP Basic, public demo passwords) | The simplest real authentication; the app binds to `127.0.0.1` because the passwords are public. | SSO with OAuth2/OIDC tokens and MFA. |
| **Security events** (a `WARN` log line) | It shows *where* the signal comes from. | Shipped to the SIEM, with alerting. |

## Known limitations

- **Any approver can approve anyone's request.** There's no manager relationship or approval chain.
- **Reconciliation checks local state only.** Real IAM reconciliation compares our records with each target system's *actual* access list, to catch drifts such as access granted outside of the approval process.
- **There's no "revoke everything" for a leaver.** Today, someone leaving means disabling the user and revoking each entitlement. A bulk endpoint is a natural extension.
- **Reading the audit log in itself isn't audited.** In production, who looked at what would be logged too. Sessions would be limited in time.
- **A single instance.** Scheduled jobs always assume one app instance. Running several instances would need a shared scheduler lock, such as a distributed lock like ShedLock. The claim lease already stops two workers from calling the same downstream instance for the same entitlement.
- **No CI/CD pipeline.** I didn't set up a GitHub CI/CD pipeline. In a production environment, I would have followed the code of conduct of running a feature branch off of `main` and opening a PR back to `main` with full CI support. For the scope of this little demo, it's not necessary.

---

## Tests

`./mvnw test` runs **85 tests**. They use real HTTP Basic logins against the seeded users and can check what is stored.

| Test class | Proves |
|---|---|
| `DataModelTest` | the schema, constraints and seed data |
| `IdempotencyTest` | replay, returns 422 on a mismatched body, race conditions between identical requests |
| `SoDTest` | self-approval and self-rejection are blocked; a security event is logged |
| `ApprovalFlowIntegrationTest` | approve, reject, duplicate and parallel approvals, the audit trail |
| `RoleBaseAccessTest` | each role's endpoints, 404 for someone else's request, default deny, disabled users |
| `RevocationReconciliationTest` | failure, exponential backoff, retries, escalation & no re-grant (with a test clock, no sleeping) |
| `DemoSwitchDisabledTest` | the demo switch doesn't exist when its property is off |
| `MeEndpointTest`, `SystemsEndpointTest` | the two endpoints the UI reads on sign-in and in the request form |
| `AuditLogFilterTest` | the audit filter: only the named actions, still oldest first, 400 for an unknown action, auditors only |

Background timers are switched off in tests. The retry and reconciliation jobs are called directly, so the results never depend on timing.

**UI:** `npm test` in `ui/` runs the type check, lint and **90 component tests** (Vitest) against a fake HTTP backend:
- Payloads come from JSON fixtures in `ui/src/testing/fixtures/`, shaped like the API's responses.
- Tests find elements by `data-testid` or by role, never by column position or by searching the page's text. That's also the groundwork for end-to-end tests with Playwright.

## Layout

```
src/main/java/com/lenny/accesscentral/
  access/          request lifecycle: controller, service, entity, repository
  entitlement/     entitlements, three-phase revocation, downstream adapter (+ demo switch)
  reconciliation/  escalation job, scheduler, pending-revocations endpoint
  audit/           append-only audit log
  config/          security, clock, seed data
  security/        role names
src/main/resources/db/migration/   V1 schema + seed users, V2 retry columns

ui/src/app/
  auth/            sign-in state, interceptor, guards, roles
  login/ shell/    sign in; the nav bar with tabs by role
  requests/        my / all requests, the request form
  approvals/       the approval queue
  revocations/     pending revocations, the demo switch
  audit/           the audit log
  shared/          pager, notices
ui/src/environments/   settings (dev and production)
ui/src/testing/        fixtures and DOM helpers for the specs
```
