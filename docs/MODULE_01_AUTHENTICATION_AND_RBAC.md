# ForgeIQ — Module 01: Authentication and Role-Based Access Control

## Scope delivered

This module adds a server-backed identity layer to the existing ForgeIQ React prototype. It is designed around the Module 01 section of the project blueprint (login/logout, administrator account management, five roles, protected UI, server permission middleware, salesman own-record scope, auditor read-only access and security audit events).

### Included

- Email/password sign-in and sign-out.
- PostgreSQL-backed server sessions using an HTTP-only, SameSite=Lax cookie.
- Session regeneration after successful login to reduce session-fixation risk.
- Password hashing using bcrypt (12 rounds).
- First-login password change for administrator-created accounts.
- Authenticated password change; other active sessions are revoked after a password change.
- Login rate limiting and temporary account lock after repeated bad passwords.
- Five seeded roles: `salesman`, `admin`, `production`, `auditor`, `owner`.
- Permission catalogue and role-to-permission assignments stored in PostgreSQL.
- `requireAuth`, `requirePermission`, and `requireAnyPermission` API middleware.
- A reusable owner-scope authorization function for the future sales-order API.
- Admin/owner user-management API and UI: create, assign roles, activate/deactivate and reset password.
- One-time temporary password display when an account is created or reset.
- Guard against deactivating/removing the final active owner/administrator account.
- Audit events for successful/failed login, logout, password change, user creation/update, activation/deactivation and password reset.
- Audit-event API visible to authenticated auditor/admin/owner users.
- Protected frontend shell: no dashboard until `/api/auth/me` confirms a session.
- Frontend navigation and existing action controls use permissions returned by the server; the old role-switch dropdown has been removed.
- Unit tests for permission boundaries, own-record access, role elevation and password strength.

## Role boundaries

| Role | Main access |
|---|---|
| Salesman | Create orders; read own orders only. |
| Factory admin | Process sales, billing, purchases, configuration and operational user accounts. Cannot grant admin/owner roles. |
| Production supervisor | Manage BOM, material and production workflows; post production runs and investigate exceptions. |
| Accountant/auditor | Read-only access to billing, inventory, production, reports and audit evidence. |
| Owner | Broad read access, factory configuration, user administration and production exception review. |

Roles are additive: an account can have more than one role. UI navigation is filtered using the server-returned permission list. The API always checks permissions independently.

## Important security design notes

- Password hashes are never returned by the API.
- Login errors do not reveal whether an email address exists.
- Temporary passwords are generated server-side and returned once to the administrator performing the action. ForgeIQ does not email them in this module; the administrator must share them through an approved secure channel.
- New/reset accounts have `must_change_password = true`. API permission middleware blocks business/admin API access until the password is changed.
- The browser stores no password or bearer token in local storage. The session identifier is in an HTTP-only cookie.
- The session store is PostgreSQL (`connect-pg-simple`). Its `sessions` table is created automatically by the session store on API startup.
- SameSite=Lax cookies and an Origin allow-list protect browser state-changing requests. In deployment, use HTTPS and set `COOKIE_SECURE=true`.
- Audit events are append-only through this module's service; no API endpoint edits or deletes them.
- A factory admin cannot grant the `admin` or `owner` role. Only an existing owner can grant elevated access.
- Deactivation is used instead of deleting accounts, preserving record references.

## API endpoints

All paths are prefixed with `/api`.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | API health check. |
| POST | `/auth/login` | Public + rate limited | Create authenticated session. |
| GET | `/auth/me` | Authenticated | Return current user, roles and permissions. |
| POST | `/auth/logout` | Session if present | Destroy current session. |
| POST | `/auth/change-password` | Authenticated | Change current password. |
| GET | `/admin/users` | `users:manage` | List accounts. |
| POST | `/admin/users` | `users:manage` | Create account and return one-time temporary password. |
| PATCH | `/admin/users/:id` | `users:manage` | Change name, roles or active status. |
| POST | `/admin/users/:id/reset-password` | `users:manage` | Issue a one-time temporary password. |
| GET | `/audit-events` | `audit:read` | Read the latest 100 security events. |

### Authorization helpers for future modules

- `requireAuth`: resolves the session user from the database.
- `requirePermission('orders:approve')`: denies requests unless the session user's assigned roles grant the permission.
- `requireAnyPermission(...)`: allows any one of the listed permissions.
- `assertOwnRecordOrPermission(...)`: for a loaded record, lets a salesman access it only when `record.ownerUserId === req.authUser.id`; an account with the `:any` permission can access it across salesmen.

The actual order, purchase, production and billing APIs are not part of Module 01 yet. When those API modules are added, they must use these middleware helpers on every route. The existing business screens still call local `domain.ts` prototype functions until their respective backend modules replace those calls. Therefore Module 01 secures identity, account management and the new API endpoints; it does **not** claim that the in-memory business prototype has already become a server-authoritative ERP.

## Database records

- `users`: email, password hash, active flag, password-change requirement, failed-login counter, lock expiry and last login.
- `roles`: the five system roles.
- `permissions`: permission catalogue.
- `user_roles`: many-to-many user/role mapping.
- `role_permissions`: many-to-many role/permission mapping.
- `audit_events`: actor, action, target, timestamp, IP/user-agent and structured metadata.
- `sessions`: created by `connect-pg-simple` for persistent server sessions.

## Local setup (Windows PowerShell)

### 1. Install dependencies

From the ForgeIQ root folder:

```powershell
npm install
cd apps/api
npm install
Copy-Item .env.example .env
```

Edit `apps/api/.env`. Set a unique random `SESSION_SECRET` of at least 32 characters, and set `ADMIN_NAME`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` (at least 12 characters with letters and numbers).

### 2. Start PostgreSQL

From the ForgeIQ root folder:

```powershell
cd ../..
docker compose up -d postgres
```

The local compose database uses:

```text
postgres://forgeiq:forgeiq_dev_password@localhost:5432/forgeiq
```

Change the compose password and `DATABASE_URL` together before exposing this database beyond local development.

### 3. Create tables and initial roles

From the ForgeIQ root folder:

```powershell
npm run db:migrate
npm run db:seed
npm run db:bootstrap-admin
```

The bootstrap account is assigned the `owner` role. No default credentials are embedded in source code.

### 4. Run both applications

Terminal 1 — API:

```powershell
npm run dev:api
```

Terminal 2 — frontend:

```powershell
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to `http://localhost:4000` so the browser uses one origin for the session cookie.

### 5. Run tests and builds

```powershell
npm run test:api
npm run build:api
npm run build
```

## Acceptance checklist

- [ ] No session: frontend shows sign-in, not the dashboard.
- [ ] Correct email/password: API creates a session and `/auth/me` returns the user.
- [ ] Incorrect password: generic error; failure is audited; repeated failures cause a temporary lock.
- [ ] Logout destroys the session; refresh returns to sign-in.
- [ ] New account must change the temporary password before using protected APIs.
- [ ] Salesman gets `orders:read:own`, not `orders:read:any`.
- [ ] Auditor has no write permissions.
- [ ] Admin cannot grant `admin` or `owner` role.
- [ ] Owner can assign elevated roles.
- [ ] Last active owner/admin cannot be removed or deactivated.
- [ ] User creation, reset, activation/deactivation and role changes create audit events.
- [ ] Audit events are visible to permitted roles and not to unauthenticated users.
- [ ] Server routes use permission middleware; client-side navigation is not treated as the security boundary.

## Known limitations / next integration work

1. Email-based self-service password reset is not included; this module implements administrator reset with a one-time temporary password.
2. MFA, SSO, email verification and account invitation emails are not included.
3. Existing Orders/Inventory/Production/Billing mutations remain local frontend prototype state. They will be moved to server routes in their respective modules and must call the authorization middleware here.
4. Own-order authorization is provided as a tested reusable helper; the order table/API will be implemented in the Sales module.
5. The frontend is still using the existing lightweight page-state navigation rather than React Router. The application shell is protected by the server session; individual server APIs remain the final enforcement point.
6. The security audit API returns the latest 100 events. Production deployments should add pagination, retention policy and export controls.
